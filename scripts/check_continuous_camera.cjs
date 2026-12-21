// Exercise the real video and JPEG path without opening hardware or sending photos.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium, webkit } = require("playwright");
const root = path.resolve(__dirname, "..", "static");
// For a near-duplicate final view, verify the manual shutter can override the hold.
const manualLast = process.argv.includes("--manual-last");
const touch = process.argv.includes("--touch");
const images = process.argv.slice(2).filter(arg => !["--webkit", "--manual-last", "--touch"].includes(arg));
if (images.length && images.length !== 3) throw new Error("Provide front, back and stamp images of one package");

async function run() {
  const browser = await (process.argv.includes("--webkit") ? webkit : chromium).launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 }, reducedMotion: "reduce", hasTouch: touch, isMobile: touch,
    });
    const errors = [], uploads = [];
    page.setDefaultTimeout(10000);
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => {
      const request = route.request();
      const { host, pathname } = new URL(request.url());
      if (host !== "ui.test") return route.abort();
      if (request.method() !== "GET") {
        uploads.push(pathname);
        return route.abort();
      }
      if (pathname === "/inspect") return route.fulfill({ path: path.join(root, "index.html") });
      if (pathname.startsWith("/static/")) return route.fulfill({ path: path.join(root, pathname.slice(8)) });
      if (pathname.startsWith("/face/")) return route.fulfill({ path: images[Number(pathname.slice(6))] });
      if (pathname === "/api/auth/me") return route.fulfill({ json: { role: "officer", id: "TEST", name: "Inspector" } });
      return route.fulfill({ json: { scans: [], followups: [], prefs: { lang: "en" } } });
    });
    await page.addInitScript(() => {
      localStorage.setItem("compliscan.session", JSON.stringify({ token: crypto.randomUUID() }));
    });
    await page.goto("https://ui.test/inspect");
    const find = selector => page.locator(selector);
    const activate = async (selector, key = "Enter") => {
      const control = find(selector + ":enabled");
      await control.waitFor({ state: "visible" });
      if (touch) await control.tap();
      else await control.press(key);
    };
    await activate("#home-scan-cta");
    await page.evaluate(async useImages => {
      const canvas = document.createElement("canvas");
      canvas.width = 720;
      canvas.height = 960;
      const ctx = canvas.getContext("2d");
      const faces = [];
      if (useImages) {
        for (let i = 0; i < 3; i++) {
          const img = new Image();
          img.src = "/face/" + i;
          await img.decode();
          faces.push(img);
        }
      }
      window.face = -1;
      function draw() {
        const i = window.face;
        ctx.fillStyle = i < 0 ? "#090909" : "#898989";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        if (i < 0) return;
        if (useImages) {
          const img = faces[i];
          const scale = Math.min(canvas.width / img.width, canvas.height / img.height);
          const w = img.width * scale, h = img.height * scale;
          ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        } else {
          ctx.fillStyle = ["#294160", "#edd9a3", "#436942"][i];
          ctx.fillRect(40 + 160*i, 10, 360, 920);
          ctx.fillStyle = "#eee";
          ctx.font = "bold 38px sans-serif";
          for (let y = 70; y < canvas.height; y += 58) ctx.fillText("Package " + i + "   Milk 500 ml", 75, y);
        }
      }
      setInterval(draw, 75);
      Object.defineProperty(navigator, "mediaDevices", { value: { async getUserMedia() {
        draw();
        window.stream = canvas.captureStream(15);
        return window.stream;
      } } });
    }, images.length > 0);
    const open = async () => {
      await activate("#btn-live-capture");
      await find("#camera-shutter:enabled").waitFor();
      assert.equal(await find("#camera-continuous").isChecked(), false);
    };
    const show = i => page.evaluate(index => { window.face = index; }, i);
    const count = async n => page.waitForFunction(expected =>
      document.querySelectorAll(".capture-photo").length === expected, n);
    const stopped = async () => {
      await find("#live-camera").waitFor({ state: "hidden" });
      assert.equal(await page.evaluate(() => window.stream.getTracks().every(t => t.readyState === "ended")), true);
    };
    await open();
    await activate("#camera-continuous", "Space");
    assert.equal(await find("#camera-continuous").isChecked(), true);
    await page.waitForTimeout(1550);
    assert.equal(await find(".capture-photo").count(), 0);
    for (const [width, height] of [[320, 640], [844, 390], [1366, 768], [390, 844]]) {
      await page.setViewportSize({ width, height });
      assert.ok(await find("#live-camera").evaluate(el =>
        el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1));
    }
    for (const [i, view] of ["front", "back", "bottom"].entries()) {
      assert.equal(await find("#camera-side").inputValue(), view);
      await show(i);
      if (i === 0 && process.env.PREVIEW_DIR) {
        await page.waitForTimeout(650);
        await page.screenshot({ path: path.join(process.env.PREVIEW_DIR, "camera.png") });
      }
      if (i === 2 && manualLast) {
        await page.waitForTimeout(2300);
        assert.equal(await find(".capture-photo").count(), 2);
        assert.match(await find("#camera-prompt").textContent(), /Move closer to the date stamp/);
        await activate("#camera-shutter");
      }
      try {
        await count(i + 1);
      } catch (error) {
        console.error(view, await find("#camera-prompt").textContent(), await find("#camera-score").textContent());
        if (process.env.PREVIEW_DIR) {
          await page.screenshot({ path: path.join(process.env.PREVIEW_DIR, "miss-" + view + ".png") });
        }
        throw error;
      }
      assert.equal(await find(".capture-photo select").nth(i).inputValue(), view);
      if (i === 0) {
        await page.waitForTimeout(1850);
        assert.equal(await find(".capture-photo").count(), 1);
        assert.match(await find("#camera-prompt").textContent(), /back label/);
        assert.equal(await find("#camera-cancel").textContent(), "Review photos");
      }
      console.log("Captured", view);
    }
    await stopped();
    assert.ok(await find("#btn-proceed-analysis").isEnabled());
    // Backgrounding during capture must release the stream, retain the
    // accepted views and leave continuous mode off on the next open.
    await open();
    await activate("#camera-continuous", "Space");
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await stopped();
    assert.equal(await find(".capture-photo").count(), 3);
    await open();
    await activate("#camera-shutter");
    if (touch) await find("#camera-cancel").tap();
    else await page.keyboard.press("Escape");
    await stopped();
    await page.waitForTimeout(520);
    assert.equal(await find(".capture-photo").count(), 3);
    assert.deepEqual(uploads, []);
    assert.deepEqual(errors, []);
    console.log("Dark frame, duplicates, review, cancellation, camera stop and no uploads passed");
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
