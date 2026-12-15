# Phase 5.6 declaration detection

The [model](../../models/README.md) localized some product titles. Adding its suggestions to OCR did not improve exact matches on this test. Keep it experimental. Small declarations still need clear, close photographs.

## Photographs and labels

The [manifest](detector.json) includes 27 development photos and 107 newly annotated photos from 65 additional products. The original [50-product evaluation](holdout.md) is excluded. Images came from Open Food Facts listings tagged for India, accessed 15 December 2026. This sample mostly covers food and drink. The country tag alone cannot verify where an item was sold.

| Split | Real photos | Products | Brand groups | Boxes | Photos without boxes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Training | 102 | 73 | 20 | 121 | 23 |
| Validation | 14 | 8 | 7 | 20 | 0 |
| Test | 18 | 10 | 9 | 19 | 2 |

The split groups multiple views by barcode and manually assigned brand family. The builder checks barcodes, groups and image hashes across splits, keeps the pilot in training and rejects duplicates. Related brands may share a corporate owner. Visually similar packaging and undiscovered aliases remain possible.

The assistant visually annotated the photographs. **Independent review is pending.** The original pilot rectangles were retained. Coordinates are left, top, right and bottom as fractions of width and height after EXIF orientation. One box per class covers the main visible instance. Product titles can include a logo when integral to the name. MRP includes printed price badges, quantity includes a unit, date targets manufacturing or packing, and manufacturer targets the company block. Tiny, ambiguous or incomplete print can be missed. Backgrounds include ingredients and nutrition panels. A missing box cannot establish that a declaration is absent from the product.

Test photographs also include `expected` transcriptions for 18 legible targets and four explicit absence checks. The second manufacturer block has a box but no scored transcription. Omitted keys are unscored. Check the labels against the original photographs before drawing conclusions.

Each row credits the uploader in `credit`. The product page is `https://world.openfoodfacts.org/product/{product}`. The [builder](../../scripts/detector_dataset.py) reconstructs the image URL from the barcode and photo ID and verifies the original bytes. See the [Open Food Facts attribution and reuse guidance](https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/tutorials/license-be-on-the-legal-side/), [ODbL](https://opendatacommons.org/licenses/odbl/1-0/), [DbCL](https://opendatacommons.org/licenses/dbcl/1-0/) and [source terms](https://world.openfoodfacts.org/terms-of-use). Original photos and local derivatives stay outside Git.

## Training and selection

Two runs started from the same YOLO11n checkpoint. Both froze the first ten layers, used AdamW, batch size 8, seed 56, disabled horizontal and vertical flips and trained on an Apple M4 with MPS. The builder adds generated labels with exact rendered boxes and distracting text to training only. Generated labels are much cleaner than curved and reflective packages.

| Input | Generated training photos | Initial learning rate | Epochs | Best epoch | Validation mAP50–95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 416 × 416 | 96 | 0.002 | 20 | 16 | 8.15% |
| 576 × 576 | 32 | 0.0008 | 32 | 11 | 5.97% |

The higher validation mAP50–95 selected the first checkpoint. Several settings varied together, so the difference cannot be attributed to resolution alone. Real training photos provided only four date and five manufacturer boxes. The test labels were finalized before scoring. No test metrics were used for model selection.

## Held-out results

Ultralytics evaluated the exported ONNX model on 18 real test photos. **mAP50 was 17.56% and mAP50–95 was 8.82%** across five classes. The runtime retains the highest valid score per class at or above 0.25. The last two columns below use those runtime proposals on the original images and count a match at intersection over union of at least 0.5. Average precision uses a sweep of thresholds.

| Field | Annotated | AP50 | Runtime proposals | Matched |
| --- | ---: | ---: | ---: | ---: |
| Product name | 12 | 83.07% | 11 | 9 |
| MRP | 2 | 2.20% | 0 | 0 |
| Net quantity | 2 | 0.26% | 0 | 0 |
| Packing or manufacturing date | 1 | 0.00% | 0 | 0 |
| Manufacturer | 2 | 2.28% | 3 | 0 |

The runtime matched 9 of 14 suggestions and 9 of 19 targets. Median detector time was 20.22 ms on this machine, excluding image decoding and OCR. The small sample cannot establish performance on other products.

The [paired replay](../../scripts/evaluate_detector.py) reused each full RapidOCR reading and compared full alone, contextual crops, YOLO crops and both crop methods. All four configurations produced **4 exact, 11 incorrect and 3 missed readings**, plus four correct absences. YOLO alone triggered two crop reads. With contextual regions enabled, one YOLO crop was read. None supplied a selected value. Most titles already had a reading, including incorrect readings, so missing-field detection could not repair them. The replay measures extraction before officer review and excludes adaptive previews, corrected copies, quality gates and multi-photo decisions. See [raw aggregate results](detector-results.json).

The next collection should prioritize independently reviewed close-ups of printed MRP, net weight, manufacturer and date stamps, including folds, glare and rotated text. Reserve new brands for the next evaluation. Compare incorrect accepted values, retake rate and latency in whole inspections before considering a default change.

## Reproduce

Use a dedicated Python 3.11 environment at the repository root. The application uses OpenCV and needs no training dependencies. The first command block uses the fonts from the original macOS run. Other fonts or the built-in Pillow fallback change the generated data. GPU training can vary across runs.

```bash
python3.11 -m venv .venv-detector
source .venv-detector/bin/activate
python -m pip install -r requirements-detector.txt
D=data/phase5/detector
mkdir -p "$D"
curl -fL https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt -o "$D/yolo11n.pt"
F=/System/Library/Fonts/Supplemental
python scripts/detector_dataset.py --fetch --font "$F/Arial.ttf" --font "$F/Arial Bold.ttf" --font "$F/Arial Narrow Bold.ttf" --font "$F/Verdana Bold.ttf" --font "$F/Trebuchet MS Bold.ttf" --font "$F/Georgia Bold.ttf"
python scripts/train_detector.py "$D/yolo11n.pt" --device mps
yolo detect val model=models/declarations.onnx data="$D/corpus/data.yaml" split=test imgsz=416 batch=1 device=cpu workers=0 plots=False rect=False project="$PWD/$D/runs"
deactivate
```

The builder requires a fresh output folder. Downloads are reusable and checksum-verified. On other platforms omit the font options and use `--device cpu` or a supported GPU. For the second experiment use the same builder with `--synthetic 32 --out "$D/corpusB"`, then train with `--data "$D/corpusB/data.yaml" --name higher --size 576 --lr .0008 --epochs 32`. The trainer writes checkpoints and a metadata-stripped ONNX export under the run's weights directory. It never replaces the packaged model.

With the local [OCR service](../../README.md) running on port 8001, use the application environment for the paired replay. The recorded run used RapidOCR ONNX Runtime 1.4.4, ONNX Runtime 1.32.0 and OpenCV 4.11.

```bash
source .venv/bin/activate
FINETUNEOCR_URL=http://127.0.0.1:8001 python -m scripts.evaluate_detector
```
