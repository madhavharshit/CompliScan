const test = require("node:test");
const assert = require("node:assert/strict");
const { keys, assessed, plan } = require("../static/coverage.js");
const { checks } = require("../rules/screening_rules.json");

function shot(view, issue = "ready", marks = {}) {
  return { view, quality: issue ? { issue } : null, marks };
}

function inspection(missing = []) {
  return {
    checks: keys(false).map(id => missing.includes(id)
      ? { id, status: "NOT_ASSESSABLE", field: { detected: false } }
      : { id, status: "PASS", field: { detected: true } }),
    conflicts: [],
  };
}

function row(plan, key) {
  return plan.rows.find(item => item.key === key);
}

test("the checklist follows the screening rules including conditional origin, excluding readability", () => {
  for (const imported of [true, false]) {
    const active = checks.filter(c => c.id !== "readability" && (!c.when || imported));
    assert.deepEqual(keys(imported).sort(), active.map(c => c.id).sort());
  }
  assert.equal(plan([]).next, "product_name");
  assert.equal(plan([]).ready, false);
});

test("clear views fill distinct gaps, and a second front cannot substitute for a missing panel", () => {
  const front = shot("front"), back = shot("back");
  const partial = plan([front, shot("front"), back]);
  assert.deepEqual(partial.gaps.map(r => r.key), ["date"]);
  assert.equal(partial.ready, false);
  for (const side of ["top", "bottom"]) {
    const complete = plan([front, back, shot(side)]);
    assert.equal(complete.ready, true);
    assert.ok(complete.rows.every(r => r.status === "estimated"));
  }
  assert.equal(plan([front, back]).ready, false);
});

test("blur, glare, darkness, sparse detail and unavailable previews need a stronger source", () => {
  for (const issue of ["blur", "glare", "dark", "small", null]) {
    const photos = [shot("back"), shot("bottom"), shot("front", issue, { product_name: true })];
    const result = plan(photos);
    assert.equal(result.ready, false);
    assert.equal(row(result, "product_name").status, "weak");
    assert.equal(result.next, "product_name");
    assert.equal(plan([...photos, shot("front")]).ready, true);
  }
});

test("unknown views count only explicit marks, and marking a combined label needs no extra panels", () => {
  const unknown = shot("");
  assert.equal(plan([unknown]).gaps.length, 7);
  assert.equal(plan([unknown]).unassigned, true);
  const marks = Object.fromEntries(keys(false).map(key => [key, true]));
  const result = plan([shot("left", "ready", marks)]);
  assert.equal(result.ready, true);
  assert.ok(result.rows.every(item => item.status === "marked"));
  const noPrice = plan([shot("front"), shot("back", "ready", { date: true, mrp: false })]);
  assert.equal(noPrice.ready, false);
  assert.equal(noPrice.next, "mrp");
});

test("an origin statement needs its own mark on imported packages", () => {
  const photos = [shot("front"), shot("back"), shot("bottom")];
  const imported = plan(photos, { imported: true });
  assert.equal(imported.next, "country_of_origin");
  assert.equal(imported.ready, false);
  const origin = shot("right", "ready", { country_of_origin: true });
  assert.equal(plan([...photos, origin], { imported: true }).ready, true);
  const previous = { ...inspection(), import_evidence: true };
  assert.equal(plan([], { previous }).rows.length, 8);
  assert.equal(plan([origin], { previous }).ready, true);
});

test("retagging or removing a shot immediately changes the estimate without editing a photo", () => {
  const photos = [shot("front"), shot("back"), shot("top")];
  const copy = JSON.stringify(photos);
  assert.equal(plan(photos).ready, true);
  assert.equal(JSON.stringify(photos), copy);
  photos[1].view = "left";
  assert.equal(plan(photos).gaps.length, 4);
  photos.pop();
  assert.equal(plan(photos).gaps.length, 5);
  assert.equal(plan(Array.from({ length: 6 }, () => shot("front"))).ready, false);
});

test("targeted reassessment requires a clear new source and can proceed with other gaps", () => {
  const target = { key: "date", side: "bottom" };
  const previous = inspection(["date", "mrp"]);
  const opts = { target, previous };
  assert.equal(plan([], opts).ready, false);
  assert.equal(plan([shot("front")], opts).ready, false);
  assert.equal(plan([shot("bottom", "blur")], opts).ready, false);
  const result = plan([shot("right", "ready", { date: true })], opts);
  assert.equal(result.ready, true);
  assert.deepEqual(result.gaps.map(item => item.key), ["mrp"]);
  assert.equal(plan([shot("front")], { target, previous: inspection() }).ready, false);
  const focus = plan([shot("back")], { target: { key: "mrp", side: "back" } });
  assert.equal(focus.gaps.length, 6);
});

test("new photos cannot silently confirm conflicting prices or substitute catalogue data for OCR", () => {
  const previous = inspection(["net_quantity"]);
  previous.conflicts.push({ type: "MRP_CONFLICT", values: [25, 30] });
  Object.assign(previous.checks.find(c => c.id === "manufacturer").field,
    { officer_verified: true, ai_value: "ABC Foods" });
  previous.checks.find(c => c.id === "date").status = "REVIEW";
  const copy = JSON.stringify(previous);
  const result = plan([shot("back")], {
    previous, target: { key: "mrp", side: "back" }, catalogue: { quantity: "70 g" },
  });
  assert.equal(result.ready, true);
  assert.equal(row(result, "mrp").status, "pending");
  assert.equal(row(result, "net_quantity").status, "missing");
  assert.equal(row(result, "manufacturer").status, "verified");
  assert.equal(row(result, "date").status, "review");
  assert.equal(assessed(previous).find(r => r.key === "mrp").status, "review");
  assert.equal(JSON.stringify(previous), copy);
});

test("an officer entry is preserved but needs a photographic source to count as coverage", () => {
  const previous = inspection();
  const price = previous.checks.find(c => c.id === "mrp");
  price.field = { detected: true, officer_verified: true, ai_value: null, value: "25" };
  assert.equal(row(plan([], { previous }), "mrp").status, "typed");
  assert.equal(plan([shot("front")], { previous }).ready, false);
  const images = [{ image_id: "label" }, { image_id: "closeup", fields: { mrp: { detected: true } } }];
  const result = assessed(previous, images).find(r => r.key === "mrp");
  assert.equal(result.source, 1);
  assert.equal(result.status, "verified");
  assert.equal(price.field.value, "25");
});

test("readability needs a fresh clear shot and a revisit cannot inherit a previous run's coverage", () => {
  const previous = inspection();
  const opts = { target: { key: "readability", side: "" }, previous };
  assert.equal(plan([], opts).ready, false);
  assert.equal(plan([shot("", "blur")], opts).ready, false);
  assert.equal(plan([shot("")], opts).ready, true);
  assert.equal(plan([shot("")]).ready, false);
  assert.equal(plan([], { previous }).ready, false);
});
