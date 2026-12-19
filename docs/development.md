# CompliScan development setup

For regular use, [sign in on Vercel](https://compliscan-app.vercel.app/login). The following instructions are for an isolated development environment.

Use Python 3.10 or 3.11, a running local MongoDB instance and curl. Before initializing a fresh local database, set `COMPLISCAN_SUPERVISOR_PASSWORD` privately to a unique 8–256 character passphrase. From the repository root run the launcher in a terminal.

```bash
./run.sh
```

The launcher creates separate virtual environments for the application and OCR backend. It installs dependencies, runs RapidOCR with ONNX Runtime on port 8001, checks model availability and starts the inspection service on port 8000. Set FINETUNEOCR_URL in the shell to reuse an existing OCR server. If starting services separately, launch the OCR service from its own backend directory to avoid importing the wrong app package.

Open [the development login page](http://127.0.0.1:8000/login). On a fresh local database the development server creates supervisor SUP001 using that passphrase. Change the password and register an officer from the supervisor team page. Sign in to the mobile interface with the officer's ID and registered name. Try each image in [sample_images](../sample_images) separately. Multiple images in one inspection should all show the same product.

| Setting | Purpose |
| --- | --- |
| MONGODB_URI | Defaults to mongodb://localhost:27017 |
| MONGODB_DB_NAME | Defaults to compliscan |
| FINETUNEOCR_URL | Defaults to http://127.0.0.1:8001 |
| CLOUDINARY_URL | Optional external image storage. Leave unset for local evidence. |
| GEMINI_API_KEY | Optional assistance for ambiguous short labels. The screening engine independently evaluates the OCR boxes. |

Keep this development setup on a trusted local network with synthetic data. Use the [cloud configuration](cloud-app.md) for password-based officer sign-in. Cloudinary uploads still use ordinary delivery URLs. Local evidence access controls cannot protect externally hosted URLs. Location lookup can contact an external geocoding service.

| Component | Cloud configuration | Development configuration |
| --- | --- | --- |
| Web interface | Vercel with same-origin API and photo requests | FastAPI static files |
| API and OCR | One Render worker with embedded RapidOCR | FastAPI and a separate OCR service |
| Evidence | Private MongoDB Atlas records, photos and OCR snapshots | Local files, MongoDB and optional Cloudinary |
| Capture | Six photos selected, up to two per request at 2 MP each | Six photos per upload |
| Experimental YOLO | Disabled | Optional local ONNX models |
