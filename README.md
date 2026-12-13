# Kitchen Project 3 — kitchen and shopping

Project 3 repository: **https://github.com/renyinxusheridan/kitchen-project-3**

Project 3 website: **https://kitchen-project-3.vercel.app**

My Kitchen and Shopping List share one floating **+** button with four equally visible actions: **Add manually**, **Scan barcode**, **Add from photo** and **Add by voice**. All methods use the view they were opened from. Capture review adds stock in My Kitchen, or an unpicked planned purchase in Shopping List; the existing checkmark and purchase-confirmation flow moves bought items into stock. Compare and Settings remain available. Leave Compare to use the Add menu.

The Project 3 web app uses a light grey background, white cards and deep blue primary controls. This replaces the earlier beige/orange theme; Figma documentation is separate. The compact header and full-height list panels use the dynamic viewport, with safe-area space and internal end padding for the floating button. Dialogs follow the visual viewport when a keyboard opens.

The Add menu supports Escape, normal Tab navigation, arrow keys, Home and End, and returns focus to Add on dismissal. Animations use transform/opacity and respect reduced motion. Opening the menu or choosing a capture method does not request device access: camera/recording starts only with its explicit control.

Entry sheets separate the destination, main task, review, alternatives and footer. The primary action follows the current step; Cancel stays neutral. Retry appears only after a capture exists or a recoverable failure. Capture recovery offers Retry, Switch input method and Enter manually. Switching keeps existing draft fields and confirmed matches; new results append for review. Manual recovery edits the same drafts. Replacing reviewed drafts or closing edited drafts asks before discarding. Uncertain saves retain their original payload/key and must be retried before switching, to prevent duplicate writes. No-barcode availability and missing Open Food Facts coverage have distinct explanations.

**Project 2 must remain unchanged:** repository `renyinxusheridan/kitchen-api`, site `kitchen-api-ten.vercel.app`, database `kitchen_app`. Check `pwd` and `git remote -v` before editing or deploying. Project 3 defaults to `kitchen_project3` and refuses `DB_NAME=kitchen_app`. Its connection explicitly selects the database, overriding any database path in the connection URI. Nothing copies or migrates Project 2 data.

## Secure setup

Use Node 24 or 26, MongoDB Atlas (transactions require a replica set), and the Gemini Developer API. No account system has been added; this remains a shared kitchen.

```sh
npm ci
cp .env.example .env
# Enter credentials privately in .env, never in source files or Git.
npm run build
npm start
```

Set these variables in the ignored **Project 3 checkout’s `.env`**, or in **[Vercel → kitchen-project-3 → Settings → Environment Variables](https://vercel.com/renyin-xu-sheridan/kitchen-project-3/settings/environment-variables)**. Choose Production and the preview/development environments you intend to use, save, then redeploy. Never put secrets in browser JavaScript, a `PUBLIC_` variable, a prompt, or a commit.

| Variable | Value / purpose |
| --- | --- |
| `MONGODB_URI` | Private Atlas connection string from Atlas → Connect → Drivers. Use a database user authorized for `kitchen_project3`; URL-encode credential characters. |
| `DB_NAME` | **`kitchen_project3`**, separate from Project 2. |
| `GEMINI_API_KEY` | Private API key from your intended AI Studio project, server only. |
| `GEMINI_MODEL` | **`gemini-3.5-flash-lite`**. No default model or automatic fallback is used. |
| `PORT` | Optional local port; defaults to `3000`. |

Google’s [model documentation](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) identifies `gemini-3.5-flash-lite` as the stable model with image/audio input and structured text output. On December 10, 2026, the user’s AI Studio Rate Limit page also listed Gemini 3.5 Flash Lite on the free tier with nonzero quota. This does not replace a successful request with the configured key. Before extracting, the server gets model metadata with that key and requires `generateContent`; the successful check is cached for five minutes. It never silently substitutes models or enables billing. Keep the intended AI Studio project on the free tier if you require no charges; API code cannot change a project’s billing tier.

For a fresh Project 3 database, optional category/location seeding uses the existing explicit migrations. Review each preview first; use these only with `DB_NAME=kitchen_project3`:

```sh
npm run migrate:categories
npm run migrate:categories -- --apply
npm run migrate:workflow
npm run migrate:workflow -- --apply
```

Empty databases also work with Uncategorized / Unassigned, and categories/locations can be created in Settings. Deployment never runs a migration or copies existing records. Do not reuse Project 2’s deployment linkage, `.vercel/`, `.netlify/` or local `.env` file.

## Capture and review

- **Scan barcode:** rear camera → local `barcode-detector` / ZXing WebAssembly decoding → server Open Food Facts lookup → editable draft. The implementation follows the requested [barcode reference](https://github.com/ixd-system-design/barcode). Name, brand, package size, image, ingredients and reported allergens are available under Product & lookup details. A detected number remains in the field after failure; Retry lookup reuses it without rescanning. Not found (HTTP 404 / OFF status 0), network errors, timeouts, rate limits and provider/server or malformed-response errors have distinct codes/messages. Transient failures get at most one retry with a short delay; 429 respects Retry-After instead. Successful lookups are cached for five minutes in a warm process and identical in-flight lookups are coalesced. Lookup details contain a request ID and upstream status; credential-safe structured logs use the same ID with outcome, latency and attempt count, never raw provider bodies or media. Product quantity is package-size information, not the number purchased; count and inventory unit remain blank for review. Numeric food barcodes of 8–14 digits, including store-specific Code 128 values, are sent unchanged; QR, unreadable codes, missing products and network failures offer retry/manual entry. Camera frames stay in the browser; only the code is sent to the lookup service. The decoder/WASM are built into same-origin `/vendor/` assets, with no runtime decoder CDN dependency.
- **Add from photo:** take or upload JPEG/PNG/WebP → local resize to at most 1600px → preview → explicitly propose items with Gemini → review with photo still visible. Extracts only clear names, visible counts and printed package contents. Uncertain fields stay blank and are flagged. AI cannot set photo expiry, storage or category: the server clears them. No hidden quantities or food-based expiry guesses.
- **Add by voice:** record at most 30 seconds → listen → explicitly propose items with Gemini → multiple editable drafts. Preserves captured wording, units and package contents. The structured draft has a separate editable `contentsCount`: “a bag of apples that has a total of 12 in it” is apples / quantity 1 / unit bag / contents count 12. Articles “a” and “an” count as an explicitly stated singular package. Contents count never becomes the number of packages; on confirmation it is stored as a readable `contains 12` label in the existing stock `packageSize` field, alongside any explicit weight/volume. “1 bag containing 8 mandarins” is one bag with contents in the package-size field; “8 bags” is eight bags. Only explicitly spoken locations and unambiguous full calendar dates can populate optional fields. Relative or ambiguous dates remain blank for correction. Saved location/category names match case-insensitively after trimming/collapsing whitespace. References are refreshed before review; nothing is automatically created. An unmatched spoken location shows a clear suggestion to choose a saved location or add it in Settings. “Put both in the fridge” applies to both clearly referenced items; ambiguous pronouns stay unresolved. A date specific to one item is not copied to the other.

All methods use **one compact shared review**. Names, quantities, units, locations, dates and identified contents counts are primary fields; category/package size are under More details. Raw wording, recordings and technical/source details start collapsed. Photo thumbnails remain visible. Native date controls use explicit shrinkable sizing and appearance rules to fit iPhone Safari cards. The normal inventory validation applies: name/positive quantity/unit required; category/location/date/package size optional. No AI-only required fields or inferred defaults. Remove wrong drafts, cancel, or choose manual entry. Nothing is saved until **Confirm and save to My Kitchen**. Each successful capture row uses `POST /api/captures/save`, the existing ingredient validation, and the same batch-append helper as shopping purchases, then disappears from review. Manual `POST /api/ingredients` remains the testing baseline. Other rows remain for correction/retry.

Repeated clicks are locked in the UI. Each confirmed row sends a UUID `Idempotency-Key`; a durable `capture_receipts` entry and inventory creation commit in the same transaction. The chosen match/new-item decision and alias opt-in are part of the saved fingerprint. Retries of the same key/payload return the saved record; changed payloads with a completed key are rejected. A lost/uncertain response keeps that payload frozen for safe retry; a definite validation error allows correction. Keys are for a single review session, so after reloading check My Kitchen before deliberately starting another capture of the same groceries. Each new capture is independent and creates no chat session/history.

Camera/microphone access requires HTTPS or localhost and explicit browser permission. Denial, missing/busy hardware and unsupported recording offer recovery. Cancel, Escape, retry, backgrounding or navigation stops active tracks; a late permission result is stopped rather than reopening capture. Cancel aborts pending recognition requests. A request already sent to Google can still consume quota after cancellation. Saving locks cancellation until its result is known.

Recognition photo/audio are transient browser previews and independent server requests to Gemini; the app does not persist raw recognition media or include keys/provider error bodies in logs. Optional item display photos are attached separately and persisted as described below. Saved stock and receipts contain confirmed grocery data. Each media payload is capped at 3 MB, below Vercel’s function request limit after base64 encoding. The server times out lookup/AI requests and handles quotas, unavailable keys/models, malformed AI output and provider outages with retry/manual fallback. Recognition quality still requires testing with representative groceries, labels, lighting, accents and devices.

## Match existing items in capture review

Every Barcode, Photo or Voice draft is checked against the entire inventory, including items outside the current category filter. Exact/conservative singular-plural names and previously confirmed aliases reuse `matching.js`; conservative word containment also suggests qualifier differences such as coconut water / organic coconut water and mushrooms / named mushroom types. Suggestions are not an assertion that the foods are equivalent.

For possible matches, **Is this an existing item?** shows the saved name and stock/category/package/unit/location/expiry details. Select a candidate when there are several, then choose **Use existing item** or **Keep as new item**. Even an exact name or remembered alias requires this choice. The expandable full inventory selector covers custom names, brands and synonyms that the conservative suggestions miss. No-match drafts can be confirmed as genuinely new without an extra match-choice click. If inventory checking fails, retry it or explicitly choose Keep as new item; the app does not silently assume a match.

Choosing an existing item keeps its ID, user-defined name, category and every older batch. Captured/new purchase name, quantity, custom unit, package contents, storage and expiry remain editable; the original saved identity is not renamed by this review. Changing the draft name resets the choice and rechecks it without erasing other edits. The matched identity's category is kept, and the category control is disabled to make that behavior clear. The new purchase appends its own stock batch with its own unit, location and date. API totals combine only exactly matching unit/package-size labels; the stock-card display additionally normalizes known unit capitalization and singular/plural forms. Separate batches and expiry dates remain intact. No unit conversion or copying of older expiry/storage occurs.

**Remember this alternative name as a suggestion** is an optional, unchecked choice after selecting an existing item. Capture aliases are stored in the existing `ingredient_aliases` collection with `suggestOnly: true`: future captures still ask, and the shopping matcher treats them as a choice rather than an automatic destination. Recognized broad names such as mushrooms are not learned as aliases for one variety. Existing ingredient names and aliases for other live targets cannot be silently reassigned. The app never bulk-merges, deletes or renames already-saved duplicates.

Match checking is read-only (`POST /api/captures/matches` with `{ names: [...] }`, up to 30 names). Saving rechecks the current inventory within the existing matching transaction lock. A no-match review that becomes stale, or a selected item that disappears, returns 409 for a fresh choice while keeping the draft. The stock append, optional alias and durable capture receipt commit atomically. Each row's UUID `Idempotency-Key` also protects concurrent clicks and lost-response retries. A saved receipt remains authoritative even after later stock deletion. These routes require MongoDB but do not send names to Gemini or charge an AI request.

Limits: suggestions use conservative words, not semantic translation or spelling correction; use the full inventory picker when needed. Manual Add reuses the existing inventory and shopping editors; edited drafts ask before closing. Existing duplicates need a separate deliberate cleanup task. Physical phone checks remain distinct from WebKit viewport tests.

## Build, test and deploy

```sh
npm run build
npm test
npx playwright install chromium webkit
npm run test:e2e
```

`npm run build` checks application syntax and bundles the pinned barcode decoder plus WASM and license notices into committed `public/vendor/`. The generated decoder files are committed so the Express preset’s static-file collection includes them reliably. Regenerate them with `npm run build` whenever the decoder dependency changes. `vercel.json` also requests `npm run build`. Static assets come from `public/`; `app.js` exports the Express handler with the original relative `/api` routes.

`npm run preview:workflow` opens an isolated in-memory kitchen on **http://localhost:3230/** (viewport review at `/__review`). It never reads `.env` or connects to Atlas. Browser tests use this server, generated camera/audio fixtures, mocked recognition responses, and real memory-backed inventory transactions. Fixture endpoints exist only in that preview process. The preview’s real capture routes require credentials for real Gemini/OFF calls; automated tests intercept those calls.

`verify:api` is read-only against the configured database. `verify:workflow` / `verify:categories` use uniquely named disposable databases, never `kitchen_app` or production data, and remove only those disposable databases. They need private Atlas credentials. No real database verification should be claimed from memory tests alone.

Push only to `renyinxusheridan/kitchen-project-3`, branch `main`. Keep `[skip netlify]` in release commits to avoid the legacy Netlify workflow. Verify Vercel’s deployment **source SHA matches the pushed commit**, status is Ready, then smoke-check the production URL. Environment changes require a new deployment. Credentials and deployment metadata stay ignored.

## My Kitchen and Compare

My Kitchen and Shopping List are separate full-width views. The active tab is remembered in this browser. Compare stacks panels on phones with a 20px gap and independent list scrolling; panels sit side by side from 700px. Headers and rounded boundaries stay visible.

Outside Compare, filters are independent. Entering Compare copies the active view's category to both panels. Changing either category selector immediately updates both lists using a shared Compare value, including All categories and Uncategorized. Exiting restores the separate view filters. Deleted categories reset affected filters to All categories.

Stock is sorted by the earliest dated batch with remaining quantity, ascending (expired first); undated stock follows. This ordering applies to All categories, individual categories, combined API filters, and Compare. Expiry badges use the user's **local calendar day**, rather than elapsed 24-hour intervals: today and 1–3 days away are amber, past dates are red, with readable text. Card badges count affected stock, for example “1 batch expired”, rather than marking the whole identity expired. Exact dates and relative expiry messages appear within the affected batch. Undated stock stays undated. Indicators refresh at the next local midnight and on focus/visibility return; there is no seconds-based timer.

Cards show the name once and a labelled summary such as **Stock: 1 box + 1 bag** or **Stock: 3 boxes**. Known unit capitalization and singular/plural variants are normalized for display only. Different units and different explicit package-size labels stay separate; there are no package-size assumptions or unit conversions. Stored quantities/units remain unchanged. Cards retain Add to list and a More actions menu. **View 2 batches** expands into numbered batches with quantity, unit, storage, exact expiry date, Edit batch and Remove batch. The ingredient editor chooses the appropriate batch when multiple batches exist. Removing one batch never removes other batches or the ingredient identity. Whole-ingredient deletion still uses a named confirmation.

## Optional item display photos

My Kitchen, Shopping List and Compare reserve the same square thumbnail space with or without a photo: 64 px on the narrowest phones, 68 px normally and 72 px on wider screens. Photos use a rounded, consistent crop. Missing/unavailable images show a neutral image icon and **Add photo**. Shopping checkmarks stay separate with at least 44 px touch targets.

Use the thumbnail to view/edit a photo, or **Item photo (optional)** in manual add/edit and capture-review More details. Choose or take a JPEG/PNG/WebP, preview it, then save; replace/remove are explicit actions. Attaching a photo is never required. Display photos belong to the item, shared by all batches. Confirmed linked shopping plans share that inventory photo; unlinked plans own their photo. Purchase transfer carries an unlinked plan’s photo to new/photo-less inventory without replacing an existing inventory photo. Recognition source photos and product-lookup images are never automatically assigned to detected items.

The browser resizes display photos to at most 640 px and compresses them to JPEG at most 72 KB before saving. MongoDB `item_photos` stores the binary image separately from item/batch/receipt documents; items hold optional `photoVersion` metadata. This survives refresh and serverless deployment without local files or temporary preview URLs. No new environment variable or migration is needed. Photo writes/removal and item changes commit together in the existing transactions; failed replacement preserves the previous saved image. `PATCH /api/ingredients/:id/photo` and `PATCH /api/shopping-items/:id/photo` edit photos without modifying stock. Versioned `GET /api/item-photos/:id?v=<sha256>` returns JPEG bytes. Add/edit/capture endpoints accept optional `photo: {mimeType: "image/jpeg", data: "<base64>"}` or `photo: null` for removal; omitted photo preserves the saved image.

## Shopping checklist and one purchase review

Add unplanned items with the floating + menu; edit planned quantities with the quick action; use More actions for full editing/removal. Removing a shopping item never changes inventory. Checking a box means **Picked up**, not recorded stock. It persists through the API and can be unchecked until recording succeeds. Picked-up and recorded cards look different; recorded boxes are checked and disabled.

**To My Kitchen (N)** always counts every picked-up, unrecorded item across all categories, including hidden items. One review sheet includes them all; unpicked items remain on the list. Purchased quantities/units and available package-size details start from the plan and can differ from it. Each row shows a short match summary and optional Details & match controls. Storage for all items can be applied with one action. Expiry always starts blank for a new purchase, including purchases into an existing ingredient. Unassigned storage is valid.

Matching is rechecked against current inventory in this order:

1. Existing valid ingredientId.
2. Previously confirmed alias.
3. Unique exact match after case/whitespace normalization.
4. Unique conservative singular/plural match using an explicit food-word vocabulary (for example Egg/Eggs).

Display names are preserved; normalization is only for matching. The app never strips arbitrary final letters, translates names, or merges merely similar foods. Missing old links are rechecked rather than treated as permanent failures. Ambiguous matches require choosing a suggested record or Keep separate. Details also permits explicitly choosing any existing ingredient. Explicitly confirmed names can be remembered as shared MongoDB aliases; the checkbox is visible when confirming a match. Unknown plurals outside the conservative vocabulary remain separate until explicitly matched.

New items default to their shopping category and available shopping/last-used storage. Existing matches initially use their inventory category/location. Existing ingredient categories are preserved on recording. Every purchase appends a new batch, retaining older stock. Optional package-size details distinguish known sizes such as 500 g and 1 kg; no size is inferred. API quantities are summarized **only for exactly matching unit strings and package-size labels**. The card display also groups known singular/plural and capitalization variants of the same unit; incompatible units/package sizes remain separately labelled. There is no unit conversion and no automatic copying of an older expiry date.

One confirmation saves the review. Each item is an independent MongoDB transaction: inventory/batch save, optional alias confirmation, a durable purchase receipt, and removal from Shopping List commit together. Only successful items disappear; failed items keep their values and error feedback for retry. If list removal or receipt saving fails, the inventory write rolls back too. Both lists and counts refresh after transfer, and a brief message confirms success.

`purchase_receipts` uses the original shopping item's ID as its unique `_id` and retains the completed plan and actual purchase details. Receipts remain available even after the shopping row or purchased stock is removed. Double-clicks, concurrent requests, lost responses and refresh/retry therefore cannot add that purchase again. The individual purchase endpoint uses the same transaction and returns `removed: true` plus the saved plan snapshot for compatibility. Existing historical completed entries are preserved; retrying one archives its receipt and removes it without adding stock again. Concurrent automatic matching is serialized so two fresh purchases do not accidentally create duplicate identities.

## Settings

Units, Categories and Storage locations are equal deep blue headings in the same scrollable sheet/dialog, with the Settings header and close button visible. Categories and locations use the same inline rename/delete pattern, with feedback beside the relevant record. Drafts in other sections remain intact. Escape cancels a focused inline rename/confirmation before closing the dialog, and focus returns to the appropriate row or Settings trigger.

Units include pieces, bags, packs, bottles, cartons, bunches, g, kg, mL and L, plus reusable custom units. An explicit default wins for new entries, otherwise the last-used unit, otherwise pieces. Legacy units remain available while editing. Removing a unit preference never edits saved stock.

Category names and storage names are trimmed, must have 1–100 characters and are unique regardless of capitalization. Built-in Uncategorized (`categoryId: null`) and Unassigned (`storageId: null`) cannot be edited/deleted. Renaming updates the displayed name without rewriting item assignments. Deletion previews the name and usage; confirmation rechecks usage inside a transaction, clears references and removes only the category/location. A stale preview returns 409 for fresh review. Assignment writes serialize against reference deletion to prevent broken references.

## Data model and migration

Existing collections/routes remain. `ingredients` keeps the same `_id` and display name and now has authoritative `batches`:

```js
{
  _id, name, categoryId,
  batches: [{ _id, quantity, unit, packageSize, storageId, expiryDate,
              sourceShoppingItemId, purchasedAt }],
  stockVersion: 1
}
```

The original migrated batch retains its original quantity, exact unit, expiry and location. Purchase-only fields are optional on older batches. Existing legacy fields remain saved for preservation, but once batches exist, stock reads/edits use the batches. API responses add `totals`, the earliest remaining `expiryDate`, and readable location/category names. Top-level quantity/unit/packageSize are a compatibility projection for the earliest batch's unit and package size; use `totals`/`batches` for all units. Empty identities report no stock and no invented expiry.

`shopping_items` adds `pickedUp` separately from the existing completion status. Recording stores the actual purchase and batch ID while preserving the planned quantity/unit. `storage_locations` stores stable `_id`, name, case-insensitive nameKey and revision. `ingredient_aliases` maps normalized confirmed names to ingredient IDs. `_workflow_locks` serializes automatic identity matching; it is not a user record.

The migration defaults to a **read-only preview**:

```sh
npm run migrate:workflow
```

For an explicitly chosen development/production database, after reviewing/backup, apply with:

```sh
npm run migrate:workflow -- --apply
```

Use the existing `migrate:categories` for an older checkout that has not yet migrated category references. Run migrations before using the new UI against that database. No migration runs automatically on startup or deployment.

The workflow migration seeds Fridge, Freezer and Pantry without duplicate names, preserves existing assignments (including hand-entered legacy locations), adds one original batch per legacy ingredient and adds false pickedUp only where missing. It never replaces a document, deletes food, changes original quantities/dates, or changes purchase status. Existing batches/references are not overwritten. The transaction and migration marker make reruns safe and prevent deleted seeded locations from being resurrected. Legacy records remain readable as virtual original batches during transition; an inventory edit/purchase materializes batches for that identity.

## API

All paths use the existing relative `/api` convention. IDs are MongoDB ObjectId strings; categoryId/storageId accept null fallbacks. Mutations validate server-side. Inventory APIs are shared and uncached; barcode lookups have a short-lived provider cache. Inventory APIs accept up to 128 KB of JSON. Capture JSON accepts up to 4,300 KB, with decoded media capped at 3 MB. Errors hide credentials and provider internals.

| Method and path | Behavior |
| --- | --- |
| `GET /api/ingredients` | All inventory with batches/totals, sorted by earliest remaining expiry |
| `GET /api/ingredients?categoryId=:id&name=eggs&storageId=:id` | Combined server-side filters; `null` selects a fallback |
| `POST /api/ingredients` | Name, positive quantity, unit, optional categoryId/storageId/expiryDate/packageSize; creates identity + batch |
| `PUT /api/ingredients/:id` | Edits identity name/category and one batch; `batchId` required when multiple batches exist |
| `DELETE /api/ingredients/:id/batches/:batchId` | Removes only that stock batch; returns refreshed ingredient |
| `DELETE /api/ingredients/:id` | Deletes only that whole identity, with UI confirmation |
| `GET /api/shopping-items?categoryId=:id` | Planned/recorded items and a global pickedUpCount |
| `GET /api/shopping-items?ingredientId=:id` | Unrecorded linked/normalized matching items for duplicate prevention |
| `POST /api/shopping-items` | Name, plannedQuantity, unit, optional categoryId/storageId/ingredientId/packageSize |
| `PUT /api/shopping-items/:id` | Edits the plan; preserves completion, picking and omitted reference fields |
| `PATCH /api/shopping-items/:id/picked-up` | `{ pickedUp: true/false }`; completed items cannot be unchecked |
| `DELETE /api/shopping-items/:id` | Removes the plan only, leaving inventory intact |
| `GET /api/shopping-items/review` | All picked-up/unrecorded rows and current match candidates, ignoring category filters |
| `POST /api/shopping-items/transfer` | `{ items: [...] }`; at most 100 unique rows, saves stock/receipt and removes each successful shopping item atomically |
| `GET/POST /api/categories` | List/create shared categories |
| `GET/PUT/DELETE /api/categories/:id` | Usage preview/rename/confirmed transactional deletion |
| `GET/POST /api/storage-locations` | List/create shared storage locations |
| `GET/PUT/DELETE /api/storage-locations/:id` | Usage preview/rename/confirmed transactional deletion |

Transfer rows contain shoppingItemId, actual quantity/unit, storageId, optional categoryId/expiryDate/packageSize, and `matchMode`: `auto`, `selected` (with matchId and optional rememberAlias), or `separate`. The UI chunks large reviews into 25-row requests under one confirmation. Results identify successes, alreadyCompleted retries, and failures; HTTP 200 can contain a partial failure, so inspect each result.

Legacy `category=protein/grains/fruits_vegetables/other` and `storage=fridge/freezer/pantry` are accepted as aliases. The former `POST /api/shopping-items/:id/purchase` remains available for older clients using destination new/existing; it now appends a batch rather than replacing an older expiry/location. New UI purchases use bulk review and never require a destination dropdown.

## Verification status for Project 3

Completed checks are recorded after the implementation in `VERIFICATION.md`. The older Project 2 verification and production-migration claims do not apply to Project 3. Real Atlas persistence and Gemini extraction require configured credentials; physical-phone cameras, microphone permissions, keyboards and recognition accuracy require device testing. Use the same grocery tasks for manual, barcode, photo and voice; record completion time, corrections, failures and participant preference separately for each prototype.

### Voice parsing diagnostics

For development verification, an explicit `includeDiagnostics: true` on a capture extraction request returns `diagnostics.proposals` (the model’s grocery fields before sanitizing), alongside `items` (the sanitized drafts) and the recording’s `transcript`. The normal UI does not request these diagnostics. They contain only that request’s grocery output, never API keys, system instructions or media, and are not logged or persisted. This lets tests distinguish model omissions/uncertainty from parser blanking without disabling the rule that uncertain fields stay blank.

If the browser installer stalls on a development host, `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` can point the Chromium project to an already installed matching test browser; it is optional and has no production effect.

The browser projects are `chromium` and `webkit-iphone`; the latter runs the iPhone review/date regression at 320, 390 and 430 pixels. Playwright is pinned to 1.59.0, verified with the macOS 14 WebKit build. A newer driver failed before page setup against that frozen browser (`PushAPIEnabled`); the pinned runner avoids this tooling mismatch. These automated checks are separate from physical iPhone testing.


## UI update verification — December 12, 2026

The UI update is published to Project 3’s GitHub `main` branch and live at **https://kitchen-project-3.vercel.app/**. The latest refinement uses grey/white/deep blue, structured entry sheets and shared inline validation for required details. The floating +/X icon stays centered. Project 2 is unchanged. See the latest section in `VERIFICATION.md` for local and production validation and remaining physical iPhone checks.

`npm run test:e2e` now includes the Add-menu journeys in Chromium and iPhone-sized WebKit. For an already installed custom browser build, the runner accepts optional `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` and `PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH` paths. Tests use the memory-only fixture server and mocked extraction/product lookup responses. Chromium voice tests run the real MediaRecorder with a synthetic audio stream; the frozen macOS WebKit runner uses a recorder adapter to avoid its native permission prompt.


## Required details and entry-sheet hierarchy

Manual and recognition review share `public/form-validation.js`: name (trimmed, at most 100 characters), quantity (finite and greater than zero), and unit (trimmed, at most 40 characters). Existing server validation stays authoritative. Recognition immediately highlights missing required details with red borders, pale red backgrounds, visible Required labels, field-specific messages and `aria-invalid`/`aria-describedby`. Review summaries identify affected items. Errors clear as fields become valid; optional blanks remain neutral. Manual validation starts after interaction or a save attempt. Invalid saves retain every draft, reveal/focus the first invalid field, and send no writes.

Barcode separates camera capture from “Enter barcode number instead.” Photo and Voice move from capture to preview, Identify items and review. Other ways to add contains secondary recovery/method controls. A fixed footer sits outside the scroll area so its primary action and Cancel do not cover fields. Manual create flows can switch methods while carrying their fields into review; existing-record edits stay in their original editor.
