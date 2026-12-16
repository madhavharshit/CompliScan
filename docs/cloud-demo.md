# CompliScan cloud demo

[Sign in](https://compliscan-sih-demo.vercel.app/login) · [Check OCR health](https://compliscan-sih-demo.vercel.app/api/health) · [Check Render readiness](https://compliscan-demo-api.onrender.com/ready)

## What runs where

```mermaid
flowchart LR
    A[Officer or supervisor] -->|HTTPS| V[Vercel static app]
    V -->|API requests and protected files| R[Render Free · FastAPI]
    R --> O[In-process RapidOCR]
    R --> S[Temporary scan history and photos]
    R -->|Optional EAN-13 lookup| F[Open Food Facts]
```

Vercel serves the sign-in page, scanner and supervisor dashboard. It proxies `/api/*` and `/files/*` to Render. The browser uses a bearer token for API calls and an HttpOnly cookie scoped to the evidence path. The server checks access to each inspection. Passwords belong only in Render's Environment settings. Never put them in frontend files, issues or screenshots.

The Render container runs a single API worker and one RapidOCR engine. A single inference pass replaces the separate multi-pass OCR server in this configuration. The engine bounds its longest input side to 736 pixels. Preview copies prepared on the server use up to 896 pixels. Region and stamp reads use crops so the relevant print can occupy more of that input. The full evaluation uses the standard OCR server and its results do not predict the performance of this lighter configuration.

## Demonstration checklist

1. Choose **Officer** and sign in with ID `DEMO`. The owner can retrieve the password from `COMPLISCAN_OFFICER_PASSWORD` on Render.
2. Select **Scan a product** and **Try a sample label**. Enable **Read small print and ink stamps** and choose **Proceed to analysis**.
3. Compare **Summary**, **Findings** and **Evidence**. The [sample label](../sample_images/sample_compliant.png) contains ₹299, 150 ml and 08/2026. These are printed reference values. Check each reading and its source before accepting it.
4. Try the [missing declaration](../sample_images/sample_missing_fields.png) and [conflicting prices](../sample_images/sample_conflicting_mrp.png) in separate inspections. Retakes should show the same product. Check that the previous photos and assessment remain available.
5. Sign out and choose **Supervisor** with ID `SUP001`. Its separate password is in `COMPLISCAN_SUPERVISOR_PASSWORD`. Open the dashboard, review the inspection and inspect its evidence.

Use synthetic labels only. History and login sessions use an in-memory MongoDB substitute. Images and raw OCR snapshots use temporary files. Restarting, redeploying or sleeping can erase them. Only the two demo identities can sign in. Rotate passwords on Render because in-app password edits are temporary. The demo disables GPS collection, Cloudinary, Gemini and experimental YOLO.

## Limits and troubleshooting

| Symptom | What to do |
| --- | --- |
| First sign-in is slow | Wait for the [free service](https://render.com/docs/free) to wake. Readiness should return a true value and OCR health should report reachable. |
| Session expired | Sign in again. After a restart, run the synthetic sample again if history is empty. |
| Photo rejected | Use up to two images per request. Each source file must be at most 10 MiB. The browser prepares copies up to 2 MP for supported formats. The API caps the total request at 12 MiB. Try a smaller JPEG if your browser cannot decode the image. |
| Scanner busy | Only one scan, recapture or preview runs at a time. Wait for completion before retrying. |
| Date missing or disputed | Capture the heading, date and adjacent expiry field in one close-up. Leave uncertain values for review. |
| API works but photos fail | Verify both proxy routes use the same Render origin. Sign in through the Vercel URL and allow the session cookie. |

## Release procedure

The deployed branch is `feature/phase4-smart-camera-barcode`. Both services are released manually. Pushing the branch runs [inspection checks](https://github.com/sawaransh/CompliScan/actions/workflows/screening.yml). It does not publish the new revision.

1. Verify the [test commands](../README.md#verify-a-change) and confirm the exact branch and commit. For a backend change, deploy the root [Dockerfile](../Dockerfile) as a Render Free web service with health check `/ready`. Use a single instance and automatic deployments off. On first setup, generate two distinct random secrets of at least 32 characters each in Render using the environment variable names above.
2. Confirm the new service is ready. From a clean checkout with Python and Git, generate a fresh static directory using the verified origin of your own Render service. The directory must be new.

   ```sh
   python scripts/vercel_demo.py https://compliscan-demo-api.onrender.com dist/demo
   ```

3. Publish only the generated directory to the corresponding Vercel Hobby project as a static site with no build command. It contains the tracked frontend files, one synthetic label and generated [rewrites](https://vercel.com/docs/rewrites). For a frontend-only release, avoid restarting the backend.
4. Open the live URL in a fresh browser. Test sign-in, a sample scan and protected photo access. Sign out and confirm that a new request for the protected image is refused. Recheck both roles after authentication changes.

Keep a known-good deployment available for rollback. A rollback can recover application code. It cannot restore ephemeral records. Before any real pilot, add durable private evidence storage, persistent authenticated accounts, retention controls and independent validation of the screening rules and OCR results.
