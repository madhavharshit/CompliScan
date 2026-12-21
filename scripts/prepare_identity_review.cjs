// Apply the officer browser's upload sizing locally, without altering source files.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { chromium } = require("playwright");
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

async function prepare(source, output, option) {
  if (!source || !output) throw new Error("Provide source images directory and a new output directory");
  if (option && !["--round1", "--round2", "--unseen"].includes(option)) {
    throw new Error("Use --round1, --round2 or --unseen");
  }
  const root = path.resolve(__dirname, "..");
  const manifest = option ? "identity-" + option.slice(2) + ".json" : "identity-review.json";
  const rows = JSON.parse(fs.readFileSync(path.join(root, "benchmarks/india", manifest)));
  fs.mkdirSync(output);
  fs.mkdirSync(path.join(output, "images"));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<input type="file">');
    await page.addScriptTag({ path: path.join(root, "static/camera.js") });
    for (const row of rows) {
      const file = path.join(source, row.image);
      const original = fs.readFileSync(file);
      if (digest(original) !== row.sha256) throw new Error("Source changed for " + row.id);
      // Match the officer file picker. Large data URLs can fail to decode.
      await page.setInputFiles("input", file);
      const encoded = await page.evaluate(async () => {
        const input = document.querySelector("input").files[0];
        const url = URL.createObjectURL(input);
        let result;
        try {
          // Some large JPEGs decode only after a retry. Reject a skipped
          // resize here so the two readers always see the same upload.
          const probe = new Image();
          probe.src = url;
          await probe.decode();
          const [width, height] = CaptureGuide.cloudSize(probe.naturalWidth, probe.naturalHeight);
          result = await CaptureGuide.cloudCopy(input, url);
          if (result === input && (width !== probe.naturalWidth || height !== probe.naturalHeight)) {
            throw new Error("Browser could not resize " + input.name);
          }
        } finally {
          URL.revokeObjectURL(url);
        }
        if (result === input) return null;
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(",")[1]);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(result);
        });
      });
      const copy = encoded ? Buffer.from(encoded, "base64") : original;
      fs.writeFileSync(path.join(output, "images", row.image), copy, { flag: "wx" });
      row.original = row.sha256;
      row.sha256 = digest(copy);
    }
    fs.writeFileSync(path.join(output, "manifest.json"), JSON.stringify(rows, null, 2) + "\n");
    console.log("Prepared %d photos with Chromium %s", rows.length, browser.version());
  } finally {
    await browser.close();
  }
}

prepare(...process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
