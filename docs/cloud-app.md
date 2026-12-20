# Running CompliScan in the cloud

[Sign in on Vercel](https://compliscan-app.vercel.app/login) · [Direct Render sign-in](https://compliscan-api.onrender.com/login) · [Release checks](https://github.com/sawaransh/CompliScan/actions/workflows/screening.yml)

## Accounts

Select the role on the login page. Each account needs an ID and a password. A fresh cloud database starts with supervisor `SUP001` and officer `OFF001`. The service owner supplies separate initial passwords in Render. Never share them in a repository, report, issue or screenshot.

- Supervisors can change their password under **Settings**. This signs out their existing sessions.
- Under **Team Management**, add an officer with a unique ID and password. To reset a password, edit the officer. An empty reset field keeps the existing password. Password changes and suspension revoke officer sessions.
- Use two different single-line passwords of 8 to 256 characters at setup. Choose long, unique passphrases. The two Render settings initialize fresh accounts. Editing them alone does not reset existing accounts. Keep the supervisor password in a password manager. There is no email recovery flow.
- Suspending an officer retains the account ID and inspection records. The officer's name alone cannot grant access.

### Private administration

The installation supports one administrator. The service owner configures the private ID and initial password in Render. Use the supervisor sign-in form. The server verifies the credentials and determines access. The private ID stays out of the account directory and inspection attribution.

- Open **Accounts → New account**, select **Officer** or **Supervisor**, then assign a name, unique ID and password. IDs are saved in uppercase. Give the account holder their role and credentials privately.
- Search accounts by name or ID. Password resets and suspension invalidate prior sessions. Reactivation keeps the same ID and inspection history. Existing passwords cannot be viewed.
- Choose **Open inspection desk** to work as an officer. The administrator can return through **Administrator dashboard** in Quick access.
- Use **Settings** to change the administrator password. The initial Render password only provisions the account once. Store the current password privately.

## Storage and privacy

The Docker image runs FastAPI and RapidOCR together. Render's local disk holds temporary work files. MongoDB Atlas holds the accounts, sessions, inspections, follow-ups, photo copies, annotations and compressed OCR snapshots. Every initial inspection and recapture uses a MongoDB transaction with majority write concern. An unsuccessful write never silently falls back to temporary history. If acknowledgement fails, reopen **History** before resubmitting.

Officers can select up to six photos together. The browser sends them in order, at most two per request, reducing larger photos to at most 2 MP. Each group commits separately. The next group uses the inspection ID and revision returned by the previous save. Later groups appear in the recapture audit. A single inspection can accumulate up to twelve photos. If a group is rejected, review the remaining selection before continuing. If a response is lost, reopen History to check what was saved. The browser never automatically replays an upload.

The server normalizes images before storage. Keep the camera originals separately if you need full resolution or the original file bytes. The application checks saved file hashes on retrieval. Authorized officers, assigned reviewers and supervisors can access relevant evidence through authenticated routes.

The cloud configuration disables GPS capture, Cloudinary, Gemini and the optional YOLO model. If enabled by the officer, catalogue lookup can send a product barcode to Open Food Facts. OCR runs on Render.

The officer page loads its PDF exporter from the app's own origin. The file in `static/vendor` comes from `dist/jspdf.umd.min.js` in the [jsPDF 4.2.1 npm package](https://www.npmjs.com/package/jspdf/v/4.2.1). It retains the license notices. Only trailing whitespace and the optional source map reference were removed. When upgrading, update the versioned script path in `static/index.html` and test report export with third-party requests blocked.

## Configure the services

1. Create a dedicated free Atlas M0 cluster. Grant a database user only `readWrite` on the application database, scoped to that cluster. Add the [Render service's outbound IP ranges](https://render.com/docs/outbound-ip-addresses) to the project access list. These ranges are shared within the region. Never grant unrestricted internet access.
2. Deploy the [Dockerfile](../Dockerfile) as a single free Render web service with health path `/ready`. Set the following in [Render's environment settings](https://render.com/docs/configure-environment-variables). The hosted service tracks `master` with automatic deployment off. Manually deploy the tested commit after release checks pass.

   | Variable | Purpose |
   | --- | --- |
   | `MONGODB_URI` | Private Atlas SRV connection string with TLS and the database user's credentials |
   | `MONGODB_DB_NAME` | Database covered by the user's role |
   | `COMPLISCAN_SUPERVISOR_PASSWORD` | Initial supervisor secret, 8–256 characters |
   | `COMPLISCAN_OFFICER_PASSWORD` | Different initial officer secret, 8–256 characters |
   | `COMPLISCAN_ADMIN_ID` | Private administrator login, 8–48 ASCII characters including a period and no whitespace |
   | `COMPLISCAN_ADMIN_PASSWORD` | Independent initial administrator passphrase, 8–256 characters |

   Set both administrator variables together to enable private administration. Leave both unset on installations without an administrator.

   For account recovery only, the service owner can set both passwords and a fresh UUID in `COMPLISCAN_PASSWORD_ROTATION_ID` in the same release. This resets only the two initial accounts and revokes their sessions in one transaction. Reusing a processed UUID has no effect, even after an in-app password change. Leave this setting unset for normal deployments.

3. Confirm that `/ready` returns HTTP 200. It checks both the embedded OCR engine and database connectivity. For startup failures, check the Atlas network list, cluster status, database name, user role and Render environment keys.
4. Generate a fresh frontend directory using the production origin. Deploy only the generated directory to Vercel as a static site, without server secrets.

   ```sh
   python scripts/vercel_app.py dist/cloud
   ```

   The default origin is `https://compliscan-api.onrender.com`. To build for a different Render instance, pass its HTTPS origin before the output directory. Verify the generated rewrites for `/api`, `/files` and `/ready` point to the same service. On sign-in, the page retries `GET /ready` for up to 85 seconds after a temporary failure. It reuses a successful check for one minute. **Try again** restarts the check. The app never automatically resends passwords or report submissions.

5. Verify that both hosts serve the public homepage at `/` and direct sign-in at `/login`. The homepage illustration works while the API is asleep. Check login, capture, reopening an inspection after a restart, supervisor access and logout against a separate test database. Release the frontend and backend together. If verification fails, restore the previous compatible Render deployment and Vercel build, then check readiness and access again. Never point a development instance at the cloud database.

## Before a presentation

Open [Sign in](https://compliscan-app.vercel.app/login) about two minutes before you start. Wait for **Inspection service ready**. The public tour can run while the inspection service is asleep. Both sites use the same backend.

If a submission is unconfirmed, open **History** and check the latest status before trying again. The server may have saved a report even if its response was interrupted.

## Free service limits

[Render Free](https://render.com/docs/free) sleeps after 15 minutes of inactivity. The first request may be slow. [Atlas Free](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) has 0.5 GB of space and can pause after 30 days without connections. Photos can fill that allowance quickly. Monitor storage in Atlas. When space runs out, writes can fail. CompliScan does not automatically delete old cases.

Atlas M0 does not include managed backups. Arrange encrypted, access-controlled exports of the whole database, including the evidence collection. Use a quiet period for a consistent export, restore to a separate database and verify that a saved inspection and both photo versions open. Database persistence alone does not guarantee recovery or continuous availability.

## Test storage

Use a dedicated, disposable MongoDB replica set listening on loopback. Set `COMPLISCAN_TEST_MONGO_PORT` to its port. The tests generate a random database name and remove only that database. They never use the configured cloud URI.

```sh
python -m unittest discover -s tests -p test_persistent_cloud.py -v
```

The [CI workflow](../.github/workflows/screening.yml) starts its own replica. It checks restart recovery, access control, session revocation, append-only recapture, failed-write rollback and integrity checks.
