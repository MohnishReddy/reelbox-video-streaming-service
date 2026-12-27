lucide.createIcons();
const $ = (id) => document.getElementById(id);
const dialog = document.querySelector("dialog:not(#stage)"),
  video = dialog.querySelector("video");
let videos = [],
  online = false,
  busy = false,
  recorder,
  timer,
  generation = 0;

function render() {
  const query = $("search").value.trim().toLowerCase();
  const list = videos.filter((v) => v.title.toLowerCase().includes(query));
  if ($("sort").selectedIndex === 1) list.reverse();
  if ($("sort").selectedIndex === 2)
    list.sort((a, b) => a.title.localeCompare(b.title));
  $("count").textContent = videos.length;
  $("empty").hidden = list.length > 0;
  $("message").textContent = !online
    ? "Storage unavailable"
    : videos.length
      ? "No matching videos"
      : "No videos yet";
  $("hint").textContent = !online
    ? "Check the storage service or data directory, then refresh."
    : videos.length
      ? "Try another search."
      : "Record or upload a video to see it here.";
  $("library").replaceChildren(
    ...list.map((item) => {
      const button = document.createElement("button");
      button.className = "card";
      button.innerHTML = '<img loading="lazy" alt=""><b></b><p></p>';
      button.firstChild.src = "/" + item.id + "/cover.jpg";
      button.children[1].textContent = item.title;
      button.lastChild.textContent = [
        item.recorded ? "Recorded" : "Uploaded",
        new Date(item.created).toLocaleDateString(),
        (item.original.size / 1048576).toFixed(1) + " MB",
      ].join(" · ");
      button.onclick = () => openPlayer(item);
      return button;
    }),
  );
}
async function refresh() {
  try {
    const res = await fetch("/videos");
    if (!res.ok) throw Error();
    videos = await res.json();
    online = true;
  } catch {
    online = false;
  }
  $("status").textContent = online ? "Storage connected" : "Storage offline";
  $("status").classList.toggle("online", online);
  render();
}
$("refresh").onclick = refresh;
$("search").oninput = $("sort").onchange = render;
refresh();

function notice(text) {
  $("notice").hidden = !text;
  $("notice").textContent = text;
}
function upload(blob, title, recorded = false) {
  if (busy) return;
  if (!blob?.size) return notice("No video data. Please try again.");
  busy = $("upload").disabled = $("record").disabled = true;
  const request = new XMLHttpRequest();
  request.open(
    "POST",
    "/videos?title=" +
      encodeURIComponent(title) +
      (recorded ? "&recorded" : ""),
  );
  notice("Uploading…");
  request.upload.onprogress = (e) =>
    notice(
      e.loaded === e.total
        ? "Preparing playback and saving to storage…"
        : "Uploading " + Math.round((100 * e.loaded) / e.total) + "%",
    );
  request.onloadend = () => {
    busy = $("upload").disabled = $("record").disabled = false;
    if (request.status === 200) {
      notice("");
      $("search").value = "";
      refresh();
    } else {
      notice(request.responseText || "Upload interrupted. ");
      const retry = document.createElement("button");
      retry.textContent = "Retry";
      retry.onclick = () => upload(blob, title, recorded);
      $("notice").append(" ", retry);
      if (recorded) {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = title + (blob.type.includes("mp4") ? ".mp4" : ".webm");
        link.textContent = "Save recording locally";
        $("notice").append(" ", link);
      }
    }
  };
  request.send(blob);
}
$("upload").onclick = () => $("file").click();
function choose(file) {
  if (file) upload(file, file.name);
}
$("file").onchange = (e) => {
  choose(e.target.files[0]);
  e.target.value = "";
};
window.ondragover = (e) => e.preventDefault();
window.ondrop = (e) => {
  e.preventDefault();
  if (!dialog.open) choose(e.dataTransfer.files[0]);
};

function show(title, camera) {
  $("title").textContent = title;
  $("error").textContent = "";
  $("download").hidden = camera;
  $("camera").hidden = !camera;
  video.controls = !camera;
  video.muted = camera;
  dialog.showModal();
}
function closeDialog() {
  generation++;
  clearInterval(timer);
  video.srcObject?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
  video.removeAttribute("src");
  video.load();
  dialog.close();
}
dialog.oncancel = (e) => {
  e.preventDefault();
  if (!$("close").disabled) closeDialog();
};
$("close").onclick = closeDialog;
function openPlayer(item) {
  show(item.title, false);
  video.src = "/" + item.id + "/play.mp4";
  $("download").href = "/" + item.id + "/original";
  $("download").download = item.title;
}
video.onerror = () => {
  if (dialog.open && video.hasAttribute("src"))
    $("error").textContent =
      "Playback failed. Check storage or download the original.";
};

$("record").onclick = async () => {
  if (!window.isSecureContext && navigator.maxTouchPoints > 0) {
    const capture = document.createElement("input");
    capture.type = "file";
    capture.accept = "video/*";
    capture.setAttribute("capture", "user");
    capture.onchange = () => {
      const clip = capture.files[0];
      if (clip) upload(clip, "Recording " + new Date().toLocaleString(), true);
    };
    capture.click();
    return;
  }
  show("Camera preview", true);
  const current = ++generation;
  $("toggle").disabled = true;
  $("toggle").textContent = "Start recording";
  $("name").value = "Recording " + new Date().toLocaleString();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true,
    });
    if (current !== generation)
      return stream.getTracks().forEach((t) => t.stop());
    video.srcObject = stream;
    recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: recorder.mimeType });
      $("close").disabled = false;
      closeDialog();
      upload(blob, $("name").value.trim() || "Recording", true);
    };
    $("toggle").disabled = false;
  } catch {
    video.srcObject?.getTracks().forEach((t) => t.stop());
    $("error").textContent =
      "Camera or microphone unavailable. Check device permissions and use localhost or HTTPS.";
  }
};
$("toggle").onclick = () => {
  if (recorder.state === "recording") {
    $("toggle").disabled = true;
    recorder.stop();
    return;
  }
  recorder.start(1000);
  $("close").disabled = true;
  $("toggle").textContent = "Stop & save";
  const start = Date.now();
  function tick() {
    const s = Math.floor((Date.now() - start) / 1000);
    $("title").textContent =
      "● Recording  " +
      Math.floor(s / 60) +
      ":" +
      String(s % 60).padStart(2, "0");
  }
  tick();
  timer = setInterval(tick, 500);
};
window.onbeforeunload = (e) => {
  if (busy || recorder?.state === "recording") {
    e.preventDefault();
    e.returnValue = "";
  }
};
