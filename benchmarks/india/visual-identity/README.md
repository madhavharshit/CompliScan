# Recognising product identity across package photos

**The last blind comparison did not improve exact matches.** The scanner recovered one brand and lost another. It also suggested a product title as a flavour. The release now protects descriptive titles against partial replacements and prevents a model suggestion from copying the full title into the flavour field. The release replay below includes those changes. Its results cannot establish performance on future products.

## Last blind comparison

The [18-product manifest](heldout.json) contains 36 public photographs, all accepted. Three of 21 candidate pairs lacked a readable front. Two bread packs had different wording across views and a third pack had no clear product title, so their titles are unscored. One flavour badge was cut off. The table compares combined readings on identical uploads.

| Visible field | Prior scanner | Blind candidate | Release replay |
| --- | ---: | ---: | ---: |
| Brand | 8/18 | 8/18 | 9/18 |
| Product name | 4/15 | 4/15 | 4/15 |
| Flavour | 3/10 | 3/10 | 3/10 |
| No separate flavour, correctly blank | 7/7 | 7/7 | 7/7 |

- Outside the 32-brand library, all versions matched 3/8 brands. Outside both the library and training labels, all matched 2/6. The first front alone gave 9/18 brands, 4/15 titles and 3/10 flavours across versions. More photos can introduce distracting text.
- The blind candidate had eight wrong brands and two misses. On replay the reader retained the complete Britannia reading on a second front, giving seven wrong and two missed. It also stopped suggesting “Chocolate Cranberry” as a flavour on the Bournville pack. The correct flavour was Cranberry.
- Two products had a decoded EAN-13, both matching their public product codes. This small sample does not establish a barcode accuracy gain. On the 15 scored titles, both titles that passed automatic screening differed from the transcribed name in every version. Passing a declaration check does not guarantee an exact transcription. Always compare the suggested identity to the packaging.

## All 83 products on release replay

The release replay ran all 196 photographs again. Three were rejected for blur. All 83 products retained a front photo and 82 had at least two accepted views. Thirteen products yielded an EAN-13 and all 13 matched their expected code. Across the three blind tests, the prior and candidate readers both matched 5 of the 21 brand labels outside the training brands and wordmark library. We have no measured improvement on this unfamiliar-brand subset.

| Combined reading | Prior exact | Replay exact | Change | Replay incorrect | Replay missed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Brand | 26/73 | 30/73 | +5.5 percentage points | 19 | 24 |
| Product name | 25/77 | 29/77 | +5.2 percentage points | 48 | 0 |
| Flavour | 6/31 | 7/31 | +3.2 percentage points | 1 | 23 |

Extra flavour suggestions on packs with no separate flavour increased from 1/48 to 2/48. Review is particularly important when the camera reads a short logo, a longer brand name or flavour words embedded in the title.

## Earlier comparisons and replays

Each first test used fresh codes. Replays measure performance after seeing the errors. Comparing a replay with the prior scanner shows the effect of the whole revision, including the updated selection rules. It does not isolate the model's contribution.

| Set and visible field | Prior scanner | First test on this set | Release replay |
| --- | ---: | ---: | ---: |
| Initial 46 · brand | 12/38 | 15/38 | 15/38 |
| Initial 46 · product name | 15/43 | 15/43 | 18/43 |
| Initial 46 · flavour | 2/13 | 2/13 | 3/13 |
| Next 19 · brand | 6/17 | 6/17 | 6/17 |
| Next 19 · product name | 6/19 | 7/19 | 7/19 |
| Next 19 · flavour | 1/8 | 1/8 | 1/8 |

**[Initial 46 products](results.json)**. Of 58 candidate groups, 12 lacked a usable isolated front or a readable reference. A duplicate companion was discarded. Of 122 submitted photos, 120 passed the image checks and all 46 groups retained at least two views. Eight products had a matching EAN-13. The [first model](https://github.com/sawaransh/CompliScan/commit/3bfb947742b30b6a49fad53ca0ec25a025a6ba37) recovered three brands but increased incorrect brands from nine to ten. Brands outside the wordmark library went from 2/12 to 3/12. Outside both the training brand list and library, the count stayed at 2/10. The replay prioritises agreed front titles over incidental rear text and preserves complete flavour badges. It made eight incorrect brand suggestions and left 15 blank. It split “Alphonso Mango” incorrectly, giving one extra flavour among 30 absent flavours versus zero before. Four of the six product names that passed screening on replay differed from the reference.

**[Next 19 products](independent.json)**. One of 21 pairs had a missing photo and one showed unrelated packs. Of 38 photos, 37 passed the image checks. Three products had a matching EAN-13. The revised reader recovered “Chocos” for review. It also misread a compact nutrition claim as a brand. Filtering those claims reduced wrong brands from five to four on replay. The same five brands fell outside both lists, with 1/5 correct throughout. All versions suggested one extra flavour on the 11 packs without a separate flavour. Four of the six passing titles differed from the reference.

## What changed

The [reader](../../../app/visual_identity.py) ranks full-resolution and projected preview OCR candidates from a front photo. Three regularised logistic classifiers use the position and shape of words, local contrast, colour, edge density, OCR agreement and language cues. The inputs contain no product IDs or catalogue names. The model can recognise a printed word in an unfamiliar layout. It cannot name an unknown symbol that OCR never read. The existing 32-brand wordmark library runs alongside it.

A second, distinct view can support a candidate when its text repeats and either the EAN-13 matches or a second reliable identity field also agrees. A barcode by itself supplies no name. Conflicting valid codes block these suggestions. The app keeps the earlier reading, image ID, text, coordinates and OCR confidence. Suggested names require officer review. Scores rank candidates and do not measure the probability of a correct inspection.

## How we tested

- The [training script](../../../scripts/train_visual_identity.py) drew 151 fronts from 149 codes in [round one](../identity-round1.json), [round two](../identity-round2.json), [front development](../identity-fronts/development.json) and [multi-view development](../identity-release/development.json). Two fronts supplied no usable lines. The [saved model](../../../app/visual_identity.json) used 909 line candidates from 149 photos of 147 products. There were 75 brand, 67 name and 30 flavour positives. Training weights each product equally within a role and masks unknown labels. An earlier development set informed the selection thresholds.
- The evaluation uses public [Open Food Facts images](https://openfoodfacts.github.io/openfoodfacts-server/api/how-to-download-images/). Each manifest includes contributor credit, source URL and hashes. See the [source and licence notes](../README.md). No officer records were used. One reviewer transcribed visible packaging before scoring. Product codes and original photo hashes are disjoint from training and across the three sets. Brands, product families and packaging designs can recur. These convenience samples have no independent human adjudication.
- Each comparison uses the same browser-prepared photos and view order for [the prior reader](https://github.com/sawaransh/CompliScan/commit/f79638e16cb767c79e41ccbe003105c267db168a) and the candidate. The benchmark passes anonymous filenames to the local cloud-mode inspection path with full, preview, regional and corrected OCR. It disables catalogue lookup and external storage. Only codes decoded from the photos reach the reader. A matching decoded barcode does not prove that the barcode caused a correct match.
- The [scorer](../../../scripts/product_benchmark.py) compares alphanumeric characters after case folding. It ignores spaces and punctuation. Partial names and unrecognised words count as errors. Suggestions count even if they need review. The denominator includes only transcribed fields with a visible value. An omitted key is unscored. A null flavour means no separate flavour was visible and is scored separately.
- `single` evaluates the first front alone. `combined` evaluates all accepted views, including a single front where the camera check rejected its companion. `before` and `after` preserve the original comparison. An optional `replay` stores the later reader's output only where it changed. If missing, the later result is identical to `after`.

## Reproduction

Use the application dependencies for scoring. The OCR runs used RapidOCR 1.4.4, OpenCV 4.11 and ONNX Runtime 1.23.2 locally. The Render image pins ONNX Runtime 1.32.0. The following commands show how to recount the results without images, train with the embedded OCR dependencies, and repeat a paired run.

```sh
python scripts/benchmark_visual_identity.py benchmarks/india/visual-identity/heldout.json --score
COMPLISCAN_CLOUD_APP=1 python scripts/train_visual_identity.py /path/to/prepared-training --output /tmp/visual-identity.json
python scripts/benchmark_visual_identity.py benchmarks/india/visual-identity/heldout.json /path/to/prepared-test --checkout /path/to/f79638e
python scripts/benchmark_visual_identity.py benchmarks/india/visual-identity/heldout.json /path/to/prepared-test
```

For OCR, verify the original SHA-256 values and apply `CaptureGuide.cloudCopy` from [camera.js](../../../static/camera.js) in Chromium. Save the returned bytes under the original training manifest filename or `<product-code>-<photo-number>.jpg` for multi-view records. The benchmark verifies every upload hash. Browser JPEG encoders and OCR runtimes can vary. A hash mismatch requires a separate comparison. Public photos and model outputs are for development, and any field used in a case needs verification against the pack.
