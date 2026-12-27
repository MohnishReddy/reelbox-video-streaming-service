process.argv.push("--live");
process.env.PORT = "3499";
process.env.BLOB_BASE_URL = "http://127.0.0.1:8080";
const bucket = (process.env.BLOB_BUCKET =
  "test-" + require("crypto").randomUUID());
const fs = require("fs");
const cwd = process.cwd();
const temp = fs.mkdtempSync(
  require("path").join(require("os").tmpdir(), "reelbox-tls-"),
);
process.env.LAN_IP = "127.0.0.1";
try {
  process.chdir(temp);
  require("./cert");
  require("./server");
} finally {
  process.chdir(cwd);
  fs.rmSync(temp, { recursive: true, force: true });
}
const storage = process.env.BLOB_BASE_URL + "/" + bucket;
async function test() {
  const browser = await require("playwright-core").chromium.launch({
    channel: "chrome",
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
    ],
  });
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 390, height: 844 },
  });
  context.setDefaultTimeout(12000);
  const url = "https://" + process.env.LAN_IP + ":3499/";
  async function page() {
    const p = await context.newPage();
    p.on("pageerror", (e) => console.error(e.message));
    await p.goto(url);
    return p;
  }
  try {
    const host = await page();
    await host.click('#launch:has-text("Go live")');
    await host.click("#air");
    await host.waitForSelector("#share:visible");
    console.log("Broadcast started");
    for (let i = 0; i < 2; i++) {
      const viewer = await page();
      await viewer.click('#launch:has-text("Watch live")');
      await viewer.waitForFunction(
        () => document.querySelector("#stage video").currentTime > 0.5,
      );
      console.log("Viewer connected", i + 1);
    }
    await host.bringToFront();
    await host.click("#mic");
    await host.click("#flip");
    await host.waitForSelector("#flip:enabled");
    await host.click("#air");
    await host
      .waitForSelector(".card", { timeout: 45000 })
      .catch(async (err) => {
        console.log(await host.innerText("body"));
        throw err;
      });
    await host.click(".card");
    await host.waitForFunction(
      () => document.querySelector("dialog:not(#stage) video").currentTime > 0,
    );
    console.log("Replay passed");
  } finally {
    await browser.close();
    await contextCleanup();
  }
}
async function contextCleanup() {
  const client = await require("playwright-core").request.newContext();
  const list = await client.get(storage);
  if (list.ok()) {
    for (const key of (await list.json()) || [])
      await client.delete(storage + "/" + key);
    await client.delete(storage);
  }
  await client.dispose();
}
test().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
