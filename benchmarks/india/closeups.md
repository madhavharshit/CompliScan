# Phase 5.7 · Real package close-ups

The [small-print specialist](../../models/README.md) is a research model. Human review of the annotations is pending. It remains disabled by default.

## Dataset and split

The [supplement](closeups.json) adds 100 original photographs from 82 barcodes and 38 brand groups. They include pricing panels, ink stamps, close-ups on curved bottles, wider package views with small type, nutrition tables and ingredient panels. They add 46 new barcodes to the previous 91. There are now 234 distinct real photos of 137 products across the two detector manifests.

The assistant selected and annotated these photos. Each row credits the [Open Food Facts](https://world.openfoodfacts.org/) uploader. The India-tagged listings were accessed on 15 December 2026. A country tag cannot verify the place of sale. See the [original attribution and reuse guidance](detector.md#photographs-and-labels). The [source loader](../../scripts/detector_dataset.py) reconstructs the public photo URL and verifies each SHA-256 before decoding. The photos and review copies stay outside Git.

Coordinates are normalized left, top, right, bottom after EXIF orientation. The main instance of each visible declaration is boxed. Price badges and printed prices count. Use the packing or manufacturing date and exclude expiration dates. Some values are stamped separately from their headings. Reflections, cut-off text and ambiguous numeric rows warrant review. A negative example means that this particular view has no annotated target.

| New photos | Barcodes | Groups | MRP | Quantity | Date | Manufacturer |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 71 training | 58 | 19 | 25 | 32 | 16 | 15 |
| 13 validation | 10 | 9 | 3 | 5 | 3 | 3 |
| 16 test | 14 | 10 | 6 | 8 | 6 | 4 |

The 126 new boxes span 69 photos. The other 31 photos are negatives. The builder checks group, barcode and image digest membership across the existing and supplemental splits. Seven test barcodes have different views in the old detector test set. They remain test-only. Related brands can share corporate ownership. The earlier 50-product OCR holdout stays separate.

## Independent review

The [automated cue audit](closeup-audit.json) ran Tesseract 5.5.3 over each full photo without seeing the proposed boxes. A matching keyword or unit occurred inside 40 boxes, outside 20, and was absent for 66. It also found 31 field and photo pairs with cues but no label. For example, a serving size can contain a unit and a package can refer readers to a different panel. These flags cannot verify the value, adjudicate a disagreement or approve an annotation.

1. Build the offline packet with the application environment after fetching the photographs. Give the reviewer only the generated directory, including its images and credits. It contains no original boxes, predictions or split names.
2. Open `index.html` locally. Use the mouse, touch or percentage inputs to mark the main instance of each field. Apply each box and save each photograph. Choose **No fields** for a negative or **Uncertain** to defer a case. Download before closing. Unfinished photos remain pending.
3. A different reviewer must supply their own stable ID and attest to independent work. This is self-attestation. Confirm the person's identity separately before accepting a returned file. The comparison rejects stale manifests, duplicate keys, the original annotator ID, unknown photos and invalid geometry.
4. Compare the returned annotations against the first pass. Agreement requires identical field sets and at least 0.50 intersection over union for every box. A mismatch, uncertainty or skipped image requires follow-up. The output is a separate report. No original label, model or inspection is overwritten.
5. A build with `--review` uses only agreed supplemental rows and keeps their original coordinates. It fails if any split has no agreed positive example. The 59 older training photographs retain their original review status. Adjudicate disputes in a new version and recompute metrics on any revised corpus.

```bash
D=data/phase5/detector
python -m scripts.annotation_review "$D/review57"
python -m scripts.annotation_review "$D/comparison.json" --review "$D/second-review.json"
python -m scripts.small_print --review "$D/second-review.json" --out "$D/agreed57"
```

## Training

The provisional run used all 71 new training photographs plus 59 earlier training positives and negatives. The resulting 130 real training photos carry 142 small-print boxes. Training adds 97 jittered crops of original pixels. Crops that cut through a neighbouring annotated declaration are discarded. Validation and test use full real photographs only. No generated package renderings, prior validation photos or prior test photos entered this fit.

Starting from the pinned YOLO11n checkpoint, the run used 512-pixel input, AdamW, learning rate 0.0015, batch 8, ten frozen layers, training seed 56 and crop seed 57. The best of 32 epochs was epoch 20 by validation mAP50–95 (11.69%). GPU training can vary. The application uses OpenCV for inference. The optional second detector fills gaps after the original detector. Its scores never compete with existing proposals, override OCR confidence or create independent evidence. Both passes share the same four-region OCR budget.

## Results on new photos

[Recorded results](closeup-results.json) compare the original five-class detector and the new specialist on the same photographs, scoring only the four small-print classes. The runtime keeps the highest valid box per class with score ≥ 0.25. A match requires the correct class and at least 0.50 intersection over union. Validation produced 0 matches out of 14 targets with the original model and 2 with the specialist. No test labels were used for checkpoint selection.

| Test field | Targets | Original proposals / matches | Specialist proposals / matches | Specialist AP50 |
| --- | ---: | ---: | ---: | ---: |
| Net quantity | 8 | 0 / 0 | 6 / 3 | 52.86% |
| MRP | 6 | 1 / 0 | 4 / 0 | 0.84% |
| Manufacturing or packing date | 6 | 0 / 0 | 1 / 0 | 0.53% |
| Manufacturer | 4 | 4 / 0 | 2 / 0 | 0.53% |

The specialist matched 3 of 24 targets from 13 proposals. All matches were quantities. The packaged specialist scored 13.69% mAP50 and 5.56% mAP50–95 using Ultralytics validation on the exported test split. These metrics sweep confidence thresholds. The older five-class report used a different test set and includes titles. Its mAP cannot be compared directly with this result. Median OpenCV detector times on the local Apple M4 were 26.39 ms for the original and 32.86 ms for the specialist, excluding decoding and OCR.

The [paired replay](../../scripts/evaluate_small_print.py) reused the same full OCR per photograph. It compared full OCR alone, the original YOLO regions for missing fields, and the original plus specialist. All three matched **8 of 24** [transcribed values](closeup-values.json), missed 14 and returned two wrong values. All eight explicit absence checks were correct. The original model triggered three small-print crop reads. Adding the specialist raised that to ten. No crop was selected. The result shows a small localization gain and no demonstrated extraction gain. Keep the specialist off for ordinary inspections.

Detection used the originals. Photo `8908008674808-5` exceeded the OCR service's 6,000-pixel limit. All OCR modes used the same bounded copy for that photo with proposals recomputed at its size. The replay measures extraction only and excludes capture quality gates, other OCR passes, human corrections and multi-photo decisions. It ran with RapidOCR 1.4.4, ONNX Runtime 1.32.0 and OpenCV 4.11 on the app side. The sample is too small for deployment conclusions.

Prioritize independent review of these boxes and more examples with both a printed heading and a separate ink-stamped value. Reserve fresh brands for a future comparison.

## Reproduce

Use a fresh output folder. The first block uses the application environment with Pillow, NumPy, OpenCV and a local Tesseract executable for the optional audit. Existing source photos are reused after checksum verification.

```bash
D=data/phase5/detector
python -m scripts.small_print --fetch --out "$D/print57"
python -m scripts.audit_closeups > "$D/cues57.json"
```

For training and Ultralytics evaluation use the [isolated training environment](detector.md#reproduce) and its pinned upstream checkpoint. The run used Apple MPS. Use `--device cpu` on systems without it.

```bash
D=data/phase5/detector
python scripts/train_detector.py "$D/yolo11n.pt" --data "$D/print57/data.yaml" --name smallprint57 --device mps --size 512 --epochs 32 --lr .0015
yolo detect val model=models/small-print.onnx data="$D/print57/data.yaml" split=test imgsz=512 batch=1 device=cpu workers=0 plots=False rect=False project="$PWD/$D/runs"
```

The trainer saves `declarations.onnx` in the run's weights directory. The selected metadata-stripped export is packaged as `models/small-print.onnx`. The validation command scores the packaged file. To evaluate a fresh export, substitute its path in the command. The script never replaces either shipped model.

For the application comparison, start the local RapidOCR service and run these commands from the root with the application environment.

```bash
python -m scripts.evaluate_small_print --split val
FINETUNEOCR_URL=http://127.0.0.1:8001 python -m scripts.evaluate_small_print --split test --ocr
```

To exercise the model in the app, set `COMPLISCAN_SMALL_PRINT=1` before starting the scan server and enable the experimental YOLO option for the inspection. Leave the variable unset for the original behaviour. A failed model load is reported and other OCR paths remain available.
