# KeyFlow AI

KeyFlow AI turns audio you have permission to use into editable piano notes, falling-note tutorials, and synthesized piano covers. Apple Music supplies discovery metadata and links to promotional previews. Uploaded recordings are processed separately.

## Run locally

Use Node 22 or newer, Python 3.11, FFmpeg, libFluidSynth, and a GM-compatible SoundFont. On Debian, the system packages are `ffmpeg libfluidsynth3 fluid-soundfont-gm`. Python 3.12 is incompatible with the TensorFlow version required by Basic Pitch 0.4.

```sh
npm ci
npm run build
python3.11 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
SOUNDFONT=/usr/share/sounds/sf2/FluidR3_GM.sf2 \
  .venv/bin/uvicorn preview:app --app-dir backend --host 127.0.0.1 --port 3000
```

Open http://localhost:3000. KeyFlow opens directly in guest mode. Tutorials are saved in the browser. The API automatically issues a browser-specific guest token when you first upload or export.

Try the bundled original composition, Afterglow, from the homepage. For transcription, upload a short recording with clearly audible pitched notes. Once processing completes, open the piano roll to edit the detected notes and use **Piano cover** or **Export** to render the arrangement.

## Deploy with Cloudflare

[Oracle Always Free VM setup](deploy/oracle/README.md) includes Docker Compose and HTTPS for the processing backend.

1. Deploy [backend/Dockerfile](backend/Dockerfile) to a Linux container host with CPU, memory, and a writable persistent volume at `/data`. Build with `docker build -t keyflow-api backend`. Expose port 8080 behind HTTPS. Set `APP_ORIGINS` to the exact HTTPS frontend origin and begin with one service replica and `KEYFLOW_WORKERS=1`. Give the public ingress a request size limit slightly above 64 MB, per-client rate limits, and sufficient processing capacity. If using a reverse proxy, configure Uvicorn's `FORWARDED_ALLOW_IPS` to trust only your proxy addresses so guest session limits apply per visitor.
2. In Cloudflare **Workers & Pages**, import the GitHub repository as a **Worker**. Use the repository root, build command `npm run build`, and deploy command `npx wrangler deploy`. Set the build variable `NEXT_PUBLIC_API_URL` to the backend HTTPS origin. See [.env.example](.env.example).
3. Deploy and try an upload and export in a fresh browser on the final studio domain.

Cloudflare serves the static Next.js frontend and proxies Apple discovery at `/catalog`. If the proxy fails, the browser tries Apple directly. MusicBrainz supplies recording metadata when Apple fails or returns no matches. Basic Pitch can transcribe recordings in the browser using Spotify’s bundled ONNX model when the processing API is unavailable. This keeps the audio on the device and supports MIDI and interactive HTML downloads. The Linux container provides server transcription with key and tempo analysis plus FluidSynth and FFmpeg for custom audio and video exports. Use a licensed SoundFont and verify its redistribution terms before packaging a replacement. The bundled deployment configuration uses Debian's FluidR3 GM package.

To enable server-side processing, open `/health` on the backend hostname. It should return `{"ok":true}`. Use that backend origin for `NEXT_PUBLIC_API_URL` in the Cloudflare build settings, set `APP_ORIGINS` on the backend to the studio origin, then redeploy. The standalone Worker also serves the browser transcription model.

## Playable scores in Explore

Explore includes nine public-domain scores that open as editable tutorials without audio. Every score includes its original MIDI. Für Elise, Gymnopédie No. 1, and Prelude in C major also include ready-to-download 540p MP4 covers. Custom MP4 exports use the processing service. Catalog-only entries need a recording you have permission to process.

The bundled MIDI editions are in the public domain and come from the Mutopia Project. KeyFlow converted the MIDI into timestamped note events and synthesized the cover soundtrack.

- Für Elise, Ludwig van Beethoven. Edition by Stelios Samelis. [Mutopia score 931](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=931)
- Gymnopédie No. 1, Erik Satie. Edition by Evin Robertson. [Mutopia score 37](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=37)
- Prelude in C major, BWV 846, Johann Sebastian Bach. Edition by Tobias Erbsland. [Mutopia score 5](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=5)

- Clair de Lune and Arabesque No. 1, Claude Debussy. Editions by Keith OHara. [Clair de Lune](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1778) · [Arabesque No. 1](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1777)
- Rondo alla Turca, Wolfgang Amadeus Mozart. Edition by Rune Zedeler and Chris Sawer. [Mutopia score 108](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=108)
- Prelude in E minor, Frédéric Chopin. Edition by Magnus Lewis-Smith. [Mutopia score 468](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=468)
- Prelude in C minor, Johann Sebastian Bach. Edition by Davide Castellone. [Mutopia score 550](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=550)
- Gymnopédie No. 2, Erik Satie. Edition by Evin Robertson. [Mutopia score 38](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=38)

## Jobs and retention

The API reports queued, processing, completed, failed, and cancelled states. Render progress counts encoded frames. Cancel is checked between transcription windows and video frame batches. Linux workers use a private volume and a SQLite job index. A restart marks previously running work interrupted so it can be retried. Run one API replica per processing volume.

Raw recordings are removed after analysis. Temporary artifacts and export files are removed 24 hours after completion. Saved arrangements stay in the browser that created them. Keep the same browser to access recent exports before they expire. Media plays through short-lived signed links with HTTP range support. A durable multi-replica queue and durable export storage are future infrastructure work.

Basic Pitch detects pitches and timing from the uploaded audio. librosa estimates BPM and key, and the analyzer estimates triads at four-beat intervals. Hand assignment starts with a middle-C split. Beginner, Intermediate, and Advanced progressively allow more notes per hand. New transcriptions open in Piano mode, which filters weak overtones, short artifacts and very dense chords while preserving note onsets. Original keeps all detected notes. The editor preserves the underlying detected score. Dense mixes may contain false or missing notes. Listen and review before sharing.

The interactive tutorial download is a standalone HTML file with built-in playback and hand controls. MIDI exports contain two named hand tracks. WAV and MP3 are created from the same FluidSynth renderer used for the MP4 soundtrack. H.264 videos are frame-rendered at 30 fps with FFmpeg. The 4K option needs enough CPU, time, and disk on the processing host. Studio playback uses a synthesized guide until you generate the selected SoundFont performance.

## Release scope

This first release implements the upload-to-export workflow and saved tutorials. Demucs source separation, instrument identification, structural analysis, and published community content are pending. The pricing page lists planned tiers. Checkout, recurring billing, and paid entitlements are inactive.

iTunes previews are for discovery. Use recordings and musical works that you have permission to process and distribute.
