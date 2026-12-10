# Project 3 verification — December 10, 2026

Work is isolated in `/private/tmp/kitchen-project-3` with origin `https://github.com/renyinxusheridan/kitchen-project-3.git`. The supplied workspace points to Project 2 (`kitchen-api`), so it was not edited. No Project 2 deployment, environment variable, migration or database write was performed.

## Completed locally

- `npm run build`: JavaScript syntax plus bundled, same-origin barcode decoder and WebAssembly assets; library license files included in generated output.
- `npm test`: **57 passing** unit/API tests (49 existing tests, 8 capture tests). The database-default assertion was updated from Project 2 to Project 3. Existing inventory CRUD, batches, shopping transfers, categories, locations, expiry ordering, matching, and transaction rollback coverage remains.
- `npm run test:e2e`: **14 passing** Chromium tests against the memory-only preview server. No Atlas credentials were loaded. Gemini and Open Food Facts responses were mocked in these browser tests; the real barcode decoder, frontend forms, MediaRecorder, and memory-backed inventory API ran.
- Layout at 320×568, 390×844, 768×1024 and 1280×800: no document horizontal overflow; inventory remains scrollable; Compare retains both independent list windows and category synchronization. Experimental controls are hidden in Compare and accessible after exiting it. All capture buttons have at least 44px touch height. The existing 60px mobile header inset is preserved.
- Actual EAN camera-fixture decoding using bundled ZXing WASM, product detail review, QR rejection, unreadable-code timeout, and release of camera tracks. Numeric lookup supports not-found and manual fallback.
- Photo upload/resize/preview remains visible in review; required unknown quantities/units remain blank; removal, correction, optional blank date/location/category, custom names and units, explicit confirmation, cancellation, Escape, and manual fallback.
- Voice capture uses a synthetic audio MediaStream with the browser’s real MediaRecorder and playback, then mocked multi-item extraction. Review preserves “1 bag containing 8 mandarins” as one bag plus package contents; spoken storage/full date can be corrected.
- Simulated permission denial and late camera/microphone permission after cancellation; cancelled recognition ignores delayed responses; device streams stop after cancellation.
- API quota errors permit retry of the same photo. Server tests cover missing credentials, model capability checks, 401/403/404/429/500 provider responses, invalid/truncated output, unsupported/oversized media, uncertain field blanking, photo expiry/location removal and independent requests without history.
- Repeated submit clicks create once. A real committed memory write with a deliberately lost HTTP response safely retries the same payload/key and creates no duplicate. Durable receipt/inventory writes roll back together on injected receipt failure. Validation errors retain edits.
- Manual create/edit, shopping creation, Compare and Settings browser smoke tests pass. Existing unit/API tests cover deletion and shopping persistence/transfer behavior.

Google’s official documentation confirms API ID `gemini-3.5-flash-lite`, audio/image input, and structured outputs. The signed-in AI Studio Rate Limit page showed Gemini 3.5 Flash Lite with free-tier quota (15 RPM, 250K TPM, 500 RPD) during this session. Quotas can change; no billing setting was enabled or modified. The configured server key still needs to pass model metadata and actual extraction requests.

The real public Open Food Facts v2 lookup also returned HTTP 200 and the expected Nutella / Ferrero / 400 g product details for sample barcode `3017620422003`, without creating stock.

## Credential and device checks still required

At the initial Vercel settings inspection, Project 3 had only `DB_NAME`; no local/environment MongoDB URI or Gemini key was available. Enter `MONGODB_URI`, `DB_NAME=kitchen_project3`, `GEMINI_API_KEY` and `GEMINI_MODEL=gemini-3.5-flash-lite` in **Project 3 → Settings → Environment Variables**, then redeploy. README contains the exact secure setup location. Do not paste secrets into chat or Git.

Real Atlas inventory and shopping checks subsequently passed as recorded below. Gemini photo/voice recognition accuracy is still unverified without active Gemini server settings; fake AI responses do not establish that result. After configuring Gemini, exercise a grocery photo and a short spoken multi-item description. Check “1 bag containing 8 mandarins” versus “8 bags”, missing/ambiguous information, custom units and explicit dates/locations.

Physical iOS/Android camera focus, permission dialogs, microphone capture, Safari MP4/M4A audio acceptance, software keyboards, background interruptions, difficult lighting, labels and accents remain phone tests. These prototypes do not include a controlled user-study result; compare each with manual entry using the same grocery tasks.

## Production checks

The first pushed commit `4bc2db9` received Vercel success for deployment `BHW3LDE9HwcEq3re5u2tP6RqVa15`. Production HTML and capture UI returned HTTP 200. A smoke check found that newly generated, ignored decoder assets were omitted by deployment static-file collection; the follow-up commits the reproducible vendor assets so they are included as source static files.

Production inventory, shopping, category and storage reads returned HTTP 200 with empty collections, showing that the MongoDB connection had become available. The live barcode lookup returned HTTP 200 with Nutella product details. The capture status endpoint still reported Gemini unconfigured at that time. No production stock was changed by those read checks.

The follow-up application commit `5a6a3d3` received Vercel success for deployment `58h4z7FtDr2y1jtXytJnaXebZpqL`. Both `/vendor/barcode.js` and `/vendor/zxing_reader.wasm` then returned HTTP 200 with JavaScript / WebAssembly content types. Live `/api/captures/status` still returned `configured: false` and `model: null`.

Disposable, uniquely named production checks in Project 3 passed inventory creation, fresh-read persistence, editing to 2.5 with a custom unit/package contents/full expiry date, and concurrent/repeated idempotent saves returning one identity. Shopping creation, picked-up persistence and unchecking also passed. Both disposable visible records were deleted by their returned IDs; unrelated records were not touched. Durable capture receipts intentionally remain as part of normal duplicate-save protection. No test writes went to Project 2.

The final documentation-only commit records these results. Deployment success and the final live URL are also reported in the task response. The remaining blockers are Gemini server configuration/actual recognition checks and physical-phone verification.
