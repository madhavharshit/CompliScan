const test = require("node:test");
const assert = require("node:assert/strict");
const { targets, guide } = require("../static/recapture.js");

function inspection(...checks) {
  return { compliance: { checks, conflicts: [] } };
}

test("small-print readings request verification in both languages", () => {
  const run = inspection({id: "date", status: "REVIEW", field: {ocr_status: "small_print_only"}});
  assert.match(targets(run, "en")[0].reason, /small print/);
  assert.match(targets(run, "hi")[0].reason, /मूल फ़ोटो/);
  run.compliance.checks[0].status = "PASS";
  assert.deepEqual(targets(run, "en"), []);
});

test("corrected-only values require confirmation on the original photo", () => {
  const run = inspection({id: "mrp", status: "REVIEW", field: {ocr_status: "corrected_only"}});
  assert.match(targets(run, "en")[0].reason, /original photo/);
  assert.match(targets(run, "hi")[0].reason, /मूल फ़ोटो/);
  run.compliance.checks[0].status = "PASS";
  assert.deepEqual(targets(run, "en"), []);
});

test("region-only suggestions ask for a photo until the officer verifies them", () => {
  const run = inspection({id: "date", status: "REVIEW", field: {ocr_status: "region_only"}});
  assert.match(targets(run, "en")[0].reason, /region OCR/);
  assert.match(targets(run, "hi")[0].reason, /हिस्से/);
  run.compliance.checks[0].status = "PASS";
  run.compliance.checks[0].field.officer_verified = true;
  assert.deepEqual(targets(run, "en"), []);
});

test("OCR disagreements take priority and preview-only fields request confirmation", () => {
  const run = inspection(
    {id: "date", status: "REVIEW", field: {ocr_status: "preview_only"}},
    {id: "net_quantity", status: "REVIEW", field: {ocr_status: "disagree"}},
    {id: "mrp", status: "PASS", field: {ocr_status: "disagree", officer_verified: true}},
  );
  run.catalogue = { comparisons: {net_quantity: {status: "different"}} };
  const plan = targets(run, "en");
  assert.deepEqual(plan.map(t => t.key), ["net_quantity", "date"]);
  assert.match(plan[0].reason, /OCR readings differ/);
  assert.match(plan[1].reason, /preview OCR/);
  assert.match(targets(run, "hi")[0].reason, /अलग/);
});

test("price evidence takes priority over quantity, catalogue, missing fields and quality", () => {
  const run = inspection(
    { id: "readability", status: "NOT_ASSESSABLE" },
    { id: "manufacturer", status: "REVIEW" },
    { id: "date", status: "NOT_ASSESSABLE" },
    { id: "mrp", status: "PASS", field: { officer_verified: true } },
    { id: "product_name", status: "PASS" },
    { id: "net_quantity", status: "REVIEW", field: { alternatives: ["70 g", "90 g"] } },
  );
  run.catalogue = { comparisons: { product_name: { status: "different", catalogue: "Tea" } } };
  run.compliance.conflicts.push({ type: "MRP_CONFLICT", values: [25, 30] });
  const original = JSON.stringify(run);
  const plan = targets(run, "en");
  assert.deepEqual(plan.map(item => item.key),
    ["mrp", "net_quantity", "product_name", "date", "manufacturer", "readability"]);
  assert.match(plan[0].reason, /₹25.*₹30.*Supervisor/);
  assert.match(plan[1].reason, /70 g.*90 g/);
  assert.match(plan[2].reason, /Tea/);
  assert.equal(JSON.stringify(run), original);
});

test("a matching close-up clears a catalogue prompt and officer edits stay verified", () => {
  const run = inspection({ id: "net_quantity", status: "PASS" });
  run.catalogue = { comparisons: { net_quantity: { status: "different", catalogue: "90 g" } } };
  assert.equal(targets(run, "en")[0].side, "front");
  run.recaptures = [{ comparisons: { net_quantity: { status: "match" } } }];
  assert.deepEqual(targets(run, "en"), []);
  run.recaptures = [];
  run.compliance.checks[0].field = { officer_verified: true };
  assert.deepEqual(targets(run, "en"), []);
});

test("guidance uses active checks, panel-specific hints and Hindi translations", () => {
  const run = inspection({ id: "date", status: "NOT_ASSESSABLE" });
  const [date] = targets(run, "hi");
  assert.equal(date.side, "bottom");
  assert.match(date.hint, /तारीख/);
  assert.equal(guide("country_of_origin", "en").side, "back");
  assert.equal(guide("package", "en").side, "");
  assert.deepEqual(targets(inspection({ id: "date", status: "PASS" }), "en"), []);
});

test("a brand mismatch requests the front without adding another declaration", () => {
  const run = inspection({ id: "product_name", status: "PASS" });
  run.catalogue = { comparisons: { brand: { status: "different", catalogue: "Hill" } } };
  const [item] = targets(run, "en");
  assert.equal(item.key, "product_name");
  assert.equal(item.side, "front");
  assert.match(item.reason, /Brand.*Hill/);
  assert.match(targets(run, "hi")[0].reason, /ब्रांड/);
  run.recaptures = [{ comparisons: { brand: { status: "match" } } }];
  assert.deepEqual(targets(run, "en"), []);
});
