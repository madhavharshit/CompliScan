# Phase 5.8 · Small print and ink stamps

On 21 photographs of 20 additional products, the stamp parser recovered one net quantity. Tiled OCR recovered one more price. The two changes raised exact matches from **10/24 to 12/24**. Every mode missed three dates and returned one wrong date. Keep this option off by default and verify each suggestion on the original photograph.

## Paired results

| Visible declaration | Targets | Default scan | With stamp parser | With parser and tiles |
| --- | ---: | ---: | ---: | ---: |
| MRP | 7 | 4 | 4 | 5 |
| Net quantity | 13 | 6 | 7 | 7 |
| Manufacturing or packing date | 4 | 0 | 0 | 0 |
| **All visible values** | **24** | **10** | **11** | **12** |
| Visually identified stamps, included above | 9 | 1 | 2 | 2 |

The default scan missed 13 values. The combined pass missed 11. All three modes left 35 of 35 explicit absence checks blank. No earlier exact match changed. The two gains came from the same brand family. These small counts do not establish a general accuracy rate.

The final local replay made 101 tile calls across 21 photos. Median baseline processing took 6.617 seconds per photo. The median additional cost was 2.176 seconds per photo, including tile preparation, OCR and selection. These are separate medians. They exclude source decoding, user uploads and database operations. The replay reproduced every scored prediction from the initial run.

- On `8906010500863-2` the full OCR already contained the offset **22 g** stamp. The new parser linked it to the net weight heading.
- On `8906010500368-2` a strip recovered **₹5**. A separate FastAPI scan with local RapidOCR confirmed the mapped box and review status.
- On `8906010500276-4` the earlier region read grouped two dates under PKD and selected 25/11/24. The packing date is 26/08/24. After inspecting this failure we added a review warning for multiple numeric dates in one reading. Both dates remain visible and the incorrect selection still counts as wrong. The warning needs independent evaluation.

## Scope and provenance

The [manifest](tiles.json) comes from locally cached Open Food Facts photographs associated with India-tagged listings, accessed 15 December 2026. Each row identifies the product, photograph, uploader and SHA-256. See the [source attribution and reuse guidance](detector.md#photographs-and-labels). Original photographs, review copies and raw OCR remain local.

The assistant selected and transcribed the views. Independent annotation review is pending. The set includes small pricing panels, curved labels, sideways print, stamps, nutrition panels and references to dates printed elsewhere. The evaluator rejects any barcode or image digest present in the pilot, 50-product holdout or either detector manifest. One new barcode has two views. Brand families overlap earlier work. Unseen means unseen by these project datasets. The upstream OCR model's pretraining data is unknown.

Product selection and labels preceded scoring. Development used earlier training images. One label was corrected after the first comparison. A rotated enlargement of `4987176191359-2` showed ₹67 previously marked absent. All three modes had already read ₹67. Before correction they matched 9, 10 and 11 of 23 values respectively, with 35 of 36 absence checks correct. We rescored all modes with the corrected label. The extraction choices stayed fixed.

Each target is one field on one photo. Omitted keys are unscored. A null marks no readable value in this view. The stamp subset is a visual judgment about the print style. The existing [scorer](../../scripts/product_benchmark.py) compares prices numerically to two decimals and ignores text case and whitespace for quantities and dates. A printed declaration in another view cannot fill a target here. The [recorded results](tile-results.json) include each prediction and the digest of the scored manifest.

## Processing and limits

The baseline uses full, preview, contextual region and corrected-copy OCR on an untagged view. It excludes optional detectors and semantic hints. The second mode also checks the full OCR boxes for labelled stamps. The third mode uses the same baseline plus stamp parsing on the full photo and each overlapping tile. No step uses expected values or annotated coordinates to choose regions. These are extraction measurements before capture quality gates, multi-photo screening and officer edits.

- The server uses original decoded pixels. It reads four overlapping corners and the centre, or three strips for images at least twice as long as they are wide. Images below 640 pixels on the long side or 128 on the short side skip tile calls. Complete readings also skip tile calls.
- Each crop receives local contrast enhancement and mild sharpening. The existing preview service limits each request to 1280 pixels on the longest side and 1 MiB. A service outage stops later tiles on that photo. No fragments are combined across passes.
- Candidates need a label, plausible geometry, a valid value and OCR confidence of at least 0.75 on every contributing box. Internal tile edges can cut digits, so boxes close to those edges are excluded. Equivalent readings retain one observation without a confidence boost. Different values remain unselected for review.
- The local snapshot keeps raw `tile_boxes` keyed by tile ID. The image record keeps `tiles` geometry and the `small_print` audit. The selected declaration maps to the original image and has `small_print_only` status. An existing reading with multiple dates retains its source and receives a dispute flag.

## Reproduce

Use the application environment with the local OCR service described in the [project setup](../../README.md#run-the-local-demo). The run used RapidOCR 1.4.4, ONNX Runtime 1.32.0, OpenCV 4.11.0 in the OCR service and OpenCV 4.14.0 in the client. Run from the repository root. Omit `--fetch` when all source images are cached. A digest mismatch or failed OCR pass stops the evaluation.

```bash
FINETUNEOCR_URL=http://127.0.0.1:8001 python -m scripts.evaluate_tiles --fetch
```
