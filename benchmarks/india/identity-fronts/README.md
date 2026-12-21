# Recognising logos, product names and flavours on new packs

The scanner now checks 46 wordmark crops from 32 brands. The earlier release used 20 crops from 18 brands. The extra crops all come from the original two development rounds. The reader also uses the position of trademark symbols and the spacing of overlapping words to separate names from flavour badges. Officers should confirm each suggestion against the source photograph.

## Independent check after the last revision

We froze the final reader before viewing these [14 fronts](independent.json). Of 16 new photos, one showed only a barcode and another showed the back. We excluded both before scoring. Two Maggi packs have different codes and show the same product family. We scored visible wording, including cropped and rotated packs. The previous version is [6e2a947](https://github.com/sawaransh/CompliScan/commit/6e2a947).

| Visible field | Previous exact | Revised exact | Revised incorrect | Revised missed |
| --- | ---: | ---: | ---: | ---: |
| Brand | 3/13 | 4/13 | 2 | 7 |
| Product name | 2/13 | 2/13 | 9 | 2 |
| Flavour | 1/3 | 1/3 | 0 | 2 |

The new match was a tentative Nestlé logo on a Milkybar pack. Both readers matched one of eight brands outside the expanded library. Both left nine of ten absent flavours blank and read “Classic” as a flavour on the tenth. Only the Jaggery Cubes title passed automatic screening and matched its transcription. This sample is too small to establish general accuracy.

## First test and subsequent refinement

We first tested [9880f79](https://github.com/sawaransh/CompliScan/commit/9880f79) on [28 other fronts](development.json) from 30 candidates. We removed one back and one barcode photo. After the first run we used the errors to refine the rules, so the final column measures progress on familiar photos.

| Visible field | Previous exact | First pass on unseen photos | After tuning |
| --- | ---: | ---: | ---: |
| Brand | 7/22 | 9/22 | 14/22 |
| Product name | 8/27 | 8/27 | 13/27 |
| Flavour | 2/13 | 2/13 | 6/13 |

Both new first-pass matches were tentative Nestlé readings. The final revision recovered overlapping titles including Milk Bikis Biscuits and Tiger Krunch, a vertical Chaas title and the Orange badge under Electrolyte Drink. All three readers left 15 absent flavours blank. Of eight passing titles initially, two were wrong. Of nine passing titles after tuning, one was incomplete. It missed “Classic Creamy” on the Peanut Butter pack.

## Regression check on the older 52 products

We ran both readers again on the [previously published set](../identity-unseen.json). The [paired results](regression.json) use the same upload hashes and full cloud processing path on both sides. The original publication used cached OCR boxes, so compare the two runs below within this table.

| Visible field | Previous exact | Revised exact |
| --- | ---: | ---: |
| Brand | 21/45 | 23/45 |
| Product name | 14/49 | 16/49 |
| Flavour | 4/19 | 5/19 |

Both left all 31 absent flavours blank. Incorrect passing titles fell from five of 13 passing titles to three of 12. One brand regressed on photo w32, where the revised reader chose “nutri” over “Britannia”. This remains a reason to check the original photo.

## Method

- We transcribed visible text from [Open Food Facts](https://world.openfoodfacts.org/) photos before checking the predictions. One reviewer assigned these labels. The JSON records contain photo credits, source links and SHA-256 hashes of originals and uploads. See the [source and licence notes](../README.md). No inspection photos were used.
- We excluded earlier product codes and original photo hashes. Brands, artwork and variants can recur on different codes. Both versions received identical browser-prepared uploads from the officer camera code. Each input had the neutral filename `capture.jpg`. We kept the codes, filenames, catalogue data and expected answers outside the recognition pipeline.
- We used the cloud settings locally with RapidOCR 1.4.4, OpenCV 4.11.0 and ONNX Runtime 1.23.2. Render pins a different ONNX Runtime version. The photo pipeline ran adaptive, regional and corrected OCR with temporary storage. The measurements cover single photographs. They cannot establish live camera or multi-photo accuracy.
- We counted exact matches using `scripts.product_benchmark.outcome`, which ignores case, punctuation and spacing. A missing expected field is unscored. A null flavour tests absence separately. Visual suggestions count as readings and require confirmation. An exact match can still need review, and a passing title can be wrong.
- Run `python -m unittest tests.test_wordmarks tests.test_product_benchmark tests.test_identity` to check the wordmark library, set separation, saved match counts and recognition examples.
