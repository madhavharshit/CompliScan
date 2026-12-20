// Apply the officer browser's upload sizing locally, without altering source files.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { chromium } = require("playwright");
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

async function prepare(source, output) {
  if (!source || !output) throw new Error("Provide source images directory and a new output directory");
  const root = path.resolve(__dirname, "..");
  const rows = JSON.parse(fs.readFileSync(path.join(root, "benchmarks/india/identity-review.json")));
  fs.mkdirSync(output);
  fs.mkdirSync(path.join(output, "images"));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ path: path.join(root, "static/camera.js") });
    for (const row of rows) {
      const original = fs.readFileSync(path.join(source, row.image));
      if (digest(original) !== row.sha256) throw new Error("Source changed for " + row.id);
      const encoded = await page.evaluate(async src => {
        // An unchanged image returns the input File by reference.
        const input = new File([], "product.jpg");
        const result = await CaptureGuide.cloudCopy(input, src);
        if (result === input) return null;
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(",")[1]);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(result);
        });
      }, "data:image/jpeg;base64," + original.toString("base64"));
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
