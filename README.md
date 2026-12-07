# KeyFlow AI

KeyFlow AI turns audio you have permission to use into editable piano notes, falling-note tutorials, and synthesized piano covers. Apple Music supplies discovery metadata and links to promotional previews. Uploaded recordings are processed separately.

## Run locally

Use Node 22 or newer, Python 3.11, FFmpeg, libFluidSynth, and a GM-compatible SoundFont. On Debian, the system packages are `ffmpeg libfluidsynth3 fluid-soundfont-gm`. Python 3.12 is incompatible with the TensorFlow version required by Basic Pitch 0.4.

```sh
npm ci
npm run build
python3.11 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
KEYFLOW_LOCAL_MODE=1 SOUNDFONT=/usr/share/sounds/sf2/FluidR3_GM.sf2 \
  .venv/bin/uvicorn preview:app --app-dir backend --host 127.0.0.1 --port 3000
```

Open http://localhost:3000. Local mode issues browser-specific guest tokens and stores saved tutorials in the browser. Local mode is for a private development environment. It must stay disabled on public deployments.

Try the bundled original composition, Afterglow, from the homepage. For transcription, upload a short recording with clearly audible pitched notes. Once processing completes, open the piano roll to edit the detected notes and use **Piano cover** or **Export** to render the arrangement.

## Deploy with Cloudflare and Supabase

1. Create a Supabase project. Run [supabase/schema.sql](supabase/schema.sql) in the SQL editor. This creates the project library with per-user Row Level Security. In **Authentication → URL Configuration**, set the production Site URL and allow the studio URL for redirects. Enable email sign-in and configure SMTP for account confirmation and recovery. To offer Google sign-in, enable the Google provider, configure its OAuth client and Supabase callback, then set `NEXT_PUBLIC_GOOGLE_AUTH=1`.
2. Deploy [backend/Dockerfile](backend/Dockerfile) to a Linux container host with CPU, memory, and a writable persistent volume at `/data`. Build with `docker build -t keyflow-api backend`. Expose port 8080 behind HTTPS. Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `APP_ORIGINS` to the exact HTTPS frontend origin. Keep `KEYFLOW_LOCAL_MODE=0` and begin with one service replica and `KEYFLOW_WORKERS=1`. Give the public ingress a request size limit slightly above 64 MB, request rate limits, and sufficient processing capacity. The container checks user access through Supabase Auth. A service-role key is unnecessary.
3. In Cloudflare **Workers & Pages**, import the GitHub repository as a **Worker**. Use the repository root, build command `npm run build`, and deploy command `npx wrangler deploy`. Configure the build variables `NEXT_PUBLIC_API_URL` (the backend HTTPS origin), `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. See [.env.example](.env.example). Build variables prefixed with `NEXT_PUBLIC_` are bundled in the frontend.
4. Deploy and check signup, confirmation and password recovery against the final studio domain. Try one real upload and export before opening the service to users.

Cloudflare serves the static Next.js frontend and proxies Apple discovery at `/catalog`. Basic Pitch inference, FluidSynth and FFmpeg run in the Linux container. Use a licensed SoundFont and verify its redistribution terms before packaging a replacement. The bundled deployment configuration uses Debian's FluidR3 GM package.

## Jobs and retention

The API reports queued, processing, completed, failed, and cancelled states. Render progress counts encoded frames. Cancel is checked between transcription windows and video frame batches. Linux workers use a private volume and a SQLite job index. A restart marks previously running work interrupted so it can be retried. Run one API replica per processing volume. Enable backups for the Supabase library.

Raw recordings are removed after analysis. Temporary artifacts and export files are removed 24 hours after completion. Saved arrangements persist in Supabase when signed in. Recent exports are available to the owning account until expiry. Media plays through short-lived signed links with HTTP range support. A durable multi-replica queue and Supabase Storage-backed exports are future infrastructure work.

Basic Pitch detects pitches and timing from the uploaded audio. librosa estimates BPM and key, and the analyzer estimates triads at four-beat intervals. Hand assignment starts with a middle-C split. Beginner, Intermediate, and Advanced progressively allow more notes per hand. Original keeps all detected notes. The editor preserves the underlying detected score. Dense mixes may contain false or missing notes. Listen and review before sharing.

The interactive tutorial download is a standalone HTML file with built-in playback and hand controls. MIDI exports contain two named hand tracks. WAV and MP3 are created from the same FluidSynth renderer used for the MP4 soundtrack. H.264 videos are frame-rendered at 30 fps with FFmpeg. The 4K option needs enough CPU, time, and disk on the processing host. Studio playback uses a synthesized guide until you generate the selected SoundFont performance.

## Release scope

This first release implements the upload-to-export workflow and saved tutorials. Demucs source separation, instrument identification, structural analysis, and published community content are pending. The pricing page lists planned tiers. Checkout, recurring billing, and paid entitlements are inactive.

iTunes previews are for discovery. Use recordings and musical works that you have permission to process and distribute.
