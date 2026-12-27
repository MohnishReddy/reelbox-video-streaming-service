const assert = require("assert");
const http = require("http");
const fs = require("fs");
if (process.argv.includes("--disk"))
  process.env.REELBOX_TEST_DIR = fs.mkdtempSync(
    require("path").join(require("os").tmpdir(), "reelbox-test-"),
  );
process.env.BLOB_BASE_URL = "http://127.0.0.1:8080";
process.env.PORT = "3199";
const bucket = (process.env.BLOB_BUCKET =
  "test-" + require("crypto").randomUUID());
const storage = "http://127.0.0.1:8080/" + bucket;
const local = "http://127.0.0.1:3199";
require("./server");
function call(path, method = "GET", body, headers = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request(path, { method, headers }, async (res) => {
      const parts = [];
      for await (const p of res) parts.push(p);
      const bytes = Buffer.concat(parts);
      if (res.statusCode >= 300)
        return reject(
          Error(res.statusCode + " " + bytes.toString().slice(0, 150)),
        );
      resolve({ bytes, headers: res.headers, status: res.statusCode });
    });
    r.on("error", reject);
    r.end(body);
  });
}
async function test() {
  try {
    const src = require("child_process").execFileSync(
      require("ffmpeg-static"),
      [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=1280x720:rate=25",
        "-t",
        "4",
        "-c:v",
        "mpeg4",
        "-q:v",
        "2",
        "-f",
        "avi",
        "pipe:1",
      ],
      { maxBuffer: 16000000, windowsHide: true },
    );
    const item = JSON.parse(
      (
        await call(local + "/videos?title=Test", "POST", src, {
          "Content-Type": "video/x-msvideo",
        })
      ).bytes,
    );
    assert.equal(
      JSON.parse((await call(local + "/videos")).bytes)[0].id,
      item.id,
    );
    const url = local + "/" + item.id;
    assert(src.equals((await call(url + "/original")).bytes));
    const part = await call(url + "/play.mp4", "GET", null, {
      Range: "bytes=10-99",
    });
    assert.equal(part.status, 206);
    assert.equal(part.bytes.length, 90);
    assert.equal(
      part.headers["content-range"],
      "bytes 10-99/" + item.playback.size,
    );
    console.log("Passed", item);
    await browserTest();
  } finally {
    if (process.env.REELBOX_TEST_DIR && process.argv.includes("--disk"))
      fs.rmSync(process.env.REELBOX_TEST_DIR, { recursive: true, force: true });
    else {
      for (const key of JSON.parse((await call(storage)).bytes) || [])
        await call(storage + "/" + key, "DELETE");
      await call(storage, "DELETE");
    }
  }
}
test().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
async function browserTest() {
  const browser = await require("playwright-core").chromium.launch({
    channel: "chrome",
    headless: true,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e) => console.error(e.message));
    await page.goto(local);
    await page.waitForSelector(".card");
    await page.click(".card");
    await page.waitForFunction(
      () => document.querySelector("dialog:not(#stage) video").currentTime > 0,
    );
    await page.click("#close");
    await page.click("#record");
    await page.click("#toggle");
    await page.waitForTimeout(2100);
    await page.click("#toggle");
    await page.waitForSelector(".card:nth-child(2)");
    await page.reload();
    await page.click(".card");
    await page.waitForFunction(
      () => document.querySelector("dialog:not(#stage) video").currentTime > 0,
    );
    console.log("Playback and recording passed");
  } finally {
    await browser.close();
  }
}
