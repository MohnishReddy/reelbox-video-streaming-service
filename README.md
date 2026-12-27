# Reelbox

Record a clip, upload an existing video, or broadcast from your phone to browsers on the same Wi-Fi. Reelbox saves completed broadcasts to a searchable video library and lets viewers seek through replays or download the original recording.

**[Setup and user guide](GUIDE.md)** · [Phone broadcasting](GUIDE.md#broadcast-from-a-phone) · [Storage API](GUIDE.md#connect-simple-blob-storage) · [Troubleshooting](GUIDE.md#troubleshooting)

## Start Reelbox and storage with Docker

Install Git and Docker with Compose v2 and Linux containers. You only need this checkout. Docker builds Reelbox with Node.js and FFmpeg and fetches a pinned [Simple Blob Storage](https://github.com/MohnishReddy/simple-blob-storage) commit.

~~~sh
git clone https://github.com/MohnishReddy/reelbox-video-streaming-service.git
cd reelbox-video-streaming-service
docker compose up --build -d --wait
~~~

Open [Reelbox](http://127.0.0.1:3000/), upload a clip and seek through it. Refresh the [storage dashboard](http://127.0.0.1:8080/) to inspect its chunks in the `reelbox` bucket. Stop the stack with `docker compose down`. The library persists in named volumes.

Both ports are local to your computer. PostgreSQL and the storage nodes stay internal. If port 8080 is busy or you already have videos in another stack, see [Docker configuration](GUIDE.md#docker-configuration) before starting.

## Try the local disk demo without Docker

Use Node.js 22 or 24 with npm, Git and a modern browser. Installation downloads an FFmpeg binary.

~~~sh
git clone https://github.com/MohnishReddy/reelbox-video-streaming-service.git
cd reelbox-video-streaming-service
npm ci
npm run demo
~~~

Open [Reelbox on localhost](http://127.0.0.1:3000/). Choose **Upload video**, select a short clip, then open its thumbnail under **My videos**. The demo saves files in `.reelbox/` and needs no external storage service.

> **Use trusted devices and media only.** Reelbox has no accounts, viewer permissions or upload quotas. Anyone who can reach the app can watch broadcasts, download videos and upload files. Keep it off the public internet.

## Connect the Node.js app to existing storage

Start [Simple Blob Storage](https://github.com/MohnishReddy/simple-blob-storage#quick-start) with Docker, then run `npm start` in this checkout after `npm ci`. Reelbox automatically creates the `reelbox` bucket. Upload a clip and inspect its original, replay, cover and metadata in the [storage dashboard](http://127.0.0.1:8080/).

See [both projects together](GUIDE.md#connect-simple-blob-storage) for the exact commands and [the storage API guide](https://github.com/MohnishReddy/simple-blob-storage/blob/main/SERVICE_INTEGRATION.md) for upload and range request examples.

## How it works

~~~mermaid
flowchart LR
  Camera -->|WebRTC per viewer| Viewers
  Camera -->|Recording over WebSocket| Server[Node.js]
  Upload --> Server
  Server -->|After capture| FFmpeg
  FFmpeg -->|Original, MP4, thumbnail and metadata| Store[(Blob storage or disk)]
  Store -->|Byte ranges via Node.js| Player[Browser player]
~~~

- **Live video** uses one WebRTC connection per viewer. Node.js handles signaling, viewer counts and recording. Each server process hosts one broadcast.
- **Replays** use H.264 MP4 with fast-start metadata and AAC when audio is present. The server stages the recording on temporary disk and publishes it after conversion.
- **Storage** defaults to a separate Simple Blob Storage coordinator with 2 MiB chunking. Local disk mode works independently and has no replication.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run demo` | Localhost with persistent local files |
| `npm start` | Localhost with Simple Blob Storage |
| `npm run wifi` | HTTP library on the selected private network |
| `npm run cert` | Generate a local CA certificate and HTTPS server credentials |
| `npm run live` | HTTPS library, broadcasting and viewing on Wi-Fi |
| `npm run test:disk` | Test uploads, seeking, recording and playback using temporary disk storage |
| `npm test` / `npm run test:live` | Integration tests with a local coordinator |

See [GUIDE.md](GUIDE.md) for LAN_IP, storage options, certificate installation and test prerequisites.

## Code map

| Files | Responsibility |
| --- | --- |
| `index.html`, `style.css`, `app.js` | Library, camera capture, uploads and playback |
| `studio.js`, `hub.js` | WebRTC, signaling, live controls and recording ingestion |
| `server.js`, `disk.js` | Conversion, storage and range requests |
| `network.js`, `cert.js` | LAN binding and local TLS setup |
| `smoke.js`, `live-test.js` | Chrome integration tests with synthetic media |

## License

No license has been granted for this project's source code. Third-party dependencies retain their own licenses.
