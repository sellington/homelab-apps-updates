const express = require('express');
const Docker = require('dockerode');
const { exec } = require('child_process');
const path = require('path');
const axios = require('axios');
const fs = require('fs');

const app = express();
const docker = new Docker({ socketPath: '/var/run/docker.sock' });
const PORT = 3000;

app.use(express.static(path.join(__dirname, '../public')));
app.use(express.json());

// Cache for update checks
const updateCache = {}; // { imageName: { digest: 'sha256:...', timestamp: 123 } }
const containerStatusCache = {}; // { containerId: { updateAvailable: bool, lastCheck: timestamp } }
const CACHE_DURATION = 1000 * 60 * 60; // 1 hour for remote digest validity
const CHECK_INTERVAL = 1000 * 60 * 60; // 1 hour auto-check cycle

// Helper to execute shell commands
const runCommand = (cmd, cwd) => {
    return new Promise((resolve, reject) => {
        console.log(`Executing: ${cmd} in ${cwd}`);
        exec(cmd, { cwd }, (error, stdout, stderr) => {
            if (error) {
                console.error(`Error: ${stderr}`);
                return reject(stderr || error.message);
            }
            resolve(stdout);
        });
    });
};

// Helper to get digest from Docker Hub
async function getRemoteDigest(imageName) {
    try {
        let [repo, tag] = imageName.split(':');
        if (!tag) tag = 'latest';
        if (!repo.includes('/')) repo = `library/${repo}`;

        const cacheKey = `${repo}:${tag}`;
        if (updateCache[cacheKey] && Date.now() - updateCache[cacheKey].timestamp < CACHE_DURATION) {
            return updateCache[cacheKey].digest;
        }

        const tokenResp = await axios.get(`https://auth.docker.io/token?service=registry.docker.io&scope=repository:${repo}:pull`);
        const token = tokenResp.data.token;

        const manifestResp = await axios.get(`https://registry-1.docker.io/v2/${repo}/manifests/${tag}`, {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Accept': 'application/vnd.docker.distribution.manifest.v2+json'
            }
        });

        const digest = manifestResp.headers['docker-content-digest'];
        if (digest) {
            updateCache[cacheKey] = { digest, timestamp: Date.now() };
        }
        return digest;
    } catch (e) {
        console.error(`Failed to check update for ${imageName}:`, e.message);
        return null;
    }
}

// Check a specific container for updates
async function checkContainerUpdate(containerId) {
    try {
        const container = docker.getContainer(containerId);
        const info = await container.inspect();
        const imageName = info.Config.Image;
        const currentImageId = info.Image;

        const remoteDigest = await getRemoteDigest(imageName);
        let updateAvailable = false;

        if (remoteDigest) {
            const localImage = await docker.getImage(currentImageId).inspect();
            // Check if local image's repos digests include the remote digest
            const hasDigest = localImage.RepoDigests && localImage.RepoDigests.some(d => d.includes(remoteDigest));
            if (!hasDigest) {
                updateAvailable = true;
            }
        }

        containerStatusCache[containerId] = {
            updateAvailable,
            remoteDigest,
            lastCheck: Date.now()
        };

        return { updateAvailable, remoteDigest };
    } catch (e) {
        console.error(`Error checking container ${containerId}:`, e.message);
        return { updateAvailable: false, error: e.message };
    }
}

// Background Loop
async function runBackgroundChecks() {
    console.log('Starting background update checks...');
    try {
        const containers = await docker.listContainers({ all: true });
        for (const c of containers) {
            // Check if it's one of our managed containers (has working_dir label)
            if (c.Labels && c.Labels['com.docker.compose.project.working_dir']) {
                await checkContainerUpdate(c.Id);
                // 2 second delay between checks to be nice to API
                await new Promise(r => setTimeout(r, 2000));
            }
        }
    } catch (e) {
        console.error('Background check failed:', e);
    }
    console.log('Background checks completed.');
}

// Start the loop
setTimeout(runBackgroundChecks, 5000); // Run 5s after startup
setInterval(runBackgroundChecks, CHECK_INTERVAL);

// Helper to extract version from labels
function getVersion(info) {
    if (!info || !info.Config || !info.Config.Labels) return null;
    const labels = info.Config.Labels;
    // Common label standards
    return labels['org.opencontainers.image.version'] ||
        labels['version'] ||
        labels['build_version'] ||
        labels['org.label-schema.version'] ||
        null;
}

app.get('/api/containers', async (req, res) => {
    try {
        const containers = await docker.listContainers({ all: true });
        const images = await docker.listImages();

        const result = await Promise.all(containers.map(async (c) => {
            const containerInfo = await docker.getContainer(c.Id).inspect();
            const config = containerInfo.Config;
            const imageId = containerInfo.Image;
            const imageName = config.Image;

            const workingDir = config.Labels['com.docker.compose.project.working_dir'];

            let status = 'green';
            let cachedResult = containerStatusCache[c.Id];
            let newVersion = null;

            const currentVersion = getVersion(containerInfo);

            if (!workingDir) {
                status = 'unknown';
            } else {
                // Priority 1: Orange (Restart Needed)
                try {
                    const currentLocalImage = await docker.getImage(imageName).inspect().catch(() => null);
                    // If the image tag now points to a different ID than what is running, we have an update on disk
                    if (currentLocalImage && currentLocalImage.Id !== imageId) {
                        status = 'orange';
                        newVersion = getVersion(currentLocalImage);
                    } else if (cachedResult && cachedResult.updateAvailable) {
                        // Priority 2: Blue (Update Available)
                        status = 'blue';
                    }
                } catch (e) {
                    // ignore
                }
            }

            return {
                id: c.Id,
                name: c.Names[0].replace('/', ''),
                image: imageName,
                imageId: imageId,
                workingDir: workingDir,
                status: status,
                state: c.State,
                lastCheck: cachedResult ? cachedResult.lastCheck : null,
                currentVersion: currentVersion,
                newVersion: newVersion
            };
        }));

        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Endpoint to check remote registry for a specific container
app.post('/api/check/:id', async (req, res) => {
    // Manual check endpoint
    const result = await checkContainerUpdate(req.params.id);
    res.json(result);
});

app.post('/api/pull/:id', async (req, res) => {
    const container = docker.getContainer(req.params.id);
    try {
        const info = await container.inspect();
        const imageName = info.Config.Image;

        console.log(`Pulling ${imageName}...`);
        // We use command line because it's easier to handle than the stream
        await runCommand(`docker pull ${imageName}`, '/tmp');

        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/check-all', async (req, res) => {
    // Trigger background check immediately
    // We don't await it because it takes a long time
    runBackgroundChecks();
    res.json({ success: true, message: 'Background check started' });
});

app.post('/api/restart/:id', async (req, res) => {
    try {
        const container = docker.getContainer(req.params.id);
        const info = await container.inspect();
        const workingDir = info.Config.Labels['com.docker.compose.project.working_dir'];

        if (!workingDir) throw new Error('No working directory found for compose project');

        // We run down/up
        await runCommand('docker compose down', workingDir);
        await runCommand('docker compose up -d', workingDir);

        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.listen(PORT, () => console.log(`Updates manager running on port ${PORT}`));
