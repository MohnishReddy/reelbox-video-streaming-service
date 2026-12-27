async function setupStudio() {
  const response = await fetch("/config");
  const config = response.ok
    ? await response.json()
    : { studio: location.protocol === "https:", livePort: 3443 };
  if (config.studio) initStudio();
  else
    $("launch").href =
      "https://" + location.hostname + ":" + config.livePort + "/";
}
setupStudio().catch(() => feedbackUnavailable());
function feedbackUnavailable() {
  $("audience").textContent = "Studio unavailable. Reload to retry.";
}
function initStudio() {
  const stage = $("stage"),
    display = stage.querySelector("video"),
    launch = $("launch");
  const peers = new Map();
  let socket,
    room,
    role,
    media,
    capture,
    frame,
    recording,
    wake,
    facing = "user";
  let shared = new URLSearchParams(location.search).get("watch");
  const feedback = (text) => ($("feedback").textContent = text);
  const send = (msg) => socket.send(JSON.stringify({ ...msg, id: room }));
  const stop = (stream) => stream?.getTracks().forEach((track) => track.stop());
  const endPeers = () => {
    for (const pc of peers.values()) pc.close();
    peers.clear();
  };
  function cleanup() {
    role = null;
    endPeers();
    clearInterval(frame);
    stop(media);
    stop(capture);
    display.srcObject = null;
    wake?.release();
    stage.close();
  }
  function peer(key) {
    const pc = new RTCPeerConnection({ iceServers: [] });
    peers.set(key, pc);
    const signal = (value) => send({ op: "signal", peer: key, signal: value });
    pc.onicecandidate = (e) => {
      if (e.candidate && peers.get(key) === pc)
        signal({ candidate: e.candidate });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed")
        feedback("Connection failed. Check Wi-Fi and rejoin.");
    };
    pc.ontrack = (e) => {
      display.srcObject = e.streams[0];
      display.play().catch(() => feedback("Tap play to watch."));
    };
    pc.onnegotiationneeded = async () => {
      if (role !== "host") return;
      await pc.setLocalDescription(await pc.createOffer());
      signal({ description: pc.localDescription });
    };
    if (role === "host")
      capture.getTracks().forEach((t) => pc.addTrack(t, capture));
    return pc;
  }
  async function receive(m) {
    if (m.op === "state") {
      room = m.id;
      launch.textContent = room ? "Watch live" : "Go live";
      $("headline").textContent = room ? "● LIVE · " + m.title : "Live studio";
      $("audience").textContent = room
        ? m.count + " watching"
        : "Broadcast to people on your Wi-Fi";
      if (role === "host" && room)
        $("caption").textContent = "● Live · " + m.count + " watching";
      if (role === "viewer" && !room) {
        cleanup();
        notice("Stream ended. Preparing replay…");
      }
      if (m.refresh) {
        notice("Replay saved to My videos.");
        refresh();
      }
      if (shared) {
        if (shared === room) watch();
        else
          notice("This broadcast has ended. Check My videos for the replay.");
        shared = null;
        history.replaceState(null, "", "/");
      }
    } else if (m.op === "joined" && role === "host") peer(m.peer);
    else if (m.op === "left") {
      peers.get(m.peer)?.close();
      peers.delete(m.peer);
    } else if (m.op === "signal" && (role === "viewer" || role === "host")) {
      const pc = peers.get(m.peer) || (role === "viewer" && peer(m.peer));
      if (!pc) return;
      if (m.signal.candidate) await pc.addIceCandidate(m.signal.candidate);
      else {
        await pc.setRemoteDescription(m.signal.description);
        if (m.signal.description.type === "offer") {
          await pc.setLocalDescription(await pc.createAnswer());
          send({ op: "signal", signal: { description: pc.localDescription } });
        }
      }
    } else if (m.op === "taken") {
      cleanup();
      notice("Someone else is already live.");
    } else if (m.op === "started") {
      room = m.id;
      role = "host";
      try {
        recording.start(1000);
      } catch (err) {
        send({ op: "leave" });
        cleanup();
        notice("Broadcast could not start. " + err.message);
        return;
      }
      $("air").disabled = false;
      $("air").textContent = "End & save";
      $("share").hidden = false;
      $("topic").hidden = true;
      feedback("Keep this page open and your screen on.");
      navigator.wakeLock
        ?.request("screen")
        .then((lock) => (wake = lock))
        .catch(() => {});
    } else if (m.op === "failed") {
      if (role === "host") cleanup();
      notice(
        "Replay could not be saved. Check the PC’s recovery folder and storage.",
      );
    }
  }
  function connect() {
    launch.textContent = "Connecting…";
    socket = new WebSocket(
      (location.protocol === "https:" ? "wss://" : "ws://") +
        location.host +
        "/signal",
    );
    socket.onmessage = (e) =>
      receive(JSON.parse(e.data)).catch((err) => feedback(err.message));
    socket.onclose = () => {
      if (role) {
        cleanup();
        notice("Disconnected. The PC will try to save the received recording.");
      }
      launch.textContent = "Reconnecting…";
      setTimeout(connect, 2000);
    };
  }
  function open(viewer) {
    role = viewer ? "viewer" : "preview";
    $("caption").textContent = viewer
      ? $("headline").textContent
      : "Camera preview";
    $("controls").hidden = $("topic").hidden = viewer;
    $("share").hidden = true;
    $("exitLive").disabled = false;
    display.controls = viewer;
    display.muted = true;
    feedback(
      viewer
        ? "Use the player controls to turn on sound."
        : "Your broadcast will be recorded for replay.",
    );
    stage.showModal();
  }
  function watch() {
    open(true);
    send({ op: "join" });
  }
  const camera = () => ({
    facingMode: { ideal: facing },
    width: { ideal: 960 },
    height: { ideal: 540 },
    frameRate: { ideal: 24 },
  });
  launch.onclick = async (e) => {
    e.preventDefault();
    if (socket.readyState !== 1) return;
    if (room) return watch();
    open(false);
    $("air").disabled = $("flip").disabled = $("mic").disabled = true;
    $("mic").textContent = "Mute";
    $("air").textContent = "Go live";
    $("topic").value = "Live broadcast " + new Date().toLocaleString();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: camera(),
      });
      if (role !== "preview") return stop(stream);
      media = display.srcObject = stream;
      await display.play();
      $("air").disabled = $("flip").disabled = $("mic").disabled = false;
    } catch {
      feedback(
        "Allow camera and microphone access and check that your device trusts the Reelbox certificate.",
      );
    }
  };
  $("flip").onclick = async () => {
    $("flip").disabled = true;
    facing = facing === "user" ? "environment" : "user";
    const previous = media.getVideoTracks()[0];
    previous?.stop();
    if (previous) media.removeTrack(previous);
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        video: camera(),
      });
      if (!stage.open) return stop(next);
      media.addTrack(next.getVideoTracks()[0]);
      display.srcObject = media;
      await display.play();
    } catch {
      feedback("Could not switch cameras. Tap Flip camera to retry.");
    }
    $("flip").disabled = false;
  };
  $("mic").onclick = () => {
    const track = media.getAudioTracks()[0];
    track.enabled = !track.enabled;
    $("mic").textContent = track.enabled ? "Mute" : "Unmute";
  };
  $("share").onclick = async () => {
    const url = location.origin + "/?watch=" + room;
    try {
      await navigator.clipboard.writeText(url);
      feedback("Viewer link copied.");
    } catch {
      feedback(url);
    }
  };
  $("air").onclick = () => {
    if (role === "host") {
      $("air").disabled = true;
      recording.stop();
      return;
    }
    try {
      // A stable canvas track lets the camera change without ending the recorder.
      const canvas = document.createElement("canvas");
      canvas.width = display.videoWidth;
      canvas.height = display.videoHeight;
      const ctx = canvas.getContext("2d");
      function draw() {
        if (display.readyState < 2) return;
        const scale = Math.min(
          canvas.width / display.videoWidth,
          canvas.height / display.videoHeight,
        );
        const w = display.videoWidth * scale,
          h = display.videoHeight * scale;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(
          display,
          (canvas.width - w) / 2,
          (canvas.height - h) / 2,
          w,
          h,
        );
      }
      draw();
      frame = setInterval(draw, 1000 / 24);
      capture = canvas.captureStream(24);
      capture.addTrack(media.getAudioTracks()[0]);
      recording = new MediaRecorder(capture, { videoBitsPerSecond: 1800000 });
      const connection = socket;
      recording.ondataavailable = (e) => {
        if (e.data.size && connection.readyState === 1) connection.send(e.data);
        if (connection.bufferedAmount > 32000000) connection.close();
      };
      recording.onstop = () => {
        if (connection.readyState !== 1 || role !== "host") return;
        send({ op: "leave" });
        cleanup();
        notice("Saving replay to your library…");
      };
      send({
        op: "start",
        title: $("topic").value,
        mp4: recording.mimeType.includes("mp4"),
      });
      $("air").disabled = $("exitLive").disabled = true;
    } catch (err) {
      clearInterval(frame);
      feedback("Recording unavailable. " + err.message);
    }
  };
  $("exitLive").onclick = () => {
    if (role === "viewer") send({ op: "leave" });
    cleanup();
  };
  stage.oncancel = (e) => {
    e.preventDefault();
    $("exitLive").click();
  };
  window.addEventListener("beforeunload", (e) => {
    if (role === "host") {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  connect();
}
