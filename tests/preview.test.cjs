const test = require("node:test");
const assert = require("node:assert/strict");
const { queue } = require("../static/preview.js");
const { keys, plan } = require("../static/coverage.js");

const options = { preview: true };
const flush = () => new Promise(resolve => setImmediate(resolve));

function shot(fields = keys(false)) {
  return {
    view: "front", quality: { issue: "ready" },
    preview: { fields: Object.fromEntries(fields.map(k => [k, { reliable: true }])), prices: [25] },
  };
}

test("manual marks remain local and a title requires confirmation on the same photo", () => {
  const front = shot();
  front.marks = Object.fromEntries(keys(false).map(k => [k, true]));
  delete front.preview.fields.date;
  assert.equal(plan([front]).ready, true);
  assert.deepEqual(plan([front], options).gaps.map(r => r.key), ["product_name", "date"]);
  front.preview.titleConfirmed = true;
  assert.equal(plan([front], options).next, "date");
  const date = shot(["date"]);
  assert.equal(plan([front, date], options).ready, true);
  date.preview.fields.date.reliable = false;
  assert.equal(plan([front, date], options).gaps[0].status, "review");
  assert.equal(plan([front]).ready, true);
});

test("importer evidence, quality and failed or unfinished readings affect readiness", () => {
  const photo = shot();
  photo.preview.titleConfirmed = true;
  photo.preview.import_evidence = true;
  assert.equal(plan([photo], options).next, "country_of_origin");
  const origin = shot(["country_of_origin"]);
  origin.quality.issue = "blur";
  assert.equal(plan([photo, origin], options).ready, false);
  origin.quality.issue = "ready";
  assert.equal(plan([photo, origin], options).ready, true);
  for (const preview of [undefined, { failed: true }]) {
    assert.equal(plan([photo, origin, { preview }], options).ready, false);
  }
});

test("price and quantity conflicts take priority over readiness, including targeted close-ups", () => {
  const first = shot(), second = shot();
  first.preview.titleConfirmed = true;
  const opts = { ...options, target: { key: "date" } };
  first.preview.fields.net_quantity.unit_key = second.preview.fields.net_quantity.unit_key = "mass-500";
  assert.equal(plan([first, second], opts).ready, true);
  second.preview.fields.net_quantity.unit_key = "volume-500";
  assert.equal(plan([first, second], opts).ready, false);
  assert.equal(plan([first, second], options).next, "net_quantity");
  second.preview.prices = [30];
  assert.ok(plan([first, second], options).gaps.every(r => r.status === "conflict"));
  first.preview.prices = [25, 30];
  assert.equal(plan([first], options).ready, false);
  assert.equal(plan([second], opts).ready, true);
});

test("queue serializes work and ignores removed, cancelled and late results", async () => {
  const pending = [];
  const load = (photo, signal) => new Promise(resolve => pending.push({ photo, signal, resolve }));
  let updates = 0;
  const q = queue(load, () => updates++);
  const a = {}, b = {}, c = {};
  q.sync([a, b, c]);
  q.sync([a, b, c]);
  assert.equal(pending.length, 1);
  q.sync([b, c]);
  assert.ok(pending[0].signal.aborted);
  assert.equal(pending[1].photo, b);
  pending[0].resolve({ stale: true });
  pending[1].resolve({ fields: {} });
  await flush();
  assert.equal(a.preview, undefined);
  assert.deepEqual(b.preview, { fields: {} });
  assert.equal(pending[2].photo, c);
  q.sync([]);
  assert.ok(pending[2].signal.aborted);
  pending[2].resolve({ stale: true });
  await flush();
  assert.equal(c.preview, undefined);
  assert.equal(updates, 1);
});

test("failed items wait for explicit retry and never block subsequent photos", async () => {
  let calls = 0;
  const q = queue(async () => {
    if (++calls === 1) throw new Error("offline");
    return { fields: {} };
  }, () => {});
  const a = {}, b = {};
  q.sync([a, b]);
  await flush();
  q.sync([a, b]);
  assert.deepEqual(a.preview, { failed: true });
  assert.deepEqual(b.preview, { fields: {} });
  assert.equal(calls, 2);
  delete a.preview;
  q.sync([a, b]);
  await flush();
  assert.deepEqual(a.preview, { fields: {} });
  assert.equal(calls, 3);
});

test("timeout advances the queue even if image decoding never settles", async () => {
  const a = {}, b = {};
  let signal;
  await new Promise(resolve => {
    const q = queue(async (photo, controllerSignal) => {
      if (photo === b) return { fields: {} };
      signal = controllerSignal;
      return new Promise(() => {});
    }, () => { if (b.preview) resolve(); }, 10);
    q.sync([a, b]);
  });
  assert.ok(signal.aborted);
  assert.ok(a.preview.failed);
  assert.deepEqual(b.preview, { fields: {} });
});
