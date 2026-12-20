const { test } = require("node:test");
const assert = require("node:assert/strict");
const { measure, bestFrame, bestPerView, captureFrames, fingerprint, steadyViews } = require("../static/camera.js");

function sample(invert = false, exposure = 0) {
  const pixels = new Uint8ClampedArray(64 * 64 * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    const shade = (((i / 4) % 64 < 32) !== invert ? 140 : 60) + exposure;
    pixels.set([shade, shade, shade, 255], i);
  }
  return { issue: "ready", print: fingerprint(pixels, 64, 64) };
}

test("continuous mode needs consecutive stable frames and a distinct view", () => {
  const tracker = steadyViews();
  const front = sample(), back = sample(true);
  const observe = (frame, now) => tracker.observe(frame, now);
  assert.equal(observe(front, 0), "steady");
  assert.equal(observe(back, 350), "steady");
  assert.equal(observe(front, 700), "steady");
  assert.equal(observe(front, 1050), "steady");
  assert.equal(observe(front, 1400), "steady");
  assert.equal(observe(front, 1750), "capture");
  assert.equal(tracker.matches(back), false);
  tracker.accept(front);
  assert.equal(observe(sample(false, 25), 2100), "turn");
  assert.equal(observe(back, 2450), "steady");
  assert.equal(observe(back, 2800), "steady");
  assert.equal(observe(back, 3150), "steady");
  assert.equal(observe(back, 3500), "capture");
  tracker.accept(back);
  assert.equal(observe(front, 3850), "turn");
});

test("poor light, stalled streams and changing views restart the hold", () => {
  const tracker = steadyViews(), frame = sample();
  tracker.observe(frame, 0);
  tracker.observe(frame, 400);
  assert.equal(tracker.observe({ ...frame, issue: "dark" }, 800), "quality");
  assert.equal(tracker.observe(frame, 1200), "steady");
  assert.equal(tracker.observe(frame, 3900), "steady");
  assert.equal(tracker.matches(null), false);
  tracker.reset();
  assert.equal(tracker.matches(frame), false);
});

function frame(light) {
  const rgba = new Uint8ClampedArray(128 * 128 * 4);
  for (let i = 0; i < 128 * 128; i++) {
    const value = light(i % 128, Math.floor(i / 128));
    rgba.set([value, value, value, 255], i * 4);
  }
  return measure(rgba, 128, 128);
}

test("darkness and clipped highlights override focus suggestions", () => {
  assert.equal(frame(() => 30).issue, "dark");
  assert.equal(frame(x => x < 60 ? 255 : 90).issue, "glare");
});

test("white packaging with sharp text is different from a clipped highlight", () => {
  const printed = frame((x, y) => (x % 9 < 2 && y % 16 < 8) ? 15 : 254);
  assert.equal(printed.issue, "ready");
  assert.ok(printed.score > 50);
  assert.equal(frame(() => 255).issue, "glare");
  assert.equal(frame(x => x < 70 ? 255 : (x % 9 < 2 ? 10 : 170)).issue, "glare");
});

test("fine edges score higher than a smooth field with similar brightness", () => {
  const lines = frame(x => x % 8 < 4 ? 30 : 210);
  const soft = frame(x => 120 + 10 * Math.sin(x / 8));
  assert.equal(lines.issue, "ready");
  assert.equal(soft.issue, "blur");
  assert.ok(lines.score > soft.score && lines.score <= 100 && soft.score >= 0);
});

test("a single sharp edge does not imply a frame full of readable text", () => {
  assert.equal(frame(x => x < 64 ? 15 : 240).issue, "small");
  assert.equal(measure(new Uint8Array(4), 1, 1), null);
});

const ready = score => ({ issue: "ready", score });

test("a clean frame beats warned frames even when glare creates sharper edges", () => {
  const scores = [null, { issue: "glare", score: 78 }, ready(57), ready(63), { issue: "dark", score: 65 }];
  assert.deepEqual(bestFrame(scores), { index: 3, count: 4, tied: false });
  assert.equal(bestFrame([{ issue: "blur", score: 18 }, { issue: "small", score: 30 }]).index, 1);
});

test("ties are stable, a later winner breaks them and missing previews never win", () => {
  assert.deepEqual(bestFrame([null, ready(NaN)]), { index: -1, count: 0, tied: false });
  assert.deepEqual(bestFrame([ready(0), null]), { index: 0, count: 1, tied: false });
  const tie = [ready(65), ready(65)];
  assert.deepEqual(bestFrame(tie), { index: 0, count: 2, tied: true });
  assert.deepEqual(bestFrame([...tie, ready(68)]), { index: 2, count: 3, tied: false });
});

test("repeated views are compared independently without changing evidence order or identity", () => {
  const photos = Object.freeze([
    { view: "front", quality: ready(63) }, { view: "back", quality: ready(61) },
    { view: "front", quality: ready(74) }, { view: "back", quality: ready(52) },
    { view: "", quality: ready(90) }, { view: "", quality: ready(89) },
  ].map(Object.freeze));
  const picks = bestPerView(photos);
  assert.equal(picks.size, 2);
  assert.ok(picks.has(photos[2]) && picks.has(photos[1]));
  assert.equal(bestPerView(photos.slice(0, 2)).size, 0);
  assert.equal(bestPerView([photos[0], { ...photos[2], view: "left" }]).size, 0);
});

test("a single usable frame, equal scores or warnings alone cannot earn a view badge", () => {
  for (const pair of [[null, ready(80)], [ready(80), ready(80)],
    [{ issue: "dark", score: 24 }, { issue: "blur", score: 28 }]]) {
    assert.equal(bestPerView(pair.map(quality => ({ view: "back", quality }))).size, 0);
  }
});

// A tiny canvas stand-in tracks the full-sized frame separately from its preview.
// Scoring still goes through the production luminance and edge measurements.
function cameraFixture(frames) {
  const video = {
    videoWidth: 1280, videoHeight: 720, readyState: 4, samples: 0, buffers: 0,
    ownerDocument: {
      createElement() {
        video.buffers++;
        return {
          getContext() { return this; },
          drawImage() {
            if (video.samples >= frames.length) throw new Error("Stream interrupted");
            this.pixels = frames[video.samples++];
          },
        };
      },
    },
  };
  const preview = {
    getContext() { return this; },
    drawImage(source) { this.pixels = source.pixels; },
    getImageData() {
      const data = new Uint8ClampedArray(this.width * this.height * 4);
      for (let i = 0; i < data.length; i += 4) {
        data[i] = data[i + 1] = data[i + 2] = this.pixels((i / 4) % this.width);
      }
      return { data };
    },
  };
  return { video, preview };
}

test("a burst keeps the sharp middle frame at full resolution using two reusable buffers", async () => {
  const sharp = x => x % 8 < 4 ? 30 : 210;
  const { video, preview } = cameraFixture([() => 10, sharp, () => 255]);
  const result = await captureFrames(video, preview, true, () => true);
  assert.equal(result.count, 3);
  assert.equal(result.canvas.pixels, sharp);
  assert.equal(result.canvas.width, video.videoWidth);
  assert.equal(result.canvas.height, video.videoHeight);
  assert.equal(video.buffers, 2);
});

test("single-shot capture skips the burst and a failed preview retains the shutter frame", async () => {
  for (const automatic of [false, true]) {
    const first = () => 100;
    const { video, preview } = cameraFixture([first]);
    preview.getContext = () => null;
    const result = await captureFrames(video, preview, automatic, () => true);
    assert.equal(result.canvas.pixels, first);
    assert.equal(result.count, 0);
    assert.equal(video.samples, 1);
  }
});

test("cancelling mid-burst prevents a late selection, while a stalled stream can use its first frame", async () => {
  const { video, preview } = cameraFixture([() => 120]);
  const pending = captureFrames(video, preview, true, () => video.samples === 0);
  assert.equal(await pending, null);
  assert.equal(video.samples, 1);
  const stalled = cameraFixture([() => 120]);
  const shot = await captureFrames(stalled.video, stalled.preview, true, () => true);
  assert.equal(shot.count, 1);
});

test("cloud copies stay within 2 MP for landscape, portrait and full HD video", () => {
  const { cloudSize } = require("../static/camera.js");
  assert.deepEqual(cloudSize(900, 1200), [900, 1200]);
  for (const [w, h] of [[1920, 1080], [4032, 3024], [3024, 4032], [2800, 2800], [7000, 250]]) {
    const [width, height] = cloudSize(w, h);
    assert.ok(width * height <= 2000000 && Math.max(width, height) <= 6000);
    assert.ok(Math.abs(width / w - height / h) <= 1 / Math.min(w, h));
  }
});
