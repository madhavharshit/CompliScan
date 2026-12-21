# Package identity with wordmarks and multiple views

## Independent check

We compared the previous release (`cf9f8f2`) with the revised reader on [nine new product fronts](independent.json). We froze the recognition rules and expected labels before scoring this group. The only additional correct brand was Saffola. It came from a visual wordmark suggestion, which still needs confirmation. One of three passing names was incomplete in both versions. The scanner read “Milk Bikis” where the label read “Milk Bikis Biscuits”.

| Visible field | Previous exact | Revised exact | Revised wrong | Revised missing |
| --- | ---: | ---: | ---: | ---: |
| Brand | 3/9 | 4/9 | 1 | 4 |
| Product name | 3/9 | 3/9 | 6 | 0 |
| Flavour | 1/3 | 1/3 | 1 | 1 |

Both readers correctly left the flavour blank on all six products without a separate flavour.

## Development check

We used [12 other products with two photos each](development.json) to diagnose title selection and improve the handling of small captions, flavour ribbons and incomplete front photos. The intermediate version (`e4a6785`) matched 4/11 brands, 3/12 titles and 0/5 flavours. Because these examples informed the revisions, the following results measure progress on familiar packs.

| Visible field | Previous exact | Revised exact | Revised wrong | Revised missing |
| --- | ---: | ---: | ---: | ---: |
| Brand | 3/11 | 8/11 | 2 | 1 |
| Product name | 3/12 | 7/12 | 3 | 2 |
| Flavour | 0/5 | 2/5 | 0 | 3 |

Both readers left seven absent flavours blank. The two passing titles were both wrong before revision and both correct afterwards. Two of the eight correct revised brand readings were visual suggestions.

## Method and limits

We used public packaging images from [Open Food Facts](https://world.openfoodfacts.org/). Each record links to its source photo, credits the contributor and includes the original and uploaded SHA-256 digests. Credits and source terms are documented in the [project README](../../../README.md). The product codes were separate from earlier benchmark and training photos. Brands can recur. One reviewer transcribed the visible label, so ambiguous product ranges and variants still need independent review.

Each version received identical browser-prepared uploads using `CaptureGuide.cloudCopy`, cloud-mode RapidOCR, adaptive OCR, region reads and preprocessing. We ran the photo processing and screening functions with temporary storage, without catalogue lookups. We scored one identity per product using `scripts.product_benchmark.outcome`, ignoring case, spacing and punctuation. We counted unconfirmed suggestions as readings. An omitted key is unscored. A null expected flavour means there is no distinct flavour to detect.

None of the 33 scored uploads produced an EAN-13. These results cannot quantify barcode-assisted accuracy. The independent test covers front photos only. The small sample cannot establish performance across all packaging.
