job "updates" {
  datacenters = ["homelab"]
  type        = "service"

  group "updates" {
    count = 1

    network {
      mode = "bridge"
    }

    task "updates" {
      driver = "docker"

      config {
        image = "localhost:5001/updates:latest"

        volumes = [
          "/var/run/docker.sock:/var/run/docker.sock",
          "/opt/homelab/services:/opt/homelab/services"
        ]
      }

      service {
        name = "updates"
        tags = [
          "traefik.enable=true",
          "traefik.http.routers.updates.rule=Host(`updates.lab.sellingtron.com`)",
          "traefik.http.routers.updates.entrypoints=websecure",
          "traefik.http.routers.updates.tls.certresolver=letsencrypt",
        ]
      }

      resources {
        cpu    = 100
        memory = 128
      }
    }
  }
}
