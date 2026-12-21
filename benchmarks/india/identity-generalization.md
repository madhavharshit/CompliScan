# Reading product identity on unfamiliar packs

## Final check

We froze the reading rules before inspecting the [final photographs](identity-unseen.json) or scoring the reader. The previous version was [1f205a6](https://github.com/sawaransh/CompliScan/commit/1f205a6f426fb241000e2ad3a310840cbac75dbd). Both versions read exactly the same cached OCR boxes. Each of the 52 photographs represents a different product code.

| Visible field | Scored | Exact before | Exact now | Wrong now | Missed now |
| --- | ---: | ---: | ---: | ---: | ---: |
| Brand | 45 | 7 | 8 | 17 | 20 |
| Product name | 49 | 18 | 18 | 27 | 4 |
| Flavour | 19 | 2 | 5 | 3 | 11 |

Both versions left flavour blank correctly on 30 of the 31 photos with no distinct flavour. Both passed 17 titles automatically, of which **9 were wrong**. The remaining 32 titles comprised 28 sent for review and 4 missing. Officers should verify even a passing title against the photo.

The gains are small and the number of exact names was unchanged. Stylised lettering, small variant text and the distinction between a brand and its product range remain difficult. Of the 31 names missed or read incorrectly, 20 appeared as a continuous string in the text of at least one OCR pass when joined in engine order and normalised. This diagnostic can include coincidental substrings. It suggests scope to improve how the reader groups and ranks words.

## Development history

The earlier examples informed the changes. These scores measure performance on familiar photos. An arrow compares the prior release with the final reader. A dash means the field was unscored.

| Set | Exact brands | Exact names | Exact flavours | Wrong names passed |
| --- | ---: | ---: | ---: | ---: |
| [Original 50](holdout.json) | — | 26 → 35 of 50 | — | 9 → 3 |
| [Earlier identity review](identity-review.md), 38 photos | 11 → 17 of 29 | 18 → 24 of 38 | 3 → 8 of 16 | 5 → 1 |
| [First round](identity-round1.json), 50 photos | 5 → 12 of 38 | 13 → 19 of 47 | 2 → 9 of 21 | 10 → 5 |
| [Second round](identity-round2.json), 59 photos | 7 → 18 of 52 | 16 → 25 of 58 | 2 → 5 of 18 | 14 → 9 |

Before revising the reader on the first round, its first run matched 6 brands, 14 names and 3 flavours. Eleven wrong names passed. The second round initially matched 7 brands, 18 names and 3 flavours, with 13 wrong names passed. We used those errors to refine logo grouping, flavour badges and promotional text handling. We moved both sets to the development split. The original 27-photo pilot stayed at 6 of 12 exact names on full OCR alone.

## Selection and scoring

- Photos came from [Open Food Facts contributors](https://world.openfoodfacts.org/). The manifests record source product and photo numbers, credits and original SHA-256 digests. See the [licence and attribution notes](README.md). Original photos, resized copies, OCR responses and inspection records stay outside the repository.
- We used India listings and unused local Open Food Facts photos. The second round took 64 fresh codes from results page 6 and excluded five back or side panels. For the final check we took the first 56 eligible English front entries on page 9 with 13-digit codes and a source image. We excluded two barcode views, a notebook and an unreadable partial pack before scoring. The manifests fix membership even when the listing order changes.
- Tests check for duplicate product codes and original photo digests across the new sets and against earlier India manifests. Brands and product families can recur across codes. These convenience samples cannot establish a general field accuracy rate.
- One assistant visually annotated each set before examining its scores. Labels await independent review. A single logo can be the product name when there is no separate brand. Integral descriptions stay together. A separate flavour badge supplies a variant. Missing keys are unscored. A null flavour is an explicit absence check.
- Exact matches ignore case, punctuation and spacing through the existing benchmark. Neither reader receives answers, filenames, product codes or catalogue names as identity evidence. Both retain the original OCR text and coordinates. No inspection was updated to compute these results.
- The new sets used the officer upload sizing in Chromium 149, RapidOCR 1.4.4 and ONNX Runtime 1.23.2. The simulated preview has a 1280-pixel long edge limit. Hosted previews can be smaller. The original 50 use existing ONNX Runtime 1.32.0 caches. Compare versions within a row.

## Reproduce the final comparison

From the repository root, use a fresh directory and the application Python environment. Playwright needs Chromium. For a development replay set `set_name` to `round1` or `round2` and `split` to `dev`.

```bash
work=$(mktemp -d)
set_name=unseen
split=test
python scripts/product_benchmark.py fetch --manifest "benchmarks/india/identity-$set_name.json" \
  --data "$work/source" --split "$split"
data="$work/copies"
node scripts/prepare_identity_review.cjs "$work/source/images" "$data" "--$set_name"

# Run these two commands in the separate OCR environment.
python scripts/run_local_ocr.py "$data"/images/*.jpg --out "$data/ocr"
python scripts/run_local_ocr.py "$data"/images/*.jpg --preview --out "$data/preview-ocr"

# Return to the application environment. Reuse the same copies and caches.
mkdir "$work/baseline"
git archive 1f205a6 app rules scripts | tar -x -C "$work/baseline"
for reader in "$work/baseline" "$PWD"; do
  python "$reader/scripts/product_benchmark.py" score --engine adaptive --split "$split" \
    --manifest "$data/manifest.json" --data "$data" --out "$work/$(basename "$reader").json"
done
```

## Continuous camera

Browser tests feed three public photos of the same pack through a canvas video stream. The wafer pack exercises automatic capture. The noodle pack uses the manual shutter for similar back and stamp views. Both exercise a dark frame, duplicate suppression, review, cancellation, page hiding and camera shutdown without uploading the photos. Run with and without `--touch` and `--webkit` to switch input and engine.

```bash
node scripts/check_continuous_camera.cjs --webkit --touch data/phase5/detector/images/8906009803777-{6,12,7}.jpg
node scripts/check_continuous_camera.cjs --touch --manual-last data/phase5/detector/images/8901058003000-{2,4,5}.jpg
```

Physical phone verification remains open. On a device, grant camera access, enable continuous capture, hold the front steady, turn to the back, pause and resume, then capture the date stamp. Check that the original views remain in order and the camera indicator turns off on exit. Stop at **Review photos** to avoid creating an inspection.
