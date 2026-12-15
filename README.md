# CompliScan

CompliScan helps an inspection officer photograph a packaged product, extract label declarations, check them and send findings to a supervisor. The supervisor can inspect the photographs, review corrections and track follow-up work.

This prototype screens evidence. Every enforcement decision requires human review against the current official provisions, amendments, exemptions and effective dates. The rule catalogue in the dashboard is reference material. The executable checks are in [demo_rules.json](rules/demo_rules.json) and [compliance.py](app/compliance.py).

## Run the local demo

Use Python 3.10 or 3.11, a running local MongoDB instance and curl. From the repository root run the launcher in a terminal.

```bash
./run.sh
```

The launcher creates separate virtual environments for the application and OCR backend. It installs dependencies, runs RapidOCR with ONNX Runtime on port 8001, checks model availability and starts the inspection service on port 8000. Set FINETUNEOCR_URL in the shell to reuse an existing OCR server. If starting services separately, launch the OCR service from its own backend directory to avoid importing the wrong app package.

Open [the login page](http://127.0.0.1:8000/login). On a fresh local database the prototype creates supervisor SUP001 with the demo password admin123. Change the password and register an officer from the supervisor team page. Sign in to the mobile interface with the officer's ID and registered name. Try each image in [sample_images](sample_images) separately. Multiple images in one inspection should all show the same product.

| Setting | Purpose |
| --- | --- |
| MONGODB_URI | Defaults to mongodb://localhost:27017 |
| MONGODB_DB_NAME | Defaults to compliscan |
| FINETUNEOCR_URL | Defaults to http://127.0.0.1:8001 |
| CLOUDINARY_URL | Optional external image storage. Leave unset for local evidence. |
| GEMINI_API_KEY | Optional assistance for ambiguous short labels. The screening engine independently evaluates the OCR boxes. |

Keep this demo on a trusted local network with synthetic data. Name-based officer sign-in and default credentials require replacement before deployment. Cloudinary uploads still use ordinary delivery URLs. Local evidence access controls cannot protect externally hosted URLs. Location lookup can contact an external geocoding service.

## How the screening process works

1. The officer sends up to six photos. The main FastAPI service performs quality checks and requests OCR for each readable image. Blocking work runs in FastAPI's worker pool.
2. The extractor joins adjacent lines within a single photograph. It compares complete declarations across images and keeps evidence coordinates and source text. Conflicting MRP readings remain visible after an officer edits the field.
3. PCR-SCREEN-2.0 checks basic declaration presence, positive price and quantity, date syntax and calendar validity, and plausible contact syntax. Importer wording triggers a country-of-origin check. This heuristic cannot establish import status. The image quality score cannot measure physical print height.
4. Unreadable or missing evidence requests a retake. Suspect values go to review. Conflicting prices still generate a high-priority screening flag. A passing result only covers the implemented checks.
5. MongoDB stores the current assessment. An officer correction submits a field, text value and current revision. One conditional update records the previous value, editor, time and revised summary. Stale edits and edits to submitted inspections are rejected. Legacy inspections require a fresh scan for editing. Existing follow-ups remain open for human disposition.
6. The application protects local images and results by inspection ownership, assignment or supervisor role. Browser image requests use a path-scoped HttpOnly session cookie. Raw local files supply optional OCR boxes and cannot override the current assessment.

## Evaluate real package photos

The [India pilot](benchmarks/india/README.md) includes 27 photograph references, an offline annotation reviewer, RapidOCR replay, a Tesseract comparison and a two-class YOLO export. Use this development set to diagnose errors. It cannot measure accuracy on unseen packages.

## Verify a change

Run these commands from the project root in a virtual environment. The API tests substitute storage and OCR responses, so the database and OCR service can stay offline.

```bash
python -m pip install -r requirements-test.txt
python scripts/smoke_test.py
python -m unittest discover -s tests -v
node --check static/app.js
node --check static/supervise/dashboard.js
```

## Benchmark labelled images

Use the first command with the OCR service running. The second runs a separate baseline with the Tesseract command-line program installed. Neither command writes inspection records.

```bash
python scripts/benchmark_ocr.py --engine service
python scripts/benchmark_ocr.py --engine tesseract
```

The default [manifest](sample_images/benchmark.json) covers three synthetic images. Supply a private manifest with --manifest /path/to/benchmark.json for field data. Each item contains image paths relative to the manifest and expected normalised values. Omit unlabelled keys. Use null for a known missing declaration and a sorted list for price conflicts. Results include per-field match counts, mismatches and elapsed time. These comparisons include missing-field checks. They measure extraction only.

For a real evaluation, keep all photos of a product together, hold out unseen products and brands, and have a second reviewer check disputed labels. Track false flags and missed violations separately from field matches. Record the model version, hardware and case count with every result.
