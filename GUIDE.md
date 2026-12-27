# Reelbox user guide

## Docker configuration

For the combined local stack, follow the [one-command setup](README.md#start-reelbox-and-storage-with-docker). Use Docker Compose v2 with BuildKit and an internet connection for the first build. The stack runs Reelbox, a storage coordinator, three storage nodes and PostgreSQL. No local Node.js, Go, FFmpeg or second checkout is required.

From the Reelbox directory, run `docker compose ps` to inspect status or `docker compose logs -f reelbox coordinator` for upload and conversion errors. The app runs as an unprivileged user. Allow temporary disk space for conversion. The recovery volume holds recordings saved after a failed live conversion.

Optional settings go in an ignored `.env` alongside `compose.yaml`. Reapply with `docker compose up --build -d --wait`.

| Setting | Default | Purpose |
| --- | --- | --- |
| REELBOX_PORT | 3000 | Local web app and container port |
| BLOB_PORT | 8080 | Local storage dashboard port |
| BLOB_BUCKET | reelbox | Bucket created on first use |
| POSTGRES_PASSWORD | blob-demo | URL-safe local database password, set before creating volumes |

For example, set `BLOB_PORT=8081` if another service uses port 8080. The dashboard then opens at http://127.0.0.1:8081/. Inside Docker, Reelbox still contacts `http://coordinator:8080`. Do not set the internal address to localhost.

**Existing libraries.** This stack creates its own volumes. Changing the port does not import files from another stack. To reuse an existing standalone storage deployment, [run Reelbox directly with Node.js](#connect-simple-blob-storage). For HTTPS broadcasting from a phone, use the [phone setup](#broadcast-from-a-phone). The default Compose stack is for localhost.

**Stopping and updating.** Run `docker compose down` to stop and retain data. Avoid `docker compose down -v` unless you intend to delete the library and recovery files. After pulling changes, run the original startup command again. When updating the pinned storage commit, update the Git build context and both matching image tags together.

## First run without Docker

Install Git, Node.js 22 or 24 and npm. Use a modern browser with camera and microphone access. Chrome is required for the automated browser tests. Allow space for the source video, a temporary conversion and the saved copies.

~~~sh
git clone https://github.com/MohnishReddy/reelbox-video-streaming-service.git
cd reelbox-video-streaming-service
npm ci
npm run demo
~~~

Keep that terminal running. Open [the local library](http://127.0.0.1:3000/). A new library starts empty. Press Ctrl+C to stop the server. Running the same command again reopens the same library.

## Try a recording

1. Choose **Record video** and allow the camera and microphone.
2. Enter a title, then choose **Start recording**. Record a few seconds and select **Stop & save**.
3. Wait for the thumbnail. Select it, press play and drag the timeline to seek. Try **Download original** to keep a copy.
4. Use **Choose file** or drag one video into the page. Try MP4, MOV, AVI, MKV or WebM. The search box filters by title. Sort by date or title.

Regular recordings stay in browser memory until you stop. For long sessions, live mode sends recording pieces to the server throughout the broadcast. Keep the tab open and your device awake. An interrupted recording may be incomplete.

## Choose a storage mode

| Mode | Local only | Wi-Fi with HTTPS | Data location |
| --- | --- | --- | --- |
| Disk | `npm run demo` | `npm run live -- --disk` | Project directory under `.reelbox/` |
| Simple Blob Storage | `npm start` | `npm run live` | Configured coordinator and bucket |

Choose one mode per library. Switching modes does not migrate or erase existing videos. Back up your data separately. Git ignores local libraries, recovery files and TLS keys.

## Broadcast from a phone

The HTTPS server includes the library and live studio. Only one server is needed for this setup. Use a trusted private network where devices can reach one another. Do not forward ports on your router.

1. Find your computer's private Wi-Fi IPv4 address in network settings. Reserve the address on your router if possible. Running `npm run wifi` without LAN_IP lists candidates and exits.
2. From the project directory set LAN_IP, replacing the example address with the computer's address. Generate credentials once. Start with disk storage for this walkthrough.

PowerShell:

~~~powershell
$env:LAN_IP = "192.168.1.50"
npm run cert
npm run live -- --disk
~~~

macOS or Linux:

~~~sh
export LAN_IP=192.168.1.50
npm run cert
npm run live -- --disk
~~~

3. Transfer **only** `.tls/reelbox.crt` to participating devices through a trusted channel. Never transfer `.tls/key.pem`. Installing a root CA affects other apps on the device. Verify the certificate came from your own installation before trusting it. The generator prints its SHA-256 fingerprint and discards the CA signing key.
4. Install the certificate on each device that needs the HTTPS studio. On iPhone, open the certificate, then use **Settings → Profile Downloaded → Install**. Under **Settings → General → About → Certificate Trust Settings**, enable trust for **Reelbox Wi-Fi**. See Apple's [profile installation](https://support.apple.com/en-us/102400) and [certificate trust instructions](https://support.apple.com/en-us/102390). On Android, use the device's certificate installation settings for a CA certificate. Remove this trust when finished using Reelbox.
5. Open the HTTPS URL printed by the server on the phone and viewer devices. With the example address it is `https://192.168.1.50:3443/`. Resolve any trust warnings before continuing.
6. Tap **Go live**, grant camera and microphone access, set a title and tap **Go live** in the preview. Use **Mute**, **Flip camera** and **Copy link** as needed.
7. Viewers open that link or tap **Watch live** on the same HTTPS server. Turn on sound in the player. Anyone on the allowed subnet can join. The link is not an access control.
8. Tap **End & save**. Wait until the replay appears in **My videos**. Storage and conversion continue on the computer, so leave the server running.

For later starts, set LAN_IP in the new terminal and repeat only the server command. The server certificate lasts 180 days. If the IP changes or the certificate expires, stop the server, move the existing `.tls` directory to a secure location outside the repository, regenerate with the correct LAN_IP and replace the old trust on each device.

**Optional HTTP access.** With LAN_IP set, `npm run wifi -- --disk` or `npm run wifi` serves the library on port 3000 without encryption. Its live link expects the separate HTTPS process. Use the same storage mode in both. A localhost viewer link works only on the host computer.

## Connect Simple Blob Storage

Use [Simple Blob Storage](https://github.com/MohnishReddy/simple-blob-storage) for replicated uploads and seekable replays. From the parent folder of your Reelbox checkout, run these commands with Docker Compose v2 and Linux containers.

~~~sh
git clone https://github.com/MohnishReddy/simple-blob-storage.git
cd simple-blob-storage
docker compose build coordinator
docker compose up -d --wait
~~~

In the Reelbox checkout, run `npm ci` once and `npm start` to use the coordinator. Open [Reelbox](http://127.0.0.1:3000/), upload a short video and seek through it. Refresh the [storage dashboard](http://127.0.0.1:8080/) to inspect the `reelbox` bucket. For an automated check, run `npm test` with Chrome installed and storage running.

The default coordinator is accessible only on the host. Phones connect to Reelbox, so storage and PostgreSQL can stay private. Stop Reelbox with Ctrl+C, then run `docker compose down` in the storage checkout. Keep the volumes to retain the library.

The coordinator is a separate service. This repository runs independently in disk mode. To use blob mode you need a running coordinator implementing the following HTTP contract. A generic S3 endpoint is incompatible.

| Request | Expected result |
| --- | --- |
| PUT /{bucket} | Create or reuse a bucket |
| GET /{bucket} | JSON list of object keys |
| PUT /{bucket}/{key} | Raw bytes in, JSON manifest with Size and ETag out |
| GET or HEAD /{bucket}/{key} | Object or headers, including single byte ranges with 206 and Content-Range |
| DELETE /{bucket}/{key} | Remove an object during rollback |

From the server host, check `curl -i http://127.0.0.1:8080/healthz` (use curl.exe in PowerShell). Expect HTTP 204. Stop the demo and run `npm start`. To broadcast with blob storage follow the phone setup and use `npm run live` without the disk flag.

The server sends direct PUTs. The coordinator handles chunking, compression and replication. Each UUID has four keys ending in original, play.mp4, cover.jpg and info.json. The metadata entry is published last. Live recordings are staged on the computer before upload. They are not progressively committed to the coordinator during the broadcast.

### Configuration

Set environment variables in the terminal that starts Reelbox. Use `$env:NAME = "value"` in PowerShell or `export NAME=value` in a POSIX shell. No .env loader is required or included.

| Variable | Default | Meaning |
| --- | --- | --- |
| LAN_IP | unset | Specific private IPv4 address for network modes and certificate generation |
| PORT | 3000 for HTTP | Overrides the current process's listening port, including HTTPS |
| LIVE_PORT | 3443 | HTTPS port and destination of the HTTP library's live link |
| BLOB_BASE_URL | http://127.0.0.1:8080 | Coordinator HTTP URL without a trailing slash |
| BLOB_BUCKET | reelbox | Dedicated bucket name, one URL-safe segment |

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Storage unavailable | Verify the coordinator and bucket or start disk mode. A health check alone does not verify replica availability. |
| Phone times out | Use the computer's current IP, not localhost. Confirm matching Wi-Fi, no guest isolation and inbound access on the selected port from the trusted subnet. |
| Browser privacy warning | Check IP, certificate lifetime and trust on that specific device. Windows trust does not transfer to phones. |
| Camera unavailable | Use localhost or trusted HTTPS, grant permissions and close other camera apps. |
| Video stalls for viewers | Each viewer adds another WebRTC connection from the phone. Try fewer viewers. No relay server is configured. |
| Replay missing | Wait for conversion, refresh the library, check disk space and server logs. Look under recovery/ for a best-effort copy after a failed live save. |
| Address already in use | Stop the previous server or set another port. Keep LIVE_PORT consistent across HTTP and HTTPS processes. |

## Development checks

Run commands from the project root with Chrome installed. Browser tests use simulated camera and microphone inputs.

- `npm run test:disk` uses port 3199 and a temporary folder. It checks original bytes, a partial response, playback, recording and persistence after refresh.
- `npm test` runs those checks against a coordinator at 127.0.0.1:8080.
- `npm run test:live` uses loopback port 3499, disposable certificates and two simulated Chrome viewers. It checks replay playback. This test ignores certificate errors in its own browser context and does not test physical phones.
- Blob tests create and remove unique test buckets. The coordinator must support deleting an empty bucket.
- `npm run format` formats source files with Prettier.
