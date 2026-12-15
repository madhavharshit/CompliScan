// Capture planning is local. Only the server can assess a declaration.
const CaptureCoverage = (() => {
  const panels = {
    front: ["product_name", "net_quantity"],
    back: ["mrp", "manufacturer", "address", "consumer_care"],
    bottom: ["date"],
    top: ["date"],
  };
  const standard = [...panels.front, ...panels.back, "date"];
  const origin = "country_of_origin";

  function keys(imported) {
    return imported ? [...standard, origin] : [...standard];
  }

  // A targeted close-up may show only one line of a larger panel.
  function includes(shot, key, target) {
    if (typeof shot.marks?.[key] === "boolean") return shot.marks[key];
    if (target && target.key !== "package" && target.key !== "readability") {
      return key === target.key && shot.view === target.side;
    }
    return panels[shot.view]?.includes(key) || false;
  }

  function assessed(compliance, images = []) {
    const checks = compliance?.checks || [];
    const imported = compliance?.import_evidence || checks.some(c => c.id === origin);
    const priceConflict = compliance?.conflicts?.some(c => c.type === "MRP_CONFLICT");
    return keys(imported).map(key => {
      const check = checks.find(c => c.id === key);
      const field = check?.field || compliance?.fields?.[key];
      // Corrections can supply an entirely missing value. A later close-up
      // may supply the photograph while the officer's value stays in place.
      let source = images.findIndex(image => image.image_id && image.image_id === field?.image_id);
      if (field?.officer_verified && source < 0) {
        source = images.findIndex(image => image.fields?.[key]?.detected);
      }
      let status = "missing";
      if ((key === "mrp" && priceConflict) || check?.status === "REVIEW" || check?.status === "FAIL") {
        status = "review";
      } else if (check?.status === "PASS" && field?.detected) {
        status = "detected";
        if (field.officer_verified) status = source < 0 && !field.ai_value ? "typed" : "verified";
      }
      return { key, status, source, covered: status === "detected" || status === "verified" };
    });
  }

  function plan(photos, { imported = false, previous = null, images = [], target = null, preview = false } = {}) {
    const prior = assessed(previous, images);
    const readings = preview ? photos.map(shot => shot.preview).filter(r => r?.fields) : [];
    const active = keys(imported || prior.some(row => row.key === origin) || readings.some(r => r.import_evidence));
    const prices = new Set(readings.flatMap(r => r.prices));
    const quantities = new Set(readings.map(r => r.fields.net_quantity?.unit_key).filter(Boolean));
    const rows = active.map(key => {
      const saved = prior.find(row => row.key === key);
      const candidates = photos.filter(shot => preview ? shot.preview?.fields?.[key] : includes(shot, key, target));
      const clear = candidates.some(shot => shot.quality?.issue === "ready" &&
        (!preview || (shot.preview.fields[key].reliable &&
          (key !== "product_name" || shot.preview.titleConfirmed))));
      if ((key === "mrp" && prices.size > 1) || (key === "net_quantity" && quantities.size > 1)) {
        return { key, status: "conflict", clear: false, covered: false };
      }
      const resolved = saved?.covered || false;
      let status = saved?.status || "missing";
      if (!resolved && clear) {
        const marked = candidates.some(shot => shot.quality?.issue === "ready" && shot.marks?.[key]);
        status = saved?.status === "review" ? "pending" : preview ? "preview" : marked ? "marked" : "estimated";
      } else if (!resolved && candidates.length) status = preview ? "review" : "weak";
      return { key, status, clear, covered: resolved || clear };
    });

    const gaps = rows.filter(row => !row.covered);
    const focus = rows.find(row => row.key === target?.key);
    const hasClear = photos.some(shot => shot.quality?.issue === "ready");
    const unassigned = !preview && photos.some(shot => !active.some(key => includes(shot, key, target)));
    const priority = gaps.find(row => row.status === "conflict") || gaps.find(row => row.status === "review") ||
      gaps.find(row => row.status === "weak") || gaps[0];
    // A new, clear target can be reassessed even when other gaps remain.
    // Prior passes and catalogue values can never satisfy a new photo request.
    let ready = hasClear && !gaps.length;
    if (focus) ready = focus.clear;
    if (target?.key === "readability") ready = hasClear;
    if (preview && (readings.length !== photos.length || gaps.some(row => row.status === "conflict"))) ready = false;
    const next = focus?.key || (target?.key === "readability" ? "readability" : priority?.key);
    return { rows, gaps, ready, next, unassigned, hasClear };
  }

  return { keys, includes, assessed, plan };
})();
if (typeof module !== "undefined") module.exports = CaptureCoverage;
