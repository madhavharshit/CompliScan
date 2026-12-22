# CompliScan · India development pilot

The [visual identity comparison](visual-identity/README.md) tests the trained reader on multiple views of each pack. It separates the initial 46 products, the next 19, a blind check on 18 more and the release replays.

The [earlier front-label comparison](identity-fronts/README.md) covers 42 product codes. It separates the 28 products used for refinement from the 14 checked after that revision.

The [identity evaluation](identity-generalization.md) measures brands, product names and flavours on a frozen set of 52 additional product codes. It reports development results separately.

The [Phase 5.9 benchmark](ink.md) measures stamp localization and separate manufacturing and expiry readings on 15 additional products. Enhanced crops recovered two more dates on one sideways label.

The [Phase 5.8 benchmark](tiles.md) compares default OCR, stamp parsing and overlapping tiles on 20 additional products.

The [Phase 5.7 small-print study](closeups.md) includes a second-annotation workflow, 100 additional real photographs and paired results for two models. The original pilot below is unchanged.

This pilot asks whether CompliScan extracts **what is printed in a single photograph**. It has 27 photos of 26 barcodes, selected for legible examples and difficult layouts among foods listed in India. One barcode has two views. The 32 visible declarations and 12 explicit absence checks were annotated visually by the assistant and await independent review. Most examples use English. A separate [front-label evaluation](holdout.md) covers 50 additional barcodes.

## What changed

The same RapidOCR responses were replayed through the extractor from [6381e05](https://github.com/sawaransh/CompliScan/commit/6381e05504dd0f295a5ed6225486d555356895ac) and the revised extractor. The latter considers nearby text boxes, printed bonus totals, compact labels, named months and prominent headings. This set informed the changes, so these figures measure development progress only.

| Visible field | Before | Revised |
| --- | ---: | ---: |
| MRP | 3/6 | 5/6 |
| Net quantity | 3/10 | 6/10 |
| Product name | 0/12 | 5/12 |
| Origin | 0/3 | 2/3 |
| Packing date | 0/1 | 1/1 |
| **All visible fields** | **6/32** | **19/32** |

Six fields went unread and seven product names were wrong after revision. Both runs correctly left price and quantity blank on six nutrition or ingredient photos (12/12 negative checks). A missing declaration in one view cannot establish absence from the package.

The single-pass Tesseract 5.5.3 comparison with page segmentation mode 6 matched 0/32 visible targets in both runs. It uses word boxes and different preprocessing. This compares the two configured pipelines only. The [aggregate results](results.json) record engine versions, counts and the manifest digest.

### Earlier crop probe

The subsequent [Phase 5.6 detector experiment](detector.md) expands this pilot to 91 products and evaluates a trained five-class model. The original pilot measurements below remain unchanged.

On the same 17 annotated targets, the full photographs yielded 12 matches. Supplying manually drawn crops with a 16-pixel white border to RapidOCR yielded 8 matches, 7 misses and 2 wrong readings. On photo 11-4, a 22 g declaration became 220 g in the crop. A crop can lose useful context. This experiment measured extraction with known boxes. It did not train or evaluate a detector.

Keep the original photo and request a close-up for weak or conflicting evidence. For the next evaluation, collect front, declaration panel and date-stamp views of 50 new products. Hold out entire brands before tuning. Have a second reviewer confirm values and boxes. Measure incorrect accepted values, retake rate, matches by field and median time per inspection. Compare full-photo OCR with a second pass on larger contextual crops.

## Reproduce the pilot

From the repository root use Python 3.10 and a fresh virtual environment. The inference step runs the project's ONNX service in-process. The workflow needs no database, account or API key. Only fetching images and installing dependencies require network access.

```bash
python3.10 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-test.txt -r finetuneocr/project/backend/requirements-onnx.txt
python scripts/product_benchmark.py fetch
python scripts/product_benchmark.py validate
python scripts/product_benchmark.py infer
python scripts/product_benchmark.py score --out data/phase3/after.json
python scripts/product_benchmark.py review
```

Open `data/phase3/review.html` locally with its sibling images folder. Select **Next mismatch**, compare the printed value, choose the field and visibility, and drag a box if applicable. **Apply label** updates the draft in the tab. **Download labels** saves a reviewed JSON file. Move it to `data/phase3/reviewed.json` and rerun scoring with `--manifest data/phase3/reviewed.json`. The page shows the original results until regenerated. Each download contains only the selected split. Recombine splits before validating a larger manifest.

Optional commands follow. The Tesseract command requires a local Tesseract binary with English data. The crop probe runs new OCR. The export requires a fresh destination.

```bash
python scripts/product_benchmark.py score --engine tesseract
python scripts/product_benchmark.py crops --out data/phase3/crop-results.json
python scripts/product_benchmark.py export --out data/phase3/yolo
```

The local workspace under `data/phase3` is ignored by Git. Images are SHA-256 checked. If a source changes, inspect and relabel it before changing its digest. Repeat inference after a service or model change. Reuse the cached boxes when comparing extractor changes.

## Label contract

- [pilot.json](pilot.json) identifies each image by product barcode, photo number, group, view, split, digest and uploader. A barcode or group cannot span splits. Supply `--split dev|train|val|test` to select one split.
- In `expected`, a value is visible, `null` means verified absent from this photo and a missing key is ignored. Exclude unreadable text. Use numeric rupees, quantity with unit, and normalized dates. Name matching ignores case, punctuation and spaces. Other text ignores case and spaces. Prices are compared to two decimals.
- Coordinates in `regions` are normalized left, top, right, bottom after EXIF orientation. Each field supports one box per view. Exclude ambiguous or multiple instances from detector training until they are fully annotated.
- YOLO export uses class 0 for MRP and 1 for net quantity. A photo needs both fields assessed and a box for each visible target. Of the 27 photos, six have both boxes and six are verified negatives. The remaining 15 are skipped. All exports here belong to development. Training requires new data.

## Sources and credits

Product data and images come from [Open Food Facts](https://world.openfoodfacts.org/) contributors, accessed 15 December 2026. The pilot adds annotations, normalized rectangles and grouping. The database is available under [ODbL](https://opendatacommons.org/licenses/odbl/1-0/) and individual contents under [DbCL](https://opendatacommons.org/licenses/dbcl/1-0/). Images remain under Creative Commons Attribution-ShareAlike. See the [source licence and reuse guidance](https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/tutorials/license-be-on-the-legal-side/). The original photos are fetched locally. Crops and re-encoded exports are local derivatives.

| Photo | Product | Contributor |
| --- | --- | --- |
| [01-7](https://images.openfoodfacts.org/images/products/890/171/913/4852/7.jpg) | [8901719134852](https://world.openfoodfacts.org/product/8901719134852) | chunkieramos |
| [02-5](https://images.openfoodfacts.org/images/products/890/106/313/9329/5.jpg) | [8901063139329](https://world.openfoodfacts.org/product/8901063139329) | foodless |
| [03-15](https://images.openfoodfacts.org/images/products/890/208/000/0227/15.jpg) | [8902080000227](https://world.openfoodfacts.org/product/8902080000227) | foodiq |
| [04-2](https://images.openfoodfacts.org/images/products/890/601/050/0764/2.jpg) | [8906010500764](https://world.openfoodfacts.org/product/8906010500764) | bipin |
| [05-4](https://images.openfoodfacts.org/images/products/890/106/309/3522/4.jpg) | [8901063093522](https://world.openfoodfacts.org/product/8901063093522) | thed0ct0r |
| [06-3](https://images.openfoodfacts.org/images/products/890/105/801/7687/3.jpg) | [8901058017687](https://world.openfoodfacts.org/product/8901058017687) | macrofactor |
| [07-1](https://images.openfoodfacts.org/images/products/890/106/316/2914/1.jpg) | [8901063162914](https://world.openfoodfacts.org/product/8901063162914) | smoothie-app |
| [08-2](https://images.openfoodfacts.org/images/products/890/601/050/0559/2.jpg) | [8906010500559](https://world.openfoodfacts.org/product/8906010500559) | openfoodfacts-contributors |
| [09-14](https://images.openfoodfacts.org/images/products/890/176/404/2911/14.jpg) | [8901764042911](https://world.openfoodfacts.org/product/8901764042911) | chunkieramos |
| [10-3](https://images.openfoodfacts.org/images/products/890/601/050/0245/3.jpg) | [8906010500245](https://world.openfoodfacts.org/product/8906010500245) | kiliweb |
| [11-4](https://images.openfoodfacts.org/images/products/890/601/050/2232/4.jpg) | [8906010502232](https://world.openfoodfacts.org/product/8906010502232) | mithilonline |
| [12-1](https://images.openfoodfacts.org/images/products/890/601/050/0900/1.jpg) | [8906010500900](https://world.openfoodfacts.org/product/8906010500900) | smoothie-app |
| [12-6](https://images.openfoodfacts.org/images/products/890/601/050/0900/6.jpg) | [8906010500900](https://world.openfoodfacts.org/product/8906010500900) | renuka |
| [14-8](https://images.openfoodfacts.org/images/products/890/176/403/2912/8.jpg) | [8901764032912](https://world.openfoodfacts.org/product/8901764032912) | hema |
| [15-4](https://images.openfoodfacts.org/images/products/762/220/222/5512/4.jpg) | [7622202225512](https://world.openfoodfacts.org/product/7622202225512) | macrofactor |
| [16-10](https://images.openfoodfacts.org/images/products/890/404/390/1015/10.jpg) | [8904043901015](https://world.openfoodfacts.org/product/8904043901015) | abishek |
| [17-5](https://images.openfoodfacts.org/images/products/890/105/800/0290/5.jpg) | [8901058000290](https://world.openfoodfacts.org/product/8901058000290) | foodless |
| [20-5](https://images.openfoodfacts.org/images/products/890/601/729/0040/5.jpg) | [8906017290040](https://world.openfoodfacts.org/product/8906017290040) | karx9 |
| [21-2](https://images.openfoodfacts.org/images/products/394/876/404/2911/2.jpg) | [3948764042911](https://world.openfoodfacts.org/product/3948764042911) | krishanti |
| [22-4](https://images.openfoodfacts.org/images/products/890/171/912/9988/4.jpg) | [8901719129988](https://world.openfoodfacts.org/product/8901719129988) | unknown-tester |
| [23-1](https://images.openfoodfacts.org/images/products/762/220/233/4009/1.jpg) | [7622202334009](https://world.openfoodfacts.org/product/7622202334009) | halal-food |
| [24-1](https://images.openfoodfacts.org/images/products/890/601/050/0627/1.jpg) | [8906010500627](https://world.openfoodfacts.org/product/8906010500627) | smoothie-app |
| [25-3](https://images.openfoodfacts.org/images/products/890/103/092/1667/3.jpg) | [8901030921667](https://world.openfoodfacts.org/product/8901030921667) | dranujbarot |
| [26-7](https://images.openfoodfacts.org/images/products/890/176/409/2206/7.jpg) | [8901764092206](https://world.openfoodfacts.org/product/8901764092206) | krishanti |
| [27-1](https://images.openfoodfacts.org/images/products/890/103/053/5895/1.jpg) | [8901030535895](https://world.openfoodfacts.org/product/8901030535895) | krishanti |
| [28-5](https://images.openfoodfacts.org/images/products/890/103/089/7542/5.jpg) | [8901030897542](https://world.openfoodfacts.org/product/8901030897542) | foodless |
| [29-8](https://images.openfoodfacts.org/images/products/890/176/408/2405/8.jpg) | [8901764082405](https://world.openfoodfacts.org/product/8901764082405) | abishek |
