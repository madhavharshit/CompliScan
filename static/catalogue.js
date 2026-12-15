// A snapshot of the original OCR and the catalogue at scan time. Reopening a
// report or saving a correction must never trigger a new product lookup.
function renderCatalogue(host, result, lang) {
  host.replaceChildren();
  const snapshot = result.catalogue;
  host.hidden = !snapshot;
  if (!snapshot) return;

  const tr = (en, hi) => lang === "hi" ? hi : en;
  function add(parent, tag, content, style) {
    const element = document.createElement(tag);
    element.textContent = content;
    if (style) element.className = style;
    parent.append(element);
    return element;
  }
  const messages = {
    no_code: tr("No readable EAN-13. Include a clear barcode photo.", "EAN-13 नहीं मिला। बारकोड की स्पष्ट फ़ोटो लें।"),
    mixed_codes: tr("Multiple EANs. Check the photos before comparing products.", "कई EAN मिले। तुलना से पहले फ़ोटो जाँचें।"),
    disabled: tr("Catalogue lookup is disabled.", "कैटलॉग खोज बंद है।"),
    not_found: tr("No product listed for this EAN.", "इस EAN के लिए कोई उत्पाद सूचीबद्ध नहीं है।"),
    rate_limited: tr("Lookup limit reached. Check the label manually.", "खोज सीमा पूरी हुई। लेबल स्वयं जाँचें।"),
    unavailable: tr("Lookup unavailable. Check the label manually.", "खोज उपलब्ध नहीं है। लेबल स्वयं जाँचें।"),
  };
  add(host, "h3", tr("Catalogue comparison", "कैटलॉग से तुलना"));
  const title = snapshot.provider === "world.openfoodfacts.net" ? "Open Food Facts (staging)" : "Open Food Facts";
  const source = add(host, "div", "", "catalogue-source");
  if (/^[0-9]{13}$/.test(snapshot.code)) {
    const domain = snapshot.provider === "world.openfoodfacts.net" ? "world.openfoodfacts.net" : "world.openfoodfacts.org";
    const link = add(source, "a", title + " · " + snapshot.code);
    link.href = "https://" + domain + "/product/" + snapshot.code;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  } else {
    source.textContent = title;
  }
  if (snapshot.fetched_at) {
    const origin = {
      live: tr("Retrieved", "प्राप्त"),
      cache: tr("Cached", "कैश में"),
      stale: tr("Outdated cache. Verify manually", "पुराना कैश। स्वयं जाँचें"),
    };
    add(host, "p", origin[snapshot.source] + " · " + new Date(snapshot.fetched_at).toLocaleString(
      lang === "hi" ? "hi-IN" : "en-IN"), snapshot.source === "stale" ? "catalogue-caution" : "");
  }
  if (snapshot.status !== "found") {
    add(host, "p", messages[snapshot.status] || messages.unavailable);
    return;
  }

  const photo = id => {
    const index = (result.images || []).findIndex(image => image.image_id === id);
    return index < 0 ? "" : tr("Photo ", "फ़ोटो ") + (index + 1);
  };
  const sources = snapshot.barcode_images.map(photo).filter(Boolean);
  if (sources.length) add(host, "p", tr("Barcode · ", "बारकोड · ") + sources.join(", "));
  const latest = result.recaptures?.at(-1)?.comparisons || {};
  const brand = latest.brand || snapshot.comparisons.brand;
  if (!brand?.ocr && snapshot.product.brands) add(host, "p", tr("Listed brand · ", "सूचीबद्ध ब्रांड · ") + snapshot.product.brands);
  const statuses = {
    match: tr("Matches", "मेल खाता है"),
    different: tr("Different · Check label", "अंतर है · लेबल जाँचें"),
    uncertain: tr("Uncertain OCR", "अस्पष्ट OCR"),
    incomparable: tr("Check manually", "स्वयं जाँचें"),
    missing: tr("Incomplete data", "अधूरी जानकारी"),
  };
  const labels = {
    brand: tr("Brand", "ब्रांड"),
    product_name: tr("Product name", "उत्पाद का नाम"),
    net_quantity: tr("Net quantity", "शुद्ध मात्रा"),
  };
  for (const key of Object.keys(labels)) {
    const original = snapshot.comparisons[key] || {};
    const field = latest[key] || original;
    if (key === "brand" && !field.ocr) continue;
    const section = add(host, "div", "", "catalogue-field");
    const heading = add(section, "div", "", "catalogue-heading");
    add(heading, "b", labels[key]);
    add(heading, "span", statuses[field.status], field.status === "different" ? "catalogue-caution" : "");
    const rows = add(section, "dl", "");
    if (field.image_id !== original.image_id || field.ocr !== original.ocr) {
      add(rows, "dt", tr("First OCR", "पहला OCR"));
      add(rows, "dd", original.ocr || "—");
    }
    add(rows, "dt", ["OCR", photo(field.image_id)].filter(Boolean).join(" · "));
    add(rows, "dd", field.ocr || "—");
    add(rows, "dt", tr("Catalogue", "कैटलॉग"));
    add(rows, "dd", field.catalogue || "—");
  }
  add(host, "p", tr("Photo readings exclude officer edits. Community data does not affect screening.",
    "फ़ोटो के OCR में अधिकारी के सुधार शामिल नहीं हैं। सामुदायिक जानकारी से जाँच का परिणाम नहीं बदलता।"));
  const credit = add(host, "a", "© Open Food Facts contributors · ODbL");
  credit.href = "https://opendatacommons.org/licenses/odbl/1-0/";
  credit.target = "_blank";
  credit.rel = "noopener noreferrer";
}
