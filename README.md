# CompliScan

**[Open CompliScan](https://compliscan-app.vercel.app/)** · [Sign in directly](https://compliscan-app.vercel.app/login)

CompliScan helps an inspection officer photograph a packaged product, extract label declarations, check them and send findings to a supervisor. The supervisor can inspect the photographs, review corrections and track follow-up work.

The application screens label evidence. Every enforcement decision requires human review against the current official provisions, amendments, exemptions and effective dates. The rule catalogue in the dashboard is reference material. The executable checks are in [screening_rules.json](rules/screening_rules.json) and [compliance.py](app/compliance.py).

## Getting started

[Inspection checks](https://github.com/sawaransh/CompliScan/actions/workflows/screening.yml) · [Date benchmark](benchmarks/india/ink.md)

Choose **Start sample scan** to step through an inspection, or **Play tour** to watch it. Select a reading to see the printed evidence. The sample report shows which details need a clearer photo and includes the label when printed. The tour replays a scan of the [synthetic shampoo label](sample_images/sample_missing_fields.png) without opening the camera, creating a case or starting the API.

Scroll past the report to compare two prices on one pack, an incomplete photo and a clear label. The product illustrations summarize the readings. Choose **View label** to check the highlighted details on the original sample. Switch between **Officer** and **Supervisor** to see how a report moves from the field to review.

Swipe across either preview, select a label or role, or use the left and right arrow keys on its controls. Your choice stays in place until you leave that section. Short screens and reduced-motion mode keep the controls available without holding the section in place.

Choose **Sign in** to select your role. Returning users can open the direct sign-in link.

1. Choose **Officer** and enter the ID and password assigned by your supervisor. Select **Start inspection**. Open **Capture guide** for framing and lighting tips. Photograph one package at a time, including close-ups of dates, prices and small print.
2. Open **Analysis options** to adjust OCR before analysis. Check the readings against **Evidence**. A targeted recapture adds photos to the same inspection. Review any conflicts before submitting.
3. Choose **Supervisor** to review recent inspections and open flagged reports or follow-ups. Use **Team Management** to add or suspend officers while retaining inspection history.

### Dashboard controls

- **Officer** — Switch **Your activity** between **All time** and **This month**. Select a count to see up to five matching recent inspections. Monthly counts and recent results use available history, up to 200 scans. **View all** opens inspection history.
- **Supervisor** — Compare 7, 14, 30 or 60 UTC days with the preceding period. Filter by city, category or brand. **Daily activity** shows scans or flagged inspections. Use arrow keys to explore dates and press Enter or click a day to filter recent inspections by date and the selected metric. **Clear date** restores the list. Totals and daily activity cover the whole period. Recent details and brand charts use the latest 500 inspections. The compliance change is measured in percentage points and is unavailable when either period has no scans. **All reports** clears report filters.
- **Administrator** — In **Accounts**, search or sort by name or ID and filter by role and status. Assign unique IDs, set passwords, suspend access or reactivate accounts for either role. Editing a job title in **Team Management** keeps the existing sign-in role.

## Hosted application

| Component | Live configuration |
| --- | --- |
| Web interface | [Vercel](https://compliscan-app.vercel.app/login) handles sign-in, inspection and review through one address. |
| API and OCR | [Render](https://compliscan-api.onrender.com/login) runs FastAPI and RapidOCR. |
| Persistent storage | MongoDB Atlas stores accounts, inspection history, evidence photos and OCR snapshots across restarts. |
| Capture | Select up to six photos per scan. The browser sends groups of one or two, up to 2 MP per photo. |

The first request after inactivity may take about a minute. The sign-in page checks service availability and offers a retry if the connection fails. Both addresses use the same accounts and records. Monitor Atlas storage and arrange separate backups for archival use.

See the [deployment and recovery guide](docs/cloud-app.md) for hosting limits and the [developer guide](docs/development.md) for isolated testing.

## How the screening process works

1. The officer uploads photos of a single package. The main FastAPI service performs quality checks and requests OCR for each readable image. Blocking work runs in FastAPI's worker pool.
2. The extractor joins adjacent lines within a single photograph. It compares complete declarations across images and keeps evidence coordinates and source text. Conflicting MRP readings remain visible after an officer edits the field.
3. PCR-SCREEN-2.0 checks basic declaration presence, positive price and quantity, date syntax and calendar validity, and plausible contact syntax. Importer wording triggers a country-of-origin check. This heuristic cannot establish import status. The image quality score cannot measure physical print height.
4. Unreadable or missing evidence requests a retake. Suspect values go to review. Conflicting prices still generate a high-priority screening flag. A passing result only covers the implemented checks.
5. MongoDB stores the current assessment. An officer correction submits a field, text value and current revision. One conditional update records the previous value, editor, time and revised summary. Stale edits and edits to submitted inspections are rejected. Legacy inspections require a fresh scan for editing. Existing follow-ups remain open for human disposition.
6. The application protects local images and results by inspection ownership, assignment or supervisor role. Browser image requests use a path-scoped HttpOnly session cookie. Raw local files supply optional OCR boxes and cannot override the current assessment.

## Guided capture and barcodes

Open **Live capture** after signing in on Vercel. Choose the package view and take a photo. Review the view labels before analysis. The app suggests the next view based on outstanding declarations and checks for exact duplicates in the selection. Uploads and the device camera remain available when live preview is unsupported or permission is denied.

For hands-free capture, turn on **Continuous scan** each time you open the camera.

1. Centre the front of one pack. Hold it steady for about a second, then wait for the captured count.
2. Turn the same pack to the back. Move in for a close-up that includes the date stamp and its heading. The view selector follows this sequence. Change it if the print is elsewhere.
3. Choose **Review photos** to finish early. The camera also closes after the suggested views, a targeted close-up, or the photo limit. Check each photo and its assigned view before **Proceed to analysis**.

The camera compares small brightness patterns locally. Similar views may be skipped and a large shift can look like a new view. It cannot identify which side you are holding. Use **Take photo** to override a hold. Leaving the camera stops the video and keeps completed shots in your selection. If **Preview label text** is enabled, the preview queue resumes after the camera closes.

The browser samples the centre of a small preview every 350 ms. Brightness, clipped highlights, edge density and Laplacian energy drive the hints and the 0–100 preview score. White packaging can resemble glare and patterned backgrounds can look sharp. The score is uncalibrated. It never blocks the shutter. Only selected photos are sent for analysis. The backend still runs its own full-image quality checks.

Supported browsers can indicate EAN-13 or QR presence in the viewfinder. The server independently decodes accepted photos with ZXing, checks EAN-13 digits and saves the identifiers and QR presence per image. Different identifiers prompt a same-product check. The app does not follow QR links, store decoded QR payloads or use barcode hints to change declarations or verdicts. The original photograph still contains any visible code.

The optional multipart `views` field on `POST /api/scan` repeats once per file in upload order. Values are `front`, `back`, `left`, `right`, `top`, `bottom` or `unknown`. Older clients may omit it. Each accepted image includes `view` and `barcodes` (an `ean13` array and `qr_detected` flag, or `unavailable: true` on decoder failure).

### Product identity

The scanner reads **brand**, **product name** and **flavour** separately on each photograph. It looks for printed labels, trademark symbols and a prominent heading. Nearby words and vertically aligned lines can form one name. A separate flavour label or badge can supply the variant. A description such as “Chocolate Milk” stays together when there is no distinct flavour marker. Open **Evidence** and select a reading to inspect its source region.

New scans keep the manufacturer separate from the brand. The product name remains a screening field. Brand and flavour are optional readings and add no screening checks. Low-confidence readings stay available in the evidence view. The supervisor Products view separates flavours. Existing records retain their original stored summaries, including older brands derived from the manufacturer.

A second view can supply a missing brand or flavour if it repeats a readable title, or if a title-free close-up and the first photo share a validated EAN-13. The reading keeps its own photo and coordinates. Conflicting codes block linking. This check runs locally and does not require a catalogue lookup.

The scanner compares visual features with 46 local wordmark examples covering 32 brands. When the first pass finds no match on a large front photo, it retries at a finer scale. A visual-only match is an unconfirmed suggestion and has no OCR text. To regenerate the descriptors, run `python scripts/build_wordmarks.py <benchmark-root>` with the original development photos under `images/`. The [crop coordinates](benchmarks/india/logo-regions.json) reference the [first](benchmarks/india/identity-round1.json) and [second](benchmarks/india/identity-round2.json) development manifests, which credit the Open Food Facts contributors and record the photo hashes.

The reader checks for a logo above or beside the title, combines stacked words and separates small flavour badges. When two readings score closely, explicit wording, a descriptive title and a nearby brand help choose between them. Both OCR readings remain in the evidence. A date close-up respects the same front-label preference as the first group of photos.

A small visual model ranks words the camera can read using their position, printed appearance and agreement between full and preview OCR. A second photo can support a reading when the text repeats and either a validated barcode or another reliable identity field also matches. The model keeps the earlier reading and points back to the photo. A suggested title still needs officer review.

**Check the pack before submitting.** On the [last blind comparison](benchmarks/india/visual-identity/README.md), exact matches stayed at 8/18 brands, 4/15 names and 3/10 flavours. Later safeguards improved the results on replay. Unfamiliar logos and stylised names remain difficult. Compare each field with the original photo and take a straight-on close-up if any part of the title is unclear. See also the [earlier front-only comparison](benchmarks/india/identity-fronts/README.md).

### Guided scanning

1. Select **Front**, **Back** or **Date stamp** before adding a single photo. The stamp shortcut selects the bottom. Change the view on the photo if it is printed elsewhere. For several photos at once, use **Upload photos** and check the view on each. Use one pack throughout.
2. The front should include the product name and quantity. Include the manufacturer, address, contact and price on the back. Capture the printed MFD or PKD heading with its date. A tick means a view was added. **Preview label text** can check the print before saving.
3. Choose **Proceed to analysis** once. On the hosted app, the first group creates the inspection and later groups append to it in order. Each accepted group is saved separately. The photo counter advances on confirmation. If the server rejects a photo, choose **Review remaining photos** to check or replace it. If a response is lost, check **History** before trying again.
4. Open **Declaration coverage** and select a field to inspect the reading. When a source box is available, compare the crop with the text. **View original** opens that photograph. **Check product name** jumps directly to the title. Use **Add close-up** for unresolved print.

The ordinary pass recognizes labelled date stamps such as `PKD 22 APR 24`, net volume abbreviations and compact MRP tax text. A standalone amount such as `250 ml` can appear as a suggestion. It stays under review without stronger evidence. A price or batch number immediately below a manufacturer cannot supply an address on its own.

### Best frame before OCR

By default, each tap in **Live capture** compares up to three frames on the device, roughly 140 ms apart. Hold the package steady for a moment. The app prefers frames without warnings, then compares preview scores. A tie keeps the earlier frame. Only the chosen frame becomes a full-resolution JPEG in the selection. The other samples stay in temporary camera buffers. Uncheck the option for a single shutter frame. Cancel discards the pending capture.

When two or more photos can be scored, the app highlights a clear winner and compares repeated views separately. Check the print yourself if the scores tie, all frames have warnings or a preview is unavailable. Changing view labels or removing a photo updates the advice. A higher score does not guarantee better OCR. All selected photos, including other views and close-ups, are sent in selection order when you proceed. This also applies to targeted recapture.

### Capture completeness

Open **Check declarations** for a coverage estimate. The front suggests product name and quantity, the back suggests MRP, manufacturer, address and consumer care, and the top or bottom suggests a date. If importer details appear, select that option to include country of origin. Use **Visible declarations** under each photo to mark the text you can read, including declarations on side panels and combined labels. Explicit edits override the view suggestions for that photo.

Each declaration counts once. A preview with a quality warning or an unavailable preview cannot fill a gap by itself. **Ready for analysis** means the selected views appear to cover the checklist. Check the printed MRP and date, since even a sharp panel can lack the expected text. You can proceed with gaps. For a targeted recapture, a clear new view of the requested declaration is enough to recommend reassessment.

The default checklist runs locally. Turn on **Preview label text** to send reduced JPEG copies of selected stills to the OCR service, one at a time. Each preview is limited to 1280 pixels on the longest edge and 1 MiB. A single OCR pass replaces the view estimates with provisional readings. Check them against the print. Weak readings and conflicting prices or quantities need review. Retry a failed preview or turn preview off to proceed immediately.

Use **Check original photo** to compare the suggested name with the printed title. Confirm the name only when it matches. This counts toward capture readiness only. Turning preview off restores manual marks. Leaving capture clears the readings and confirmation. Preview creates no inspection, saves no evidence and makes no catalogue or Gemini request. Deploy both services together for preview support. The officer app uses `POST /api/preview` with one multipart `image`. The internal OCR service should only be reachable by the inspection app.

On completion, **Declaration coverage** uses the saved screening checks and shows source image numbers where available. Unresolved conflicts and officer entries without photographic support stay separate from detected declarations. The importer option helps plan photos only. The server independently checks for importer evidence.

## Adaptive OCR

**Compare OCR readings** starts enabled in the officer app. On analysis and recapture, the server runs full OCR and reads a fresh JPEG of each accepted photo at up to 1280 pixels and 1 MiB. This adds one OCR request per photo and can take longer. The earlier optional capture preview stays temporary. The server regenerates the smaller copy from the submitted original so the two passes share the same photo ID and orientation. API clients opt in with multipart `adaptive_ocr=true` on scan or recapture. If the reduced pass is unavailable, full analysis continues with a warning. A failed full pass still skips the photo.

Each pass extracts complete declarations separately. Valid syntax takes priority, then field confidence (OCR confidence multiplied by the extraction weight). Ties favour the full photo. For differing product names with both scores at least 0.55, preview can win within 0.03 of the full score to preserve grouped titles. When the names differ, brand and flavour stay with the chosen name. Scores are heuristics and agreement gives no confidence bonus.

Open **OCR readings** in the summary to compare values, field confidence and the selected source per image. Prices, units and dates use normalized comparisons. Disagreement on any photo or a selected preview-only declaration prompts officer review. A second reading of a price on the same photo cannot create an extra price sticker. Conflicting full-photo prices remain flagged after edits. Brand and flavour remain advisory. Check the printed title even if both readings agree.

The per-photo `adaptive_ocr` record retains candidates and their native coordinates after corrections and recaptures. Selected evidence boxes use original photo coordinates. The raw `boxes` and `preview_boxes` arrays stay in local snapshots and are restored by photo ID when available. The saved comparison remains available if local snapshots expire.

## Region-aware OCR

**Reread label regions** starts enabled in the officer app and works independently of **Compare OCR readings**. Existing API clients can opt in with multipart `region_ocr=true` on scan or recapture. Full OCR remains required. Only newly accepted photos go through this step.

The server locates product names, MRP, manufacturing or packing dates and net quantities using detected fields and nearby printed headings. A wider name crop keeps adjacent title lines in view. When headings are missing, a front view can supply an upper title panel and a back or bottom view can supply a shared lower declaration panel. Other views need text anchors. These are layout heuristics and can miss unusual packages.

The server crops the normalized original in memory, enlarges small areas up to three times and uses the existing bounded preview service. Identical rectangles share a single request. Each photo can add up to four requests of up to 1280 pixels and 1 MiB each. A service failure stops further region requests for that photo. Earlier readings stay available.

Open **Region OCR** on the summary to compare earlier values with the crop readings. A valid crop needs field confidence of at least 0.55. Higher confidence can replace a weaker reading. A reliable title can only change to an equally or more confident extension containing the prior words and a category. Weak or ambiguous readings remain visible. A crop-only value or a disagreement requires review. A crop cannot add a price sticker or cancel an earlier disagreement.

Select a declaration in **Evidence** to see its original-photo position. The dashed rectangle marks the crop and the solid rectangle marks the selected text. The `regions` record retains geometry, prior readings, candidates and selection decisions. Local snapshots also retain crop-local `region_boxes` by image ID and field. Corrections and recaptures preserve these records. No extra image files are saved.

## Small print and ink stamps

Select **Read small print and ink stamps** in Capture or add multipart `tiled_ocr=true` to a scan or recapture. It starts off. Full OCR is required. This option runs independently of YOLO. When MRP, net quantity or the packing or manufacturing date is missing, the server rereads up to five overlapping areas of each new photo. These reads are additional to the four possible region reads.

Open **Small print** in Summary to inspect recovered values and competing dates. In **Evidence**, select a declaration to see its location on the original. The snapshot keeps the raw tile and stamp OCR boxes, crop geometry and earlier readings. The crops themselves stay in memory. Repeated reads of the same price do not count as additional price stickers.

When date labels or possible dates are visible, the server also chooses a stamp region, compensates for uneven lighting and amplifies faint strokes. It can try two rotations for a sideways stamp. The app separates manufacturing or packing from expiry or best before. An expiry-only match is withheld from the manufacturing field. The previous value remains in the audit. Conflicting and newly recovered values need review. An officer-verified correction takes precedence.

On [15 additional products](benchmarks/india/ink.md), Phase 5.9 recovered 3 of 12 printed dates compared with 1 using tiles alone. Both gains came from a single sideways panel. The faded example still failed. None of the eight negative controls produced a false date. These counts are too small to establish general accuracy.

The [Phase 5.8 benchmark](benchmarks/india/tiles.md) measured 12 exact matches in 24 visible fields, up from 10 with the usual scan settings. No packing date matched. Capture the heading, stamped value and expiry date together so the officer can distinguish them.

## Experimental YOLO detection

Select **Find missing fields with YOLO (experimental)** on capture, or send `detector_ocr=true` on scan or recapture. It starts off. The scan server runs a [local YOLO11n model](models/README.md) on each new accepted photo. It suggests locations for a missing name, MRP, quantity, manufacturing or packing date, or manufacturer. Existing contextual anchors take priority when **Reread label regions** is enabled. The two options share the four-region limit.

Open **Region OCR** to see which crops came from YOLO. Their readings follow the same review rules as other region readings. The `detector` audit retains the model digest, threshold, original-pixel boxes and scores. Each YOLO-assisted region links to its `proposal`. Detector scores never count toward OCR confidence. Missing or damaged weights leave other OCR passes available. No training packages or model downloads are needed at runtime.

On [18 held-out photographs](benchmarks/india/detector.md), the detector localized nine product names and missed every small-print target at the runtime threshold. Exact OCR matches stayed at 4 of 18 values. Use a targeted retake for unreadable declarations.

### Optional small-print model

The [Phase 5.7 experiment](benchmarks/india/closeups.md) adds 100 real photos, an offline blind annotation review and a four-class YOLO11n model. Human review is pending. Set `COMPLISCAN_SMALL_PRINT=1` on the scan server to test it with the experimental YOLO option. The default is off. It suggests missing regions alongside the original detector and preserves existing proposals and readings. The `detector.small_print` audit stores its model digest, status, threshold and boxes.

On the same 16 new photos, the specialist matched three net quantities and no other targets. Exact OCR matches stayed at 8 of 24 values. Continue to request a close-up when print is unclear.

## Photo corrections before OCR

**Correct photos for OCR** starts enabled in the officer app. API clients opt in with multipart `preprocess_ocr=true` on scan or recapture. The app keeps the original full OCR path and sends a separate JPEG copy to the internal `POST /api/corrected` endpoint. Update both services together. This adds one request per accepted photo, limited to 1280 pixels on the longest edge and 1 MiB. It shares preview capacity and the eight-second socket timeout. A busy or older service leaves the existing readings intact.

Before recognizing the copy, the service looks for a large four-sided panel with perspective distortion, compresses isolated highlights relative to their surroundings and applies local contrast enhancement when detailed tiles have weak contrast. RapidOCR detects text lines to estimate skew and sideways rotation. A flip requires at least two high-confidence inverted lines and a majority of the sampled lines. An unchanged copy skips the extra recognition step. Mixed directions, curved packaging and clipped highlights can still require a retake.

Open **Photo corrections** to see the operations and compare readings. The app extracts complete fields in the corrected layout, then maps all four box corners back to the original photograph. A high-confidence matching line can replace an oversized sideways evidence box. Corrected-only declarations and disagreements require officer review. The corrected copy cannot create a second price sticker, clear a prior dispute or change the original quality gate.

The `preprocessing` audit stores the applied steps, rotation in degrees (positive counterclockwise), corrected size, inverse mapping to original pixels and field comparisons. Native `corrected_boxes` stay in the local snapshot. The corrected image exists only in memory. The original photo, barcode checks, full OCR boxes, past assessments and officer edits remain available as before.

## Targeted recapture

On the summary of an open inspection, **Photograph next** lists unresolved declarations in priority order. Choose a field and select **Add close-up** for framing guidance. **Add more photos** adds a general view. Both keep the same inspection, location and follow-up. A separate **Start Re-visit** still creates a linked inspection.

The owning officer can send multipart `files`, optional `views`, the current `revision` and a `target` (an active check ID or `package`) to `POST /api/inspection/{run_id}/recapture`. Each request takes up to six photos, with twelve total per inspection. Exact repeats are skipped when upload hashes are available. Conflicting EAN-13 codes, empty usable batches, stale revisions and submitted inspections cannot append evidence.

Only new photos go through OCR. A successful revision appends the accepted photos and an audit record with the previous assessment, officer, timestamp, target, new image IDs and warnings. Original files, readings and verified corrections stay intact. Different printed MRPs stay flagged for supervisor review. Different quantities prompt manual review after unit conversion. Poor original photos can still trigger a readability warning. When a food catalogue snapshot exists, the new readings are compared locally against that same snapshot.

## Optional food catalogue comparison

On the capture screen, select **Compare with Open Food Facts** for a food package. Include a readable EAN-13 and the printed product name and net quantity. The selection resets for each inspection. API clients can send `compare_food=true` with `POST /api/scan`. The default is off. Only a single distinct, validated EAN from accepted photos can trigger a request. The lookup sends the number to Open Food Facts without photographs, OCR text, location, inspection identifiers or officer details.

The officer summary, history and supervisor overview show the same saved `catalogue` snapshot. It records the source, retrieval time, barcode photos and the original OCR comparison. Later corrections update the assessment independently. The catalogue never supplies missing evidence. Name comparison handles case, spacing and punctuation. Quantities use decimal conversion within mass, volume or count. Missing readings, low confidence, incompatible units and ambiguous multipacks need manual review. The printed brand is compared separately with the listed brands. A catalogue title can include brand or flavour when those words are also visible in the same photograph. A mismatch can prompt a new front photo. A difference can reflect OCR or catalogue errors.

Set `OPEN_FOOD_FACTS_MODE` to `staging` for development, `production` for the public catalogue (default), or `off` to disable lookups server-wide. The local SQLite files `data/off-staging.sqlite` and `data/off.sqlite` isolate the two environments. Each holds up to 2,000 product entries. Hits expire after 24 hours and confirmed misses after one hour. During an outage the app labels cached products less than seven days old as outdated. A failed lookup leaves the inspection usable. Requests use a three-second socket timeout and the shared cache admits up to 15 product requests per minute. Deployments sharing an outbound IP across hosts need a shared rate limiter.

Catalogue data © [Open Food Facts contributors](https://world.openfoodfacts.org/), available under [ODbL](https://opendatacommons.org/licenses/odbl/1-0/) and [DbCL](https://opendatacommons.org/licenses/dbcl/1-0/) for individual contents. Review the [API usage and attribution guidance](https://openfoodfacts.github.io/openfoodfacts-server/api/) before distributing or deploying.

## Evaluate real package photos

The [India pilot](benchmarks/india/README.md) includes 27 photograph references, an offline annotation reviewer, RapidOCR replay, a Tesseract comparison and a two-class YOLO export. Use this development set to diagnose errors. It cannot measure accuracy on unseen packages.

The [front-label evaluation](benchmarks/india/holdout.md) compares five approaches on 50 additional products. Full OCR matched 18 titles, preview matched 22 and adaptive selection matched 21. The region pass recovered a quantity and a date. Photo corrections left exact matches unchanged and sent three additional titles to review. Twelve wrong titles still passed screening. Check names visually. The labels await independent review. Brand and flavour accuracy remain unmeasured on these photos.

## Verify a change

Run these commands from the project root in a virtual environment. The default suite uses isolated fixtures. The [transaction tests](docs/cloud-app.md#test-storage) require a disposable MongoDB replica and run in CI.

```bash
python -m pip install -r requirements-test.txt
python -m pip check
python scripts/smoke_test.py
python -m unittest discover -s tests -v
(cd finetuneocr/project/backend && python -m unittest discover -s tests -v)
node --test tests/*.test.cjs
node --check static/inspection-example.js
node --check static/field-guide.js
node --check static/package-scene.js
node --check static/home.js
node --check static/camera.js
node --check static/landing.js
node --check static/catalogue.js
node --check static/app.js
node --check static/supervise/dashboard.js
```

With Playwright and the corresponding browsers installed, run `node scripts/check_continuous_camera.cjs` and repeat with `--webkit`. The offline test uses a simulated camera stream. Supply three local image paths in front, back and stamp order to replay one product. Use `--manual-last` when the last two photos are near duplicates.

To refresh the public OCR replay, run `python scripts/build_inspection_example.py` in the embedded RapidOCR environment. The script reads only the three synthetic label fixtures in `sample_images`. Review any changes to readings and source boxes before release.

Browser checks require Playwright and Chromium. By default they use local fixtures and block external requests.

- `node scripts/check_homepage.cjs` checks the public page at eight widths, including scrolling, rotation, evidence highlights, report preview, sample comparisons, roles, motion preferences, keyboard navigation and sign-in. Run `node scripts/check_homepage.cjs --webkit` with the Playwright WebKit browser installed to exercise the same eight widths in WebKit, including mobile viewports.
- `node scripts/check_landing_recovery.cjs` interrupts script, image and readiness requests using local fixtures. Add `--webkit` to repeat in WebKit.
- For read-only checks of the public sites, use `node scripts/check_homepage.cjs --render` and `node scripts/check_homepage.cjs --vercel`. Both accept `--webkit`. These modes allow only same-origin GET requests and never submit credentials.
- `node scripts/check_officer_dashboard.cjs` verifies the officer dashboard and capture controls at seven widths. Add `--webkit` for the WebKit run.
- `node scripts/check_supervisor_dashboard.cjs` checks sign-in, filters, navigation, loading failures and team controls.

## Benchmark labelled images

Use the first command with the OCR service running. The second runs a separate baseline with the Tesseract command-line program installed. Neither command writes inspection records.

```bash
python scripts/benchmark_ocr.py --engine service
python scripts/benchmark_ocr.py --engine tesseract
```

The default [manifest](sample_images/benchmark.json) covers three synthetic images. Supply a private manifest with --manifest /path/to/benchmark.json for field data. Each item contains image paths relative to the manifest and expected normalised values. Omit unlabelled keys. Use null for a known missing declaration and a sorted list for price conflicts. Results include per-field match counts, mismatches and elapsed time. These comparisons include missing-field checks. They measure extraction only.

For a real evaluation, keep all photos of a product together, hold out unseen products and brands, and have a second reviewer check disputed labels. Track false flags and missed violations separately from field matches. Record the model version, hardware and case count with every result.
