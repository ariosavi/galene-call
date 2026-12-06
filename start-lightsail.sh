#!/bin/bash
set -e

echo "Starting Galene Call on Lightsail (test mode, no domain)..."

# Ensure docker is available
if ! command -v docker &> /dev/null; then
  echo "Docker not found. Install it first."
  exit 1
fi

# Build and start the lightweight stack
docker compose -f docker-compose.lightsail.yml up --build -d

echo ""
echo "Done."
echo "Frontend:  http://<your-lightsail-ip>"
echo "Backend:   http://<your-lightsail-ip>:8080"
echo "Galene:    http://<your-lightsail-ip>:8443"
echo ""
echo "Note: Web Push requires HTTPS and will not work in this mode."
echo "Open ports 80, 8080 and 8443 in the Lightsail firewall."
