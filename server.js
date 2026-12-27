const http = require("http");
const fs = require("fs");
const { pipeline } = require("stream/promises");
const { promisify } = require("util");
const execute = promisify(require("child_process").execFile);
const ffmpeg = require("ffmpeg-static");
const disk = process.argv.includes("--disk") ? require("./disk") : null;
const base =
  (process.env.BLOB_BASE_URL || "http://127.0.0.1:8080") +
  "/" +
  (process.env.BLOB_BUCKET || "reelbox");
const live = process.argv.includes("--live");
const port = Number(
  process.env.PORT || (live ? process.env.LIVE_PORT || 3443 : 3000),
);
const wifi = live || process.argv.includes("--wifi");
const network = wifi ? require("./network")() : null;
const address = network?.address || "127.0.0.1";
const bind = !wifi && process.env.REELBOX_CONTAINER === "1" ? "0.0.0.0" : address;
const hosts = wifi
  ? [address + ":" + port]
  : ["localhost:" + port, address + ":" + port];
const assets = {
  "/studio.js": ["studio.js", "application/javascript"],
  "/": ["index.html", "text/html; charset=utf-8"],
  "/style.css": ["style.css", "text/css"],
  "/app.js": ["app.js", "application/javascript"],
  "/icons.js": [
    "node_modules/lucide/dist/umd/lucide.min.js",
    "application/javascript",
  ],
};

function blob(key = "", method = "GET", headers = {}, body) {
  return new Promise((resolve, reject) => {
    const request = http.request(base + key, { method, headers }, resolve);
    request.on("error", reject);
    if (body?.pipe) pipeline(body, request).catch(reject);
    else request.end(body);
  });
}
async function data(...args) {
  const response = await blob(...args);
  let raw = "";
  response.setEncoding("utf8");
  for await (const chunk of response) raw += chunk;
  if (response.statusCode >= 300)
    throw Error("Storage " + response.statusCode + " " + raw.slice(0, 200));
  return raw ? JSON.parse(raw) : null;
}
const bucket = () => data("", "PUT");
async function save(req, url) {
  const dir = await fs.promises.mkdtemp(
    require("path").join(require("os").tmpdir(), "reel-"),
  );
  const id = require("crypto").randomUUID();
  const input = dir + "/original";
  const saved = [];
  async function put(name, type) {
    const file = dir + "/" + name;
    const key = "/" + id + "/" + name;
    const size = (await fs.promises.stat(file)).size;
    if (disk) return { size, type };
    const manifest = await data(
      key,
      "PUT",
      { "Content-Type": type, "Content-Length": size },
      fs.createReadStream(file),
    );
    saved.push(key);
    if (manifest.Size !== size) throw Error("Size mismatch");
    return { size, etag: manifest.ETag, type };
  }
  try {
    await pipeline(req, fs.createWriteStream(input));
    if (!disk) await bucket();
    const run = (...args) =>
      execute(
        ffmpeg,
        [
          "-nostdin",
          "-loglevel",
          "error",
          "-protocol_whitelist",
          "file,pipe",
          "-format_whitelist",
          "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpeg,mpegts,flv,asf,ogg,hevc,h264,m4v,rm,dv,mxf,gif",
          "-i",
          input,
          ...args,
        ],
        { windowsHide: true },
      );
    try {
      await run(
        "-map",
        "0:V:0",
        "-map",
        "0:a:0?",
        "-vf",
        "pad=ceil(iw/2)*2:ceil(ih/2)*2",
        "-c:v",
        "libx264",
        "-threads",
        "4",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "-c:a",
        "aac",
        dir + "/play.mp4",
        "-map",
        "0:V:0",
        "-frames:v",
        "1",
        "-vf",
        "scale=640:-2",
        dir + "/cover.jpg",
      );
    } catch (err) {
      console.error(err.stderr?.slice(-300));
      throw Object.assign(
        Error(
          "Could not convert this video. Check the file and available disk space.",
        ),
        { status: 422 },
      );
    }
    const original = await put(
      "original",
      req.headers["content-type"]
        ?.split(";")[0]
        .match(/^video\/[\w.+-]+$/)?.[0] || "application/octet-stream",
    );
    const playback = await put("play.mp4", "video/mp4");
    await put("cover.jpg", "image/jpeg");
    const item = {
      id,
      title: url.searchParams.get("title")?.trim().slice(0, 150) || "Untitled",
      recorded: url.searchParams.has("recorded"),
      created: Date.now(),
      original,
      playback,
    };
    await fs.promises.writeFile(dir + "/info.json", JSON.stringify(item));
    if (disk) await disk.publish(dir, item);
    else await put("info.json", "application/json");
    return item;
  } catch (err) {
    if (
      url.searchParams.has("live") &&
      req instanceof require("stream").PassThrough
    ) {
      const recovery = require("path").join(__dirname, "recovery");
      const ext =
        req.headers["content-type"] === "video/mp4" ? ".mp4" : ".webm";
      try {
        await fs.promises.mkdir(recovery, { recursive: true });
        await fs.promises.copyFile(
          input,
          require("path").join(recovery, id + ext),
        );
      } catch (error) {
        console.error("Recovery failed", error.message);
      }
    }
    await Promise.allSettled(saved.map((key) => data(key, "DELETE")));
    throw err;
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}

const protocol = live ? "https" : "http";
function allowed(req) {
  return (
    (!wifi || network.allows(req.socket.remoteAddress)) &&
    hosts.includes(req.headers.host) &&
    (!req.headers.origin ||
      req.headers.origin === protocol + "://" + req.headers.host)
  );
}
const server = live
  ? require("https").createServer({
      key: fs.readFileSync(".tls/key.pem"),
      cert: fs.readFileSync(".tls/server.pem"),
    })
  : http.createServer();
if (
  live &&
  !new (require("crypto").X509Certificate)(
    fs.readFileSync(".tls/server.pem"),
  ).checkIP(address)
)
  throw Error("Certificate does not match LAN_IP. See GUIDE.md for renewal.");
if (live || !wifi) require("./hub")(server, allowed, save);
server.on("request", async (req, res) => {
  try {
    if (!allowed(req)) return res.writeHead(403).end();
    const url = new URL(req.url, "http://localhost");
    const path = url.pathname;
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (path === "/config")
      return res.writeHead(200, { "Content-Type": "application/json" }).end(
        JSON.stringify({
          studio: live || !wifi,
          livePort: Number(process.env.LIVE_PORT || 3443),
        }),
      );
    if (Object.hasOwn(assets, path)) {
      const [file, type] = assets[path];
      res.setHeader("Content-Type", type);
      return await pipeline(fs.createReadStream(__dirname + "/" + file), res);
    }
    if (path === "/videos") {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store");
      if (req.method === "POST")
        return res.end(JSON.stringify(await save(req, url)));
      if (disk)
        return res.end(
          JSON.stringify(
            (await disk.list()).sort((a, b) => b.created - a.created),
          ),
        );
      await bucket();
      const keys = (await data()) || [];
      const items = await Promise.all(
        keys
          .filter((k) => /^[a-f0-9-]{36}\/info\.json$/.test(k))
          .map((k) => data("/" + k)),
      );
      return res.end(
        JSON.stringify(items.sort((a, b) => b.created - a.created)),
      );
    }
    if (
      /^\/[a-f0-9-]{36}\/(play\.mp4|cover\.jpg|original)$/.test(path) &&
      ["GET", "HEAD"].includes(req.method)
    ) {
      if (disk) return disk.serve(req, res, path);
      const upstream = await blob(
        path,
        req.method,
        req.headers.range ? { range: req.headers.range } : {},
      );
      if (res.destroyed) return upstream.destroy();
      for (const h of [
        "content-type",
        "content-length",
        "accept-ranges",
        "content-range",
        "etag",
      ])
        if (upstream.headers[h]) res.setHeader(h, upstream.headers[h]);
      if (path.endsWith("/original"))
        res.setHeader("Content-Disposition", "attachment");
      res.writeHead(upstream.statusCode);
      return await pipeline(upstream, res);
    }
    res.writeHead(404).end();
  } catch (err) {
    if (res.destroyed) return;
    console.error(err.message);
    if (res.headersSent) return res.destroy();
    res
      .writeHead(err.status || 502, { "Content-Type": "text/plain" })
      .end(
        err.status
          ? err.message
          : "Storage unavailable. Check the storage service or data directory and retry.",
      );
  }
});
server.requestTimeout = 0;
server.listen(port, bind, () =>
  console.log(
    (disk ? "Disk" : "Blob") +
      " storage | Reelbox on " +
      protocol +
      "://" +
      address +
      ":" +
      port,
  ),
);
