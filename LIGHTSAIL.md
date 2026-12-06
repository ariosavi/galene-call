# Lightsail Testing Guide (512 MB, no domain)

This setup is for quick testing only. Memory is tight and Web Push will not work without HTTPS.

## Steps

1. Create a Lightsail Ubuntu 24.04 instance (512 MB is possible but very tight).
2. Attach a static IP (recommended even for testing).
3. Open ports in the Lightsail firewall: 22, 80, 8080, 8443.
4. SSH into the instance and install Docker:
   ```bash
   curl -fsSL https://get.docker.com -o get-docker.sh
   sudo sh get-docker.sh
   sudo usermod -aG docker ubuntu
   # log out and back in
   ```
5. Clone the repo:
   ```bash
   git clone https://github.com/ariosavi/galene-call.git
   cd galene-call
   ```
6. Start:
   ```bash
   chmod +x start-lightsail.sh
   ./start-lightsail.sh
   ```

## Access

- Frontend: `http://<static-ip>`
- Backend API: `http://<static-ip>:8080`
- Galene: `http://<static-ip>:8443`

## Limitations

- No HTTPS → Web Push notifications do not work.
- 512 MB is very limited; the stack may be unstable under load.
- Dynamic IP changes on reboot unless you attach a static IP.

When you are ready for a proper deployment, use a larger instance + domain + Caddy (see README).
