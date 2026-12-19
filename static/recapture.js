// The queue guides capture only. The server independently screens each photo.
const Recapture = (() => {
  const guides = {
    mrp: ["back", "MRP", "एमआरपी", "Show the full MRP, currency and tax line. Include every price sticker.", "पूरी एमआरपी, मुद्रा और कर की पंक्ति दिखाएँ। हर मूल्य स्टिकर शामिल करें।"],
    net_quantity: ["front", "Net quantity", "शुद्ध मात्रा", "Frame the net weight or volume with its unit. Include any bonus and the printed total.", "वज़न या आयतन के साथ इकाई, अतिरिक्त मात्रा और छपी कुल मात्रा दिखाएँ।"],
    date: ["bottom", "Packing date", "पैकिंग की तारीख", "Check the base or seal. Include MFD or PKD beside the date and batch.", "तली या सील पर तारीख और बैच के साथ MFD या PKD दिखाएँ।"],
    product_name: ["front", "Product name", "उत्पाद का नाम", "Show the front panel with the brand, product name and variant.", "सामने के भाग में ब्रांड, उत्पाद का नाम और प्रकार दिखाएँ।"],
    manufacturer: ["back", "Manufacturer", "निर्माता", "Include the manufacturer or packer heading and full business name.", "निर्माता या पैकर का शीर्षक और पूरा नाम दिखाएँ।"],
    address: ["back", "Address", "पता", "Frame the full address, including city and PIN, under the company name.", "कंपनी के नाम के नीचे शहर और पिन सहित पूरा पता दिखाएँ।"],
    consumer_care: ["back", "Consumer care", "उपभोक्ता सेवा", "Show the consumer care heading and complete phone number or email.", "उपभोक्ता सेवा शीर्षक के साथ पूरा फ़ोन नंबर या ईमेल दिखाएँ।"],
    country_of_origin: ["back", "Country of origin", "मूल देश", "Include the origin statement and adjacent importer details.", "मूल देश और पास में छपे आयातक के विवरण दिखाएँ।"],
    readability: ["", "Small print", "छोटे अक्षर", "Move closer to the small print. Hold steady and tilt away from glare.", "छोटे अक्षरों के पास आएँ। कैमरा स्थिर रखें और चमक से बचें।"],
    package: ["", "Additional view", "अतिरिक्त दृश्य", "Photograph another panel of the same package.", "इसी पैकेज के दूसरे भाग की फ़ोटो लें।"],
  };
  const limit = 12;

  function guide(key, lang) {
    const [side, en, hi, hint, hindi] = guides[key] || guides.package;
    return { side, title: lang === "hi" ? hi : en, hint: lang === "hi" ? hindi : hint };
  }

  function targets(run, lang) {
    const c = run.compliance;
    const comparisons = run.recaptures?.at(-1)?.comparisons || run.catalogue?.comparisons || {};
    const tr = (en, hi) => lang === "hi" ? hi : en;
    const options = [];
    for (const key of Object.keys(guides)) {
      const check = c.checks.find(row => row.id === key);
      if (!check) continue;
      const prices = key === "mrp" && c.conflicts?.find(item => item.type === "MRP_CONFLICT");
      const brandMismatch = key === "product_name" && comparisons.brand?.status === "different";
      const comparison = brandMismatch ? comparisons.brand : comparisons[key];
      let reason, priority;
      if (prices) {
        priority = 0;
        reason = prices.values.map(v => "₹" + v).join(" / ") + tr(" · Supervisor review required", " · पर्यवेक्षक की समीक्षा आवश्यक");
      } else if (check.field?.alternatives && !check.field.officer_verified) {
        priority = 1;
        reason = check.field.alternatives.join(" / ");
      } else if (check.status === "REVIEW" && (check.field?.ocr_disputed || check.field?.ocr_status === "disagree")) {
        priority = 1;
        reason = tr("OCR readings differ. Check the original photo.", "OCR रीडिंग अलग हैं। मूल फ़ोटो जाँचें।");
      } else if (check.status === "REVIEW" && check.field?.ocr_status === "small_print_only") {
        priority = 2;
        reason = tr("Check the small print against the original photo.", "मूल फ़ोटो पर छोटे अक्षर जाँचें।");
      } else if (check.status === "REVIEW" && check.field?.ocr_status === "corrected_only") {
        priority = 2;
        reason = tr("Check the corrected reading on the original photo", "सुधारी हुई रीडिंग मूल फ़ोटो पर जाँचें");
      } else if (check.status === "REVIEW" && check.field?.ocr_status === "region_only") {
        priority = 2;
        reason = tr("Only region OCR found this value", "यह मान केवल चुने हुए हिस्से में मिला");
      } else if (check.status === "REVIEW" && check.field?.ocr_status === "preview_only") {
        priority = 2;
        reason = tr("Only preview OCR found this value", "यह मान केवल पूर्वावलोकन में मिला");
      } else if (comparison?.status === "different" && !check.field?.officer_verified) {
        priority = 2;
        reason = brandMismatch ? tr("Brand differs from the catalogue", "ब्रांड और कैटलॉग में अंतर है")
          : tr("OCR differs from the catalogue", "OCR और कैटलॉग में अंतर है");
      } else if (check.status !== "PASS") {
        priority = key === "readability" ? 5 : comparison?.catalogue ? 2 : check.status === "NOT_ASSESSABLE" ? 3 : 4;
        reason = check.status === "NOT_ASSESSABLE" ? tr("Missing or unreadable", "गायब या अपठनीय") : tr("Needs review", "समीक्षा आवश्यक");
      } else continue;
      if (comparison?.catalogue) reason += tr(" · Catalogue ", " · कैटलॉग ") + comparison.catalogue;
      options.push({ key, priority, reason, ...guide(key, lang) });
    }
    return options.sort((a, b) => a.priority - b.priority);
  }

  // Keep one inspection across small cloud uploads. A later request must
  // use the revision the server actually acknowledged, never a guessed one.
  function batches(photos, cloud) {
    if (!cloud) return [photos];
    const groups = [];
    let bytes = 0;
    for (const shot of photos) {
      if (!groups.length || groups.at(-1).length === 2 || bytes + shot.file.size > 12 * 1024 * 1024 - 8192) {
        groups.push([]);
        bytes = 0;
      }
      groups.at(-1).push(shot);
      bytes += shot.file.size;
    }
    return groups;
  }

  async function analyze(photos, cloud, initial, send, progress) {
    const groups = batches(photos, cloud);
    let target = initial, result = null;
    const remaining = new Set(photos);
    for (const [index, group] of groups.entries()) {
      progress(index, groups.length, photos.length - remaining.size);
      try {
        const data = await send(group, target);
        const previous = target?.count || 0;
        if (!data?.run_id || !data.compliance || !Array.isArray(data.images) ||
            !Number.isInteger(data.revision) || data.images.length <= previous ||
            data.images.length > previous + group.length ||
            (target && (data.run_id !== target.runId || data.revision !== target.revision + 1))) {
          throw new Error("Check History before trying again.");
        }
        // The server numbers accepted photos by their one-based input index.
        // A rejected photo must never cause another photo to be sent twice.
        const accepted = new Set();
        for (const image of data.images.slice(previous)) {
          const position = Number(image.image_id?.split("_").at(-1)) - 1;
          if (!group[position] || accepted.has(position)) throw new Error("Check History before trying again.");
          accepted.add(position);
        }
        for (const position of accepted) remaining.delete(group[position]);
        result = data;
        target = { runId: data.run_id, count: data.images.length, revision: data.revision, key: "package" };
      } catch (error) {
        // A network failure can occur after a commit. Never replay a POST.
        if (!result) throw error;
        return { result, remaining: [...remaining], error };
      }
    }
    return { result, remaining: [...remaining] };
  }

  return { limit, guide, targets, batches, analyze };
})();
if (typeof module !== "undefined") module.exports = Recapture;
