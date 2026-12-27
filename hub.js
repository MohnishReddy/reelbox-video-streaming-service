const { WebSocketServer } = require("ws");
const { PassThrough } = require("stream");
const { randomUUID } = require("crypto");

module.exports = function attach(server, allowed, save) {
  const sockets = new WebSocketServer({
    server,
    path: "/signal",
    maxPayload: 16 * 1024 * 1024,
    verifyClient: ({ req }) => allowed(req) && !!req.headers.origin,
  });
  let room;
  const send = (ws, msg) => {
    if (ws.readyState === 1) ws.send(JSON.stringify(msg));
  };
  function publish(extra = {}) {
    for (const client of sockets.clients)
      send(client, {
        op: "state",
        id: room?.id,
        title: room?.title,
        count: room?.watchers.size,
        ...extra,
      });
  }
  function leave(ws) {
    if (!room) return;
    if (room.host === ws) {
      const old = room;
      room = null;
      old.stream.end();
      publish({ ending: old.id });
    } else if (room.watchers.delete(ws.id)) {
      send(room.host, { op: "left", peer: ws.id });
      publish();
    }
  }
  sockets.on("connection", (ws) => {
    ws.id = randomUUID();
    ws.alive = true;
    ws.on("pong", () => (ws.alive = true));
    ws.on("error", () => ws.terminate());
    ws.on("close", () => leave(ws));
    publish();
    ws.on("message", (raw, binary) => {
      if (binary) {
        if (room?.host !== ws) return;
        const stream = room.stream;
        if (!stream.write(raw)) {
          ws.pause();
          stream.once("drain", () => ws.resume());
        }
        return;
      }
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return ws.close();
      }
      if (!msg || raw.length > 128000) return ws.close();
      if (msg.op === "start") {
        if (room) return send(ws, { op: "taken" });
        const stream = new PassThrough();
        stream.headers = {
          "content-type": msg.mp4 ? "video/mp4" : "video/webm",
        };
        const title = String(msg.title || "Live broadcast").slice(0, 120);
        const current = (room = {
          host: ws,
          id: randomUUID(),
          watchers: new Map(),
          title,
          stream,
        });
        const url = new URL("http://localhost/videos?recorded&live");
        url.searchParams.set("title", title + " · Live replay");
        save(stream, url)
          .then((item) => {
            send(ws, { op: "saved", item: item.id });
            publish({ refresh: true });
          })
          .catch((err) => {
            console.error("Replay failure", err.message);
            if (room === current) leave(ws);
            ws.resume();
            send(ws, { op: "failed" });
          });
        send(ws, { op: "started", id: current.id });
        publish();
      } else if (msg.op === "leave") leave(ws);
      else if (room && msg.id === room.id) {
        if (msg.op === "join" && room.host !== ws) {
          room.watchers.set(ws.id, ws);
          send(room.host, { op: "joined", peer: ws.id });
          publish();
        } else if (msg.op === "signal") {
          const dest =
            ws === room.host
              ? room.watchers.get(msg.peer)
              : room.watchers.has(ws.id) && room.host;
          if (dest)
            send(dest, { op: "signal", peer: ws.id, signal: msg.signal });
        }
      }
    });
  });
  setInterval(() => {
    for (const ws of sockets.clients) {
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
  }, 15000).unref();
};
