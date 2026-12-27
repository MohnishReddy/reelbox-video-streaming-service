const fs = require("fs");
const path = require("path");
const send = require("send");
const root = process.env.REELBOX_TEST_DIR || path.join(__dirname, ".reelbox");
const videoId = /^[a-f0-9-]{36}$/;

async function publish(dir, item) {
  await fs.promises.mkdir(root, { recursive: true });
  const destination = path.join(root, item.id);
  await fs.promises.mkdir(destination);
  try {
    for (const filename of ["original", "play.mp4", "cover.jpg", "info.json"]) {
      await fs.promises.copyFile(
        path.join(dir, filename),
        path.join(destination, filename),
      );
    }
  } catch (err) {
    await fs.promises.rm(destination, { recursive: true, force: true });
    throw err;
  }
}
async function list() {
  await fs.promises.mkdir(root, { recursive: true });
  const items = [];
  for (const id of await fs.promises.readdir(root)) {
    if (!videoId.test(id)) continue;
    const file = path.join(root, id, "info.json");
    if (fs.existsSync(file))
      items.push(JSON.parse(await fs.promises.readFile(file, "utf8")));
  }
  return items;
}
function serve(req, res, key) {
  if (key.endsWith("/original"))
    res.setHeader("Content-Disposition", "attachment");
  send(req, key, { root, index: false }).pipe(res);
}
module.exports = { publish, list, serve };
