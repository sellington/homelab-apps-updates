# MainTainer
**"Maintain your Containers"**

A beautiful, "Less is More" dashboard for monitoring and updating Docker Compose stacks.

## Features
- **Visual Dashboard**: 6x4 grid layout designed for at-a-glance status.
- **Smart Monitoring**: Automatic background checks against Docker Hub for image updates.
- **Status Indication**:
  - 🟢 **Green**: Up to date.
  - 🔵 **Blue**: Update available (Remote image is newer).
  - 🟠 **Orange**: Ready to apply (New image pulled, container restart needed).
  - 🟡 **Yellow**: Working (Pulling or Restarting).
- **One-Click Actions**:
  - Click **Blue** to Pull.
  - Click **Orange** to Restart (`docker compose down && up -d`).
- **Zero Config**: Automatically discovers any container running via Docker Compose.

## Prerequisites
- **Docker** & **Docker Compose**
- Your containers must be managed by Docker Compose (MainTainer relies on the `com.docker.compose.project.working_dir` label).

## Quick Start (Docker Compose)

Create a `docker-compose.yml`:

```yaml
services:
  maintainer:
    image: ghcr.io/yourusername/maintainer:latest # (Or build locally)
    container_name: maintainer
    restart: unless-stopped
    ports:
      - "3000:3000"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      # CRITICAL: You must map your docker data directory to the SAME path inside the container.
      # If your compose files lived in /home/user/docker, you map:
      # - /home/user/docker:/home/user/docker
      - /opt/homelab/services:/opt/homelab/services 
    environment:
      - TZ=America/Los_Angeles
```

## How it Works
1. **Discovery**: MainTainer scans your Docker socket for containers.
2. **Matching**: It looks for the `com.docker.compose.project.working_dir` label to identify where the `docker-compose.yml` for that service lives.
3. **Execution**: When you update, it simply executes `docker compose pull` or `docker compose up -d` in that directory *from inside the container*.
   * *This is why the volume mapping is critical. If usage label says the project is at `/opt/stacks/app`, MainTainer looks for `/opt/stacks/app` internally.*

## Development
```bash
# Install dependencies
cd app
npm install

# Run locally (Update Docker socket path in server.js if needed)
npm run dev
```
