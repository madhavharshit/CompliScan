# Product identity on package photos

We ran the same OCR readings through [the previous reader](https://github.com/sawaransh/CompliScan/commit/4c4fb203e6c9f714e08115afb9b6f4ee25317cc4) and the revised reader. The unit is a photo. The first three columns of results count exact matches among visible, annotated fields, ignoring case, punctuation and spaces. The last column counts wrong titles that still passed screening. An empty cell means the field was unscored.

| Photo set | Brand | Product name | Flavour | Wrong title passed |
| --- | ---: | ---: | ---: | ---: |
| [Existing 50 fronts](holdout.md) | | 21 → 26 of 50 | | 16 → 9 |
| 22 diagnostic fronts, 16 products | 5 → 8 of 17 | 7 → 12 of 22 | 0 → 2 of 8 | 7 → 2 |
| 16 separate fronts, 16 products | 3 → 3 of 12 | 3 → 6 of 16 | 1 → 1 of 8 | 5 → 3 |

On the separate set, nine titles were wrong and one was missed. Correct titles that passed without review fell from two to one. Both readers left flavour blank on all eight negative examples in that set and all 14 in the diagnostic set. The 27-photo development pilot still matched six of twelve titles with full OCR. Brand and flavour gains on the diagnostic photos did not repeat on the separate products. Compare names with the print before accepting them.

## Scope and limitations

The original 50 and the diagnostic set informed development. Another 51 available fronts were used to explore layouts. The diagnostic labels came from visual inspection before the first comparison. We used the errors to revise spacing and title selection. We then selected 16 visibly labelled fronts from other product codes in the local candidate pool, labelled them before scoring and kept them separate from tuning. Subsequent camera testing exposed back-panel text replacing a front title. We reran all scores after addressing this. These are small convenience samples with provisional annotations by one assistant. They need independent review.

The [manifest](identity-review.json) records the original photo digests and contributor credits. Missing keys are unscored. A null flavour means no separate variant was visible in that view. See the [Open Food Facts attribution and licence notes](README.md). No photos, OCR caches or inspection records are included.

## Replay locally

Use an isolated output directory, Chromium with Playwright, and the project and OCR Python environments. The source folder below contains the original Open Food Facts photos named by barcode and photo number. To populate a fresh source folder, run `scripts/product_benchmark.py fetch` with this manifest and each split. Keep the resulting `images` directory separate from the copies.

```bash
work=$(mktemp -d)
node scripts/prepare_identity_review.cjs data/phase5/detector/images "$work/copies"
data="$work/copies"
# Run these two commands in the OCR environment.
python scripts/run_local_ocr.py "$data"/images/*.jpg --out "$data/ocr"
python scripts/run_local_ocr.py "$data"/images/*.jpg --preview --out "$data/preview-ocr"
# Run in each revision's application environment with the same cached readings.
for split in dev test; do
  python scripts/product_benchmark.py score --engine adaptive --split "$split" \
    --manifest "$data/manifest.json" --data "$data" --out "$work/$(git rev-parse --short HEAD)-$split.json"
done
```

The new sets used Chromium 149 upload sizing, RapidOCR 1.4.4 and ONNX Runtime 1.23.2. The reduced pass used the benchmark's 1280-pixel limit. Hosted previews can use a smaller input. The original 50 used existing paired caches with ONNX Runtime 1.32.0. Avoid comparing rates between different sets as if they were a controlled change in OCR settings.

## Continuous scan check

A browser video stream replayed local photos of one wafer pack (8906009803777, images 6, 12 and 7). The front supplied Dukes, Waffy and Choco. The date-stamp upload preserved that reading and its review status. A second product (8901058003000, images 2, 4 and 5) tested the manual override for very similar back views. This exercises view changes, duplicate handling and evidence links. Physical camera focus, movement and field lighting still need device testing.
