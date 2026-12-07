# Oracle Always Free processing backend

Use this single-VM deployment for the KeyFlow upload, transcription and video rendering API. The frontend remains on Cloudflare. This example uses an Oracle Ampere ARM64 compute instance that the Oracle console lists as **Always Free eligible**.

1. Create an [Oracle Cloud Free Tier account](https://www.oracle.com/cloud/free/). In its home region, create an Ubuntu ARM64 VM with the `VM.Standard.A1.Flex` shape. Select **2 OCPUs and 12 GB RAM** if that fits your remaining Always Free allowance. Keep storage and networking within the free allowances and check the console estimate before confirming. Allow inbound TCP ports 80 and 443. Limit SSH on port 22 to your own IP or other authorized access. Check both the OCI network rules and the VM firewall.
2. On the VM, install Docker Engine and the Compose plugin. Clone the KeyFlow repository and run these commands from its root.
   ```sh
   cd deploy/oracle
   cp .env.example .env
   ```
3. Set `API_ADDRESS` in `.env` to the VM's public IPv4 address or a DNS name pointing to it. Keep `STUDIO_ORIGIN` set to your exact Cloudflare frontend origin. The included Caddy reverse proxy uses Let's Encrypt's [short-lived certificate profile](https://letsencrypt.org/docs/profiles/) for public IP or DNS certificates. Keep the certificate volume so Caddy can renew its certificates.
   ```sh
   docker compose up -d --build
   ```
4. Open `https://<API_ADDRESS>/health` from a separate machine. It should return `{"ok":true}` over publicly trusted HTTPS. If the certificate fails to issue, inspect `docker compose logs https` and verify that ports 80 and 443 are reachable and the configured address points to the VM.
5. In the existing Cloudflare Worker build settings, set `NEXT_PUBLIC_API_URL` to `https://<API_ADDRESS>`, then rebuild and deploy. Open **Upload a song** in a fresh browser session and verify transcription and video export using a recording you have permission to process.

The database and temporary exports use the private Compose volume. The FastAPI port stays internal to Docker. Keep the service to one API replica per processing volume. Always Free capacity varies by region, and idle instances can be reclaimed.
