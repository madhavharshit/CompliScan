# India front-label evaluation

Both OCR paths matched the printed title on 14 of 50 front photos. A brand alone, a flavour or one line of a stacked name often replaced the title. For instance, both returned “Amul” for a “Pasteurised Butter” pack. The capture screen now asks the officer to compare a suggested name with the original before counting it. Confirmation affects capture guidance only.

## Phase 5.5 corrected copies

The [correction results](corrected-results.json) use the same 50 front photos and unchanged labels. Scoring replayed the cached full and preview passes, ran the region and correction passes on the local service, and evaluated the resulting declarations. The service used RapidOCR 1.4.4 and ONNX Runtime 1.32.0. The correction algorithm uses image geometry, luminance, detected lines and the text direction classifier. It has no access to expected values.

| Title outcome | Phase 5.4 | Phase 5.5 |
| --- | ---: | ---: |
| Exact | 21 | 21 |
| Wrong | 28 | 28 |
| Missed | 1 | 1 |
| Wrong and passed screening | 13 | 12 |
| Correct and sent to review | 6 | 8 |
| All sent to review | 21 | 24 |

The same 21 titles matched. Three additional titles went to review, one wrong and two correct. Six selected titles came from corrected copies. Fine-print outcomes stayed unchanged. The service applied corrections on 45 photos and skipped recognition on five unchanged copies. Operations overlapped across photos, with contrast adjustment on 40, rotation on 27, glare reduction on eight and perspective correction on one. These counts describe decisions by the algorithm. The dataset lacks independent labels for rotation, glare or panel geometry.

Run the local service with both caches available and use the function below with `holdout score --engine corrected --out data/phase5/corrected.json`. Fresh datasets can use `holdout infer --engine corrected` to generate the underlying caches. Unavailable region or correction calls stop scoring. Repeated runs reproduced the same field outcomes and screening counts. Timings include cached and live measurements and cannot establish inspection latency. A separate set of independently labelled tilted, reflective and low-contrast packaging photos is needed to estimate field performance.

## Phase 5.4 region OCR

The [region results](region-results.json) use the same 50 images and labels. Phase 5.3 full and preview responses were replayed from cache. New crops were located automatically using those readings and the package view. The local service ran RapidOCR 1.4.4 with ONNX Runtime 1.32.0. No annotated boxes or expected values were supplied to the crop planner.

| Outcome | Adaptive | Adaptive with regions |
| --- | ---: | ---: |
| Exact title | 21/50 | 21/50 |
| Wrong title passing screening | 16 | 13 |
| Correct title sent for review | 4 | 6 |
| All titles sent for review | 16 | 21 |
| Exact net quantity | 1/5 | 2/5 |
| Exact packing or manufacturing date | 0/1 | 1/1 |
| Exact visible MRP | 1/1 | 1/1 |
| MRP correctly left blank | 3/3 | 3/3 |

The same 21 titles were exact. The extra pass sent three more wrong titles and two more correct titles to review. Region OCR recovered a quantity and a date for officer verification. There was one MRP disagreement and the scored MRP outcomes stayed unchanged. The sample has too few labelled fine-print declarations to estimate real-world accuracy. These are front views only. Independent review and new back-panel and date-stamp photos are still needed.

For reproduction, run the local OCR service and use the shell function below with `holdout score --engine regions --out data/phase5/regions.json`. Set `FINETUNEOCR_URL` to the loopback service if using a different port. This command expects both caches. On a fresh dataset `holdout infer --engine regions` creates the full and preview caches. Scoring performs live crop inference and stops if a planned region is unavailable. The endpoint must run the matching model version. Cached and live timings together do not measure end-to-end latency.

## Phase 5.3 paired replay

The [adaptive results](adaptive-results.json) use the same photo hashes, labels and cached responses as Phase 5.2. The selector compares complete declarations and prioritizes valid syntax and field confidence. For differing titles with both scores at least 0.55, the preview wins if its score is at most 0.03 below the full score. This preference was chosen before replay based on the earlier preview results. The evaluation set has been reused and the labels still await independent review.

| Title outcome | Full OCR | Preview hints | Adaptive selection |
| --- | ---: | ---: | ---: |
| Exact | 18 | 22 | 21 |
| Wrong | 31 | 25 | 28 |
| Missed | 1 | 3 | 1 |

Adaptive selection gained four exact titles and lost one compared with full OCR. It lost one exact title compared with preview. The app selected 30 full readings and 19 preview readings. One photo had no detected title. The standalone preview column counts only reliable hints. Full and adaptive columns include proposed values that still require review.

All 16 disagreements went to review, including 12 wrong suggestions and four correct ones. Among 33 matching readings, **16 wrong titles passed screening**. Both paths use the same OCR engine and extractor. Agreement alone provides limited assurance. Check the original photo. The small set of other labels included one exact quantity out of five, one exact price, three correctly absent prices and three missed origin or date declarations.

With both caches present, run `holdout score --engine adaptive --out data/phase5/adaptive.json` using the function below. On a fresh dataset `holdout infer --engine adaptive` generates both caches. The scorer checks hashes, endpoints and matching engine versions. Cached durations are summed for paired replay and cannot measure live analysis latency.

## Phase 5.2 replay

The [paired results](identity-results.json) use the unchanged 50 photo hashes, expected titles and cached OCR responses. The baseline at [f945c43](https://github.com/sawaransh/CompliScan/commit/f945c434fe3a2057deaeadf411c354f88edfec25) was replayed before editing. Development used synthetic fixtures and the 12 title-labelled photos from the earlier pilot. The revised selector combines aligned words and neighbouring rows, reads printed identity cues and keeps brand and flavour separate from the title.

| Title outcome | Full OCR | Preview |
| --- | ---: | ---: |
| Previous exact | 14/50 | 14/50 |
| Phase 5.2 exact | 18/50 | 22/50 |
| Newly exact | 9 | 12 |
| Previously exact, now wrong or missed | 5 | 4 |
| Wrong | 31 | 25 |
| Missed | 1 | 3 |

All scored non-title outcomes remained unchanged. This reuses the prior evaluation set, so the comparison measures the effects of the extractor change on those photos. It does not measure new OCR latency or predict accuracy in the field. Product headings sometimes include integral brand or variant words. The original labels remain unchanged, including these ambiguous cases. Neither brand nor flavour has separate ground truth here. The annotation reviewer now accepts both as optional fields on new datasets.

To replay with the saved caches, use the shell function below with `holdout score --out data/phase5/identity-full.json` and `holdout score --engine preview --out data/phase5/identity-preview.json`. Preserve the original files when comparing versions.

## Phase 5.1 results

| Target | Full OCR exact | Preview exact |
| --- | ---: | ---: |
| Product name | 14/50 | 14/50 |
| Net quantity | 0/5 | 1/5 |
| MRP | 1/1 | 1/1 |
| Origin | 0/2 | 0/2 |
| Packing date | 0/1 | 0/1 |
| All visible targets | 15/59 | 16/59 |
| MRP correctly left blank | 3/3 | 3/3 |
| Median local seconds per photo | 1.844 | 0.232 |

Full OCR returned 36 wrong titles and missed eight visible fields. Preview returned 35 wrong titles and missed eight visible fields, including one title. The scarce fine-print examples make comparisons on those fields inconclusive. The [aggregate results](holdout-results.json) record engine versions, run counts and the manifest digest.

The full run uses the existing multi-pass service and scores extracted values regardless of screening verdict. Preview simulates canvas resizing with Pillow, encodes a JPEG at quality 88 and sends it to the actual single-pass service. Scoring includes readings that pass the server confidence and syntax checks, before browser quality checks and officer confirmation. Both runs used RapidOCR 1.4.4 and ONNX Runtime 1.32.0 on a single local machine. The timer spans decoding, encoding and the in-process service request, including annotation for the full path. It excludes model startup, network transit, browser rendering and subsequent field scoring. One run per path cannot establish device latency.

## Selection and limitations

The [manifest](holdout.json) contains one front view each for 50 barcodes in 26 named brand groups. The source was the first three pages of 100 Open Food Facts records filtered for India. We screened out development brands, required a credited front image and reviewed 62 downloaded candidates visually. We excluded back views, ambiguous headings and unsuitable products. Brand groups can share parent companies, and several barcodes show related products. This convenience sample overrepresents snacks. An India listing does not establish country of origin.

The assistant transcribed visible values before running inference. Independent review is pending. Names use prominent printed headings, including integral variants and generally excluding separate house logos, promotions and flavour straps. Exact name matching ignores case, spacing and punctuation. Partial names count as wrong. Unlabelled fields are skipped. A null value means the declaration was visibly absent from that view. No bounding boxes were drawn. The tests compare product IDs, group names and photo hashes against the development pilot. Prior exposure during public model training is unknown.

Keep these labels fixed for replay. Use different development products for extractor changes and reserve fresh products for subsequent blind evaluation. Collect paired declaration panels, date stamps and targeted retakes, then independently review the transcriptions before estimating field accuracy or retake rates.

## Reproduce

Use the [pilot environment](README.md#reproduce-the-pilot) and run these commands from the project root. Only the initial download needs network access after installing dependencies.

```bash
holdout() {
  python scripts/product_benchmark.py --manifest benchmarks/india/holdout.json --data data/phase5 --split test "$@"
}
holdout fetch
holdout validate
holdout infer
holdout score --out data/phase5/full.json
holdout infer --engine preview
holdout score --engine preview --out data/phase5/preview.json
holdout review
```

Open `data/phase5/review.html` locally. Use `holdout review --engine preview` to regenerate the page for preview. Raw photos, separate OCR caches and review pages stay under the ignored data directory. Fetch verifies SHA-256 and stops if a source changes. The inspection and OCR code for this run is pinned at [c9920f1](https://github.com/sawaransh/CompliScan/commit/c9920f1).

## Sources

[Open Food Facts](https://world.openfoodfacts.org/) contributors supplied the source data and photos accessed 15 December 2026. This manifest adds grouping, hashes and visual annotations. Database rights follow [ODbL](https://opendatacommons.org/licenses/odbl/1-0/) and individual contents follow [DbCL](https://opendatacommons.org/licenses/dbcl/1-0/). Images remain under Creative Commons Attribution-ShareAlike. See [source and reuse guidance](https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/tutorials/license-be-on-the-legal-side/).

| Product | Source photo | Contributor |
| --- | --- | --- |
| [8901262010016](https://world.openfoodfacts.org/product/8901262010016) | [7](https://images.openfoodfacts.org/images/products/890/126/201/0016/7.jpg) | kiliweb |
| [8901262200196](https://world.openfoodfacts.org/product/8901262200196) | [5](https://images.openfoodfacts.org/images/products/890/126/220/0196/5.jpg) | foodless |
| [8996001312506](https://world.openfoodfacts.org/product/8996001312506) | [1](https://images.openfoodfacts.org/images/products/899/600/131/2506/1.jpg) | smoothie-app |
| [8904272600291](https://world.openfoodfacts.org/product/8904272600291) | [6](https://images.openfoodfacts.org/images/products/890/427/260/0291/6.jpg) | foodless |
| [8901595862962](https://world.openfoodfacts.org/product/8901595862962) | [10](https://images.openfoodfacts.org/images/products/890/159/586/2962/10.jpg) | foodless |
| [8901262260121](https://world.openfoodfacts.org/product/8901262260121) | [15](https://images.openfoodfacts.org/images/products/890/126/226/0121/15.jpg) | chunkieramos |
| [8906032018513](https://world.openfoodfacts.org/product/8906032018513) | [1](https://images.openfoodfacts.org/images/products/890/603/201/8513/1.jpg) | mg-lsj |
| [8901725118938](https://world.openfoodfacts.org/product/8901725118938) | [9](https://images.openfoodfacts.org/images/products/890/172/511/8938/9.jpg) | openfoodfacts-contributors |
| [8904004400731](https://world.openfoodfacts.org/product/8904004400731) | [10](https://images.openfoodfacts.org/images/products/890/400/440/0731/10.jpg) | abishek |
| [8904004400236](https://world.openfoodfacts.org/product/8904004400236) | [4](https://images.openfoodfacts.org/images/products/890/400/440/0236/4.jpg) | worldtaste |
| [8904004403718](https://world.openfoodfacts.org/product/8904004403718) | [1](https://images.openfoodfacts.org/images/products/890/400/440/3718/1.jpg) | openfoodfacts-contributors |
| [8904004403732](https://world.openfoodfacts.org/product/8904004403732) | [2](https://images.openfoodfacts.org/images/products/890/400/440/3732/2.jpg) | kiliweb |
| [8901262010320](https://world.openfoodfacts.org/product/8901262010320) | [1](https://images.openfoodfacts.org/images/products/890/126/201/0320/1.jpg) | iamsid |
| [5999884034469](https://world.openfoodfacts.org/product/5999884034469) | [15](https://images.openfoodfacts.org/images/products/599/988/403/4469/15.jpg) | openfoodfacts-contributors |
| [8901499010513](https://world.openfoodfacts.org/product/8901499010513) | [3](https://images.openfoodfacts.org/images/products/890/149/901/0513/3.jpg) | itsumit |
| [8904327600924](https://world.openfoodfacts.org/product/8904327600924) | [1](https://images.openfoodfacts.org/images/products/890/432/760/0924/1.jpg) | kiliweb |
| [0846203004878](https://world.openfoodfacts.org/product/0846203004878) | [1](https://images.openfoodfacts.org/images/products/084/620/300/4878/1.jpg) | abhikedare06 |
| [8904004402612](https://world.openfoodfacts.org/product/8904004402612) | [1](https://images.openfoodfacts.org/images/products/890/400/440/2612/1.jpg) | smoothie-app |
| [8901207025365](https://world.openfoodfacts.org/product/8901207025365) | [1](https://images.openfoodfacts.org/images/products/890/120/702/5365/1.jpg) | kiliweb |
| [8901725118921](https://world.openfoodfacts.org/product/8901725118921) | [1](https://images.openfoodfacts.org/images/products/890/172/511/8921/1.jpg) | smoothie-app |
| [8901123001214](https://world.openfoodfacts.org/product/8901123001214) | [5](https://images.openfoodfacts.org/images/products/890/112/300/1214/5.jpg) | parthprolegend |
| [8901088068734](https://world.openfoodfacts.org/product/8901088068734) | [1](https://images.openfoodfacts.org/images/products/890/108/806/8734/1.jpg) | jay-joshi |
| [4897036691427](https://world.openfoodfacts.org/product/4897036691427) | [8](https://images.openfoodfacts.org/images/products/489/703/669/1427/8.jpg) | foodless |
| [8901262070546](https://world.openfoodfacts.org/product/8901262070546) | [4](https://images.openfoodfacts.org/images/products/890/126/207/0546/4.jpg) | parthprolegend |
| [8904004403725](https://world.openfoodfacts.org/product/8904004403725) | [1](https://images.openfoodfacts.org/images/products/890/400/440/3725/1.jpg) | kiliweb |
| [8904043551548](https://world.openfoodfacts.org/product/8904043551548) | [3](https://images.openfoodfacts.org/images/products/890/404/355/1548/3.jpg) | chunkieramos |
| [8903553601613](https://world.openfoodfacts.org/product/8903553601613) | [1](https://images.openfoodfacts.org/images/products/890/355/360/1613/1.jpg) | natskilom |
| [8906010504625](https://world.openfoodfacts.org/product/8906010504625) | [1](https://images.openfoodfacts.org/images/products/890/601/050/4625/1.jpg) | smoothie-app |
| [8904004400779](https://world.openfoodfacts.org/product/8904004400779) | [3](https://images.openfoodfacts.org/images/products/890/400/440/0779/3.jpg) | foodless |
| [8901595873258](https://world.openfoodfacts.org/product/8901595873258) | [4](https://images.openfoodfacts.org/images/products/890/159/587/3258/4.jpg) | macrofactor |
| [8904083303077](https://world.openfoodfacts.org/product/8904083303077) | [7](https://images.openfoodfacts.org/images/products/890/408/330/3077/7.jpg) | macrofactor |
| [8904004401554](https://world.openfoodfacts.org/product/8904004401554) | [1](https://images.openfoodfacts.org/images/products/890/400/440/1554/1.jpg) | foodless |
| [8904004400694](https://world.openfoodfacts.org/product/8904004400694) | [1](https://images.openfoodfacts.org/images/products/890/400/440/0694/1.jpg) | chunkieramos |
| [8908000794023](https://world.openfoodfacts.org/product/8908000794023) | [1](https://images.openfoodfacts.org/images/products/890/800/079/4023/1.jpg) | smoothie-app |
| [8901262180115](https://world.openfoodfacts.org/product/8901262180115) | [1](https://images.openfoodfacts.org/images/products/890/126/218/0115/1.jpg) | helpingtheworld |
| [8901595862818](https://world.openfoodfacts.org/product/8901595862818) | [5](https://images.openfoodfacts.org/images/products/890/159/586/2818/5.jpg) | dhananjay1008 |
| [8901595863280](https://world.openfoodfacts.org/product/8901595863280) | [2](https://images.openfoodfacts.org/images/products/890/159/586/3280/2.jpg) | kiliweb |
| [8901725013691](https://world.openfoodfacts.org/product/8901725013691) | [2](https://images.openfoodfacts.org/images/products/890/172/501/3691/2.jpg) | smoothie-app |
| [8904004403671](https://world.openfoodfacts.org/product/8904004403671) | [1](https://images.openfoodfacts.org/images/products/890/400/440/3671/1.jpg) | smoothie-app |
| [8909081005251](https://world.openfoodfacts.org/product/8909081005251) | [3](https://images.openfoodfacts.org/images/products/890/908/100/5251/3.jpg) | abishek |
| [8904004400250](https://world.openfoodfacts.org/product/8904004400250) | [2](https://images.openfoodfacts.org/images/products/890/400/440/0250/2.jpg) | kiliweb |
| [8906007280242](https://world.openfoodfacts.org/product/8906007280242) | [7](https://images.openfoodfacts.org/images/products/890/600/728/0242/7.jpg) | krishanti |
| [8901725007508](https://world.openfoodfacts.org/product/8901725007508) | [1](https://images.openfoodfacts.org/images/products/890/172/500/7508/1.jpg) | krishanti |
| [8906006330276](https://world.openfoodfacts.org/product/8906006330276) | [1](https://images.openfoodfacts.org/images/products/890/600/633/0276/1.jpg) | smoothie-app |
| [8901071211307](https://world.openfoodfacts.org/product/8901071211307) | [1](https://images.openfoodfacts.org/images/products/890/107/121/1307/1.jpg) | kiliweb |
| [8904004400243](https://world.openfoodfacts.org/product/8904004400243) | [1](https://images.openfoodfacts.org/images/products/890/400/440/0243/1.jpg) | smoothie-app |
| [8904335604150](https://world.openfoodfacts.org/product/8904335604150) | [2](https://images.openfoodfacts.org/images/products/890/433/560/4150/2.jpg) | macrofactor |
| [8901262200189](https://world.openfoodfacts.org/product/8901262200189) | [5](https://images.openfoodfacts.org/images/products/890/126/220/0189/5.jpg) | foodless |
| [8904004409253](https://world.openfoodfacts.org/product/8904004409253) | [1](https://images.openfoodfacts.org/images/products/890/400/440/9253/1.jpg) | amangoo7 |
| [8906009501031](https://world.openfoodfacts.org/product/8906009501031) | [1](https://images.openfoodfacts.org/images/products/890/600/950/1031/1.jpg) | praan |
