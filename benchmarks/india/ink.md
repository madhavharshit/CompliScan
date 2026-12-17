# Phase 5.9 · Printed date roles and faded stamps

On 15 additional products, exact readings increased from **1 of 12 to 3 of 12**. Both gains came from one sideways panel. Nine printed dates were missed. Keep the feature optional and check the original photograph.

| Printed role | Visible | Phase 5.8 tiles | With role parsing | With enhanced crop |
| --- | ---: | ---: | ---: | ---: |
| Manufacturing or packing | 7 | 1 | 1 | 2 |
| Expiry or best before | 5 | 0 | 0 | 1 |

Phase 5.8 had no separate expiry output. The new expiry reading is a review aid and does not change the rule set. A date counts only in its printed role, after calendar normalization at the printed precision. The score includes proposed manufacturing values even when under review. All modes left the eight negative-control products blank and returned no dates for two additional missing expiry labels. There were no wrong non-empty values in this small sample.

The locator covered **2 of 7 panels**. A hit requires a crop covering at least half of the hand-marked panel while taking up at most half of the photo. Thirteen additional OCR calls across the 15 photos took a median of 0.397 seconds per photo, including preparation and classification. The baseline calls took a separate median of 8.464 seconds. These timings use the full local evaluation pipeline. The hosted application uses a lighter OCR configuration.

On product 8904004402636, photo 2, the reread recovered 19 May 2025 and 18 September 2025. The original exact match on 8901719105913 was retained. The faded example remained unreadable. Synthetic low-contrast tests measure stroke contrast only. This set does not establish a real-world gain for faded ink.

## Evidence and limits

Small print mode searches full, preview, corrected and tiled readings for date headings or calendar-like tokens. A local background estimate and bounded contrast gain make dark, faint strokes more visible. A sideways cue permits two rotations. A completely unreadable panel may provide no cue. The parser only joins headings and values within one reading. Disagreements require review. The stored audit retains the previous field, original-space rectangles and role candidates. The raw snapshot keeps native OCR boxes and the source photographs stay unchanged.

The [manifest](ink.json) identifies original Open Food Facts photographs by product, photo, contributor and SHA-256, accessed 16 December 2026. See [attribution and reuse](detector.md#photographs-and-labels). The assistant selected and transcribed the panels before scoring. Independent review is pending. The evaluator rejects products and image hashes used in the pilot, holdout, detector, close-up or tile sets. Brands can recur and upstream pretraining is unknown. The sample mixes faded, offset, sideways and blurred stamps with unlabelled dates, relative shelf lives and other controls.

## Reproduce

Use the standard OCR service with RapidOCR 1.4.4 and ONNX Runtime 1.32.0. Omit the fetch option when the originals are cached. Scoring stops on an incomplete capture or checksum mismatch.

```sh
FINETUNEOCR_URL=http://127.0.0.1:8001 python -m scripts.evaluate_ink --fetch
```

Manifest SHA-256 is `80c314fb5a4d5581ddd6423d354bcac8b614a1bd1e662e482efcd99c3f6c85c5`.
