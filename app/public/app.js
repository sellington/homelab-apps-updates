const app = document.getElementById('container-grid');
const stats = document.getElementById('stats');

async function fetchContainers() {
    try {
        const res = await fetch('/api/containers');
        return await res.json();
    } catch (e) {
        console.error(e);
        return [];
    }
}

async function checkUpdate(id, card, statusFill) {
    try {
        const res = await fetch(`/api/check/${id}`, { method: 'POST' });
        const data = await res.json();

        if (data.updateAvailable) {
            statusFill.className = 'status-fill blue';
            card.dataset.status = 'blue';
            updateLabel(card, 'Update Available');
        } else {
            // If we checked and it's green/up-to-date, reset visual
            // Only if current status was 'green' (we were checking from green)
            if (card.dataset.status === 'green') {
                statusFill.className = 'status-fill green';
                updateLabel(card, 'Up to date');
            }
        }
    } catch (e) {
        console.log('Check failed', e);
        if (card.dataset.status === 'green') {
            statusFill.className = 'status-fill green';
            updateLabel(card, 'Check Failed');
        }
    }
}

function updateLabel(card, text) {
    const label = card.querySelector('.status-label');
    if (label) label.textContent = text;
}

function renderContainer(c) {
    const div = document.createElement('div');
    div.className = 'card';
    div.dataset.id = c.id;
    div.dataset.status = c.status; // green/orange to start

    const iconChar = c.name.substring(0, 2).toUpperCase();

    // Determine initial color class
    let colorClass = c.status; // 'green', 'orange', 'blue'
    if (c.status === 'unknown') colorClass = 'green'; // default

    let statusText = 'Up to date';
    if (c.status === 'blue') statusText = 'Update Available'; // We don't know pending version yet
    if (c.status === 'orange') {
        const v = c.newVersion || 'latest';
        statusText = `Update to ${v} Ready`;
    }

    let timeInfo = '';
    if (c.lastCheck) {
        const date = new Date(c.lastCheck);
        timeInfo = `Last Checked: ${date.toLocaleTimeString()}`;
    }

    const currentVersion = c.currentVersion || '';

    // Move onclick to the main card
    div.setAttribute('onclick', 'handleClick(this)');

    div.innerHTML = `
        <div class="icon-square" title="${timeInfo}">${iconChar}</div>
        <div class="name" title="${c.name}">${c.name}</div>
        <div class="version">${currentVersion}</div>
        <div class="status-bar">
            <div class="status-fill ${colorClass}"></div>
        </div>
        <div class="status-label">${statusText}</div>
    `;

    return div;
}

async function handleClick(card) {
    // Card is passed directly now
    const fill = card.querySelector('.status-fill');
    const id = card.dataset.id;
    const status = card.dataset.status;
    const name = card.querySelector('.name').textContent;

    if (status === 'green') {
        // User clicked Green. Maybe force check?
        fill.className = 'status-fill yellow';
        updateLabel(card, 'Checking...');
        // Simulate check
        await checkUpdate(id, card, fill);
        if (card.dataset.status === 'green') {
            fill.className = 'status-fill green';
            updateLabel(card, 'Up to date');
        }
    } else if (status === 'blue') {
        // Update Available -> Pull
        if (!confirm(`Pull new image for ${name}?`)) return;

        fill.className = 'status-fill yellow';
        updateLabel(card, 'Pulling...');
        card.dataset.status = 'pulling';

        try {
            const res = await fetch(`/api/pull/${id}`, { method: 'POST' });
            if (res.ok) {
                fill.className = 'status-fill orange';
                card.dataset.status = 'orange';
                updateLabel(card, 'Ready to Apply');
            } else {
                throw new Error('Pull failed');
            }
        } catch (e) {
            alert('Pull failed');
            fill.className = 'status-fill blue';
            card.dataset.status = 'blue';
        }
    } else if (status === 'orange') {
        // Ready -> Restart
        // Get new version text if we can find it, otherwise generic
        // We don't have it easily here unless we store it on dataset, but keeping it simple
        if (!confirm(`Restart ${name} to apply update?`)) return;

        fill.className = 'status-fill yellow';
        updateLabel(card, 'Restarting...');
        card.dataset.status = 'restarting';

        try {
            const res = await fetch(`/api/restart/${id}`, { method: 'POST' });
            if (res.ok) {
                // Poll for back up?
                setTimeout(() => {
                    fill.className = 'status-fill green';
                    card.dataset.status = 'green';
                    updateLabel(card, 'Up to date');
                }, 5000); // 5 sec blind wait
            } else {
                throw new Error('Restart failed');
            }
        } catch (e) {
            alert('Restart failed: ' + e);
            fill.className = 'status-fill orange';
            card.dataset.status = 'orange';
        }
    }
}

async function init() {
    const containers = await fetchContainers();
    app.innerHTML = '';
    containers.forEach(c => {
        app.appendChild(renderContainer(c));
    });

    stats.textContent = `${containers.length} Containers`;

    // Auto check specific containers (mocking gradual rollout)
    // In production we would queue them
}

function refreshAll() {
    init();
}

async function checkAllNow() {
    const btn = document.querySelector('.refresh-btn');
    btn.textContent = 'Checking...';
    btn.disabled = true;

    try {
        await fetch('/api/check-all', { method: 'POST' });

        // Poll for results every 3 seconds for 2 minutes or until user stops?
        // Just poll for a bit
        let checks = 0;
        const interval = setInterval(() => {
            init();
            checks++;
            if (checks > 20) { // 60 seconds roughly
                clearInterval(interval);
                btn.textContent = 'Run Checks Now';
                btn.disabled = false;
            }
        }, 3000);

    } catch (e) {
        console.error(e);
        btn.textContent = 'Error';
        setTimeout(() => {
            btn.textContent = 'Run Checks Now';
            btn.disabled = false;
        }, 3000);
    }
}

init();
// Auto refresh UI every 30 sec just in case background checks happen
setInterval(init, 30000);
