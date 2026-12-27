# FurZona • Kick Radio Relay V1.0

An unattended Node.js worker for a **24/7 authorized fan relay** to Kick. No OBS, Discord bot, open browser, or home PC is needed once deployed.

**Before going live:** Obtain permission covering public rebroadcast of FurZona's programming and the underlying tracks, and ask Bot-Hosting whether your specific plan permits continuous RTMP(S) radio/video broadcasting. The station's public listening URL is not a rebroadcast license. This project does not include, download, record or redistribute music. Live mode remains disabled until you explicitly set the authorization variable. The original banner is labeled as a fan relay and does not imply an official affiliation.

## Deploy to Bot-Hosting.net

1. Log in at https://bot-hosting.net/dash and create a new **Application** deployment using **Node.js 24** (22 is also supported). Allocate sufficient CPU/RAM and verify sustained upstream bandwidth with support first.
2. Upload this ZIP in the deployment's **Files** tab and extract it. The project is structured so `index.js` and `package.json` are at the root. Keep `assets/banner.mp4` under the assets folder.
3. Open **Startup**. Set entry file to `index.js`, runtime Node.js 24, and leave the default startup command (which installs npm packages). Alternatively set an override:

   ```sh
   cd /home/container && npm install && exec npm start
   ```

   The application uses a system FFmpeg binary if available, otherwise the optional npm package `ffmpeg-static` (which downloads a Linux binary during installation). If this download is blocked or your build is missing TLS/RTMPS, request a supported FFmpeg installation from host support and set `FFMPEG_PATH` to that executable. A working FFmpeg with HTTPS, RTMP(S) and AAC support is required.
4. On Kick, open **Creator Dashboard → Stream URL & Key**. Copy the **Stream URL** and **Stream Key** separately. Set your channel's title and category manually in Kick, e.g. `FurZona Radio • 24/7 Furry Radio (Fan Relay)`, and choose an appropriate category. Consider enabling **Disconnect Protection** while offline. Do not paste your stream key into chat, logs, public GitHub, or a website.
5. In the host's **Variables / Environment** settings add these entries (without quotation marks):

   | Variable | Value |
   | --- | --- |
   | KICK_STREAM_URL | Your exact Kick stream server URL, including its app path, **without the key** |
   | KICK_STREAM_KEY | Your private Kick stream key |
   | RADIO_URL | https://furzona.radio/listen/clubradio/stream.mp3 |
   | REBROADCAST_AUTHORIZED | yes (only after confirming the permissions above) |

   Bot-Hosting provides `SERVER_PORT` automatically. No inbound RTMP port or external domain is required. Do not create a public Git repo containing the private variables. If you are deploying locally, you can copy `.env.example` to `.env` and fill in the values privately.
6. Start the application from the **Console**. Expect capability checks and output messages like `Broadcast output sending frames.` Check your live channel in Kick itself: the log indicates FFmpeg is sending frames, not independent confirmation of viewer availability.
7. You can close the hosting dashboard and turn off your PC. The deployment runs on Bot-Hosting's servers; do not press Stop. Enable any host restart/auto-start settings available for your plan. No code can guarantee uptime if the plan expires, a platform terminates the stream, the host suspends the workload, or the server loses connectivity.

## What's included

- Input station: **FurZona** — https://furzona.club/
- Animated original neon wolf/headphone design, looping automatically.
- `assets/banner.gif` — 640×360 looping visual GIF.
- `assets/banner.png` — static banner/still.
- `assets/banner.mp4` — 1280×720, 24fps, H.264 Main, eight-second seamless loop, pre-encoded at 1,200 kbps CBR with two-second keyframes. Video is stream-copied, not re-rendered on the server.
- Output audio: 128 kbps AAC, 48 kHz stereo.
- Radio decoder retries with backoff (2–30 sec). During a source outage, the banner continues and the worker supplies silence, not replacement music. When data returns it resumes.
- Kick output sender retry and stall watchdog; retries are automatic, but downtime beyond Kick's disconnect-protection window may start a new live session.
- Low CPU design, bounded audio buffer, no recordings, no per-track caching, no growing log file managed by the app.
- Read-only `/`, `/status`, `/health` HTTP JSON endpoints via the assigned host port; health returns 503 until the output advances. No control endpoints or secret exposure.
- Unit tests and local preview test with a simulated audio-source failure.

The animated bars are a decorative loop, not track-reactive audio analysis. There is no metadata scraper or real-time song title panel. Station branding is not official; the wolf artwork is original.

## Recommended resources

Bot-Hosting's free shared pool is advertised as 256 MB RAM and 25% CPU, and could be inadequate even with pre-encoded video. Start testing with **at least 1–2 GB RAM and 100% CPU allocation** if available; adjust based on measured use and support guidance. This is a recommendation, not a verified minimum. The app uses two FFmpeg child processes, but never re-encodes the banner on the host.

At 1,200 kbps video + 128 kbps audio, the combined data payload is roughly **430 GB per 30 days** (~14.3 GB/day), before overhead and incoming audio. Ensure your hosting plan and Kick account allow this. A continuous stream may be split into separate broadcasts by Kick or by outages. There are no workarounds for host or platform restrictions.

## Local checks (no Kick or radio connections)

```sh
npm install
npm test
npm run check
npm run preview
```

The preview writes `preview.flv` locally, uses artificial silence (no radio or internet requests), and simulates reconnects. Play the preview in VLC or FFplay. In live mode the service sends the configured source instead of the simulated silence.

## Customize the visual

The MP4 is intentionally pre-encoded to minimize shared host CPU. Replace `assets/banner.mp4` with a video-only H.264 720p clip that loops seamlessly, uses CBR / yuv420p, and has a two-second keyframe interval. The provided GIF is an independent preview, not decoded on the server. For example, convert your own looping GIF **on a separate design machine** (adjust duration to the GIF's true full loop):

```sh
ffmpeg -ignore_loop 1 -i my-banner.gif -vf "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,fps=24" -an -c:v libx264 -pix_fmt yuv420p -profile:v main -bf 0 -g 48 -keyint_min 48 -sc_threshold 0 -b:v 1200k -minrate 1200k -maxrate 1200k -bufsize 2400k -x264-params "nal-hrd=cbr:force-cfr=1" -movflags +faststart assets/banner.mp4
```

The original banner's generator source is in `tools/create_banner.py`, which needs Python, Pillow, DejaVu fonts and FFmpeg only on the design machine. It is not needed on the host.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Broadcast disabled | Confirm rights and host permission; then set REBROADCAST_AUTHORIZED=yes. |
| FFmpeg not found | Check npm install logs or configure FFMPEG_PATH; do not use unofficial binary downloads. |
| Invalid key / authentication | Re-copy URL and key from Kick. Ensure URL does not contain key and the key has no spaces. |
| Banner but no sound | Check radio status in /status and console; station may be down or blocked. Confirm access is allowed. |
| Kick output repeatedly reconnects | Check host outbound RTMPS, key, account status, bitrate and network stability. |
| Deployment stopped / high CPU | Check the assigned CPU/RAM and host support. A larger allocation or a different approved workload may be necessary. |
| App sends frames but channel looks offline | Verify correct Kick account, channel settings, ingestion and platform status. |
| Key leaked | Stop the deployment, reset the key in Kick, update secret variable, then restart. |

Official reference links:
- Bot-Hosting setup: https://bot-hosting.net/docs/guides/set-up-a-deployment
- Bot-Hosting startup: https://bot-hosting.net/docs/deployments/startup
- Bot-Hosting permitted workloads: https://bot-hosting.net/docs/rules/what-you-can-host
- Bot-Hosting resource limits: https://bot-hosting.net/docs/rules/fair-use-and-resource-limits
- Kick settings: https://help.kick.com/en/articles/14994318-obs-or-streamlabs-not-connecting-to-kick
- Kick disconnect protection: https://help.kick.com/en/articles/15609686-disconnect-protection

Local tests do not establish actual station availability, hosting compatibility, ingestion, or permission. No private credentials or third-party copyrighted audio are included in this project.
