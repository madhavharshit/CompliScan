const { test } = require("node:test");
const assert = require("node:assert/strict");
const { measure } = require("../static/camera.js");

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
