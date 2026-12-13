# Project 3 verification — December 10, 2026

Project 3 is deployed at **https://kitchen-project-3.vercel.app**. Its MongoDB connection and Gemini settings are active. Verification used the separate checkout `/private/tmp/kitchen-project-3`, origin `https://github.com/renyinxusheridan/kitchen-project-3.git`. The supplied Project 2 checkout was not edited; no Project 2 deployment, environment variable, migration or database write was performed.

## Automated local checks

- `npm run build` passes syntax checking and bundles the pinned barcode decoder/WASM. Generated decoder assets and license notices are committed so Vercel’s Express static-file collection includes them reliably.
- `npm test`: **70 passing** unit/API tests (including matching, alias safety and batch/receipt rollback). Existing inventory CRUD, batches, shopping transfers, categories, locations, expiry ordering, matching and transaction rollback remain covered. The database-default assertion now expects Project 3.
- `npm run test:e2e`: **29 passing** browser tests (27 Chromium and 2 WebKit) against the memory-only preview server. No Atlas credentials were loaded by this fixture server. Browser tests mock recognition responses while running the real decoder, forms, MediaRecorder and memory-backed inventory API.
- Layout at 320×568, 390×844, 768×1024 and 1280×800 has no document horizontal overflow. Inventory and Compare lists remain independently scrollable; Compare category synchronization works. Input methods appear after leaving Compare. Capture buttons meet the existing 44px minimum touch height. The 60px mobile header inset is preserved. Phone/desktop and photo-review screenshots were visually inspected.
- Actual EAN camera-fixture decoding runs through the bundled ZXing WASM. Tests cover product detail review, QR rejection, unreadable-code timeout, not-found fallback and release of camera tracks.
- Photo upload/resize/preview, visible photo during review, missing required quantity/unit, correction, optional blank date/location/category, custom names/units, removal, cancellation, Escape and manual fallback pass.
- Voice uses a synthetic audio MediaStream with the browser’s real MediaRecorder and playback, followed by mocked multi-item extraction. Package contents, explicit dates and locations remain editable.
- Simulated camera/microphone permission denial and late permission after cancellation pass; cancelled recognition ignores delayed results and stops device tracks.
- Server tests cover missing credentials, configured-model capability checking, independent requests without history, provider 401/403/404/429/500 errors, malformed/truncated output, unsupported/oversized media, uncertain-field blanking and photo expiry/location removal. Quota failure permits retry/manual entry.
- Repeated submit clicks create once. A committed memory write followed by an intentionally lost response safely retries the same frozen payload/key. Receipt/inventory writes roll back together on injected receipt failure. Validation errors retain edits.
- Browser smoke tests cover manual create/edit, shopping creation, Compare and Settings. Existing unit/API tests additionally cover deletion, shopping transfers, persisted picking, reference management and rollback.

## Live production checks

Vercel reported successful deployment of application commit `5a6a3d3` and verification-record commit `6e78fa5`. Production HTML, capture JavaScript, barcode JavaScript, WebAssembly, inventory, shopping, categories and locations returned HTTP 200. The live configuration endpoint reported `configured: true`, model **`gemini-3.5-flash-lite`**. No secrets were logged or committed.

Google’s official documentation confirms that exact stable model ID, audio/image input and structured outputs. The signed-in AI Studio Rate Limit page showed free-tier quota of 15 RPM, 250K TPM and 500 RPD during this session; quotas can change. Real extraction requests passed the server’s authenticated metadata/capability check and returned HTTP 200. No model substitution or billing change occurred.

The real Open Food Facts lookup returned Nutella / Ferrero / 400 g details for public sample barcode `3017620422003`, without saving stock. The live decoder assets returned their expected JavaScript/WebAssembly content types.

Disposable, uniquely named production records verified inventory creation, fresh-read persistence, editing to quantity 2.5 with a custom unit/package contents/full expiry date, and concurrent/repeated idempotent saves returning one identity. Shopping creation, picked-up persistence and unchecking also passed. Both visible test records were deleted by their returned IDs; unrelated records were not touched. A durable capture receipt remains intentionally as part of normal duplicate-save protection.

Five real Gemini extraction requests used only synthetic fixtures and created no stock:

1. An illustrated photo containing two labelled oat-milk cartons returned quantity 2, package size 1 L, and an uncertain unit left blank. Category, storage and expiry remained blank.
2. Synthetic spoken audio in WAV returned one bag of mandarins, package contents “containing 8 mandarins”, two cartons of oat milk, the explicitly spoken pantry location, and the milk’s explicitly spoken date `2027-02-28`.
3. The same spoken audio encoded by Chromium’s actual MediaRecorder as WebM/Opus returned the same package/count distinction and full date.
4. The same speech in AAC/M4A was accepted and returned the expected items, package distinction, location and date.
5. “Eight bags of mandarins and some bread. The bread expires tomorrow” returned 8 bags; bread quantity/unit and the relative expiry stayed blank and were flagged for review.

Final deployment status and commit are also reported in the task response. Subsequent documentation commits do not change the tested application code.

## Remaining phone and user-study checks

No credential blocker remains. Physical iOS/Android camera focus, permission dialogs, microphone recording, actual Safari MediaRecorder behavior, software keyboards and background interruptions still require phone testing. Synthetic fixtures and simulated permissions do not establish real-grocery recognition accuracy under varied lighting, labels, accents and packaging. Compare all three prototypes with manual entry using the same grocery tasks, recording time, corrections, failures and preference. No final-method decision or controlled user-study result is implied.

## Mobile regression fixes

The follow-up update keeps Project 2 unchanged and addresses the first mobile test report.

- Exact supplied barcode `2891536521`: the old app returned HTTP 400 because it accepted only 8/12/13/14-digit codes. A direct Open Food Facts request returned HTTP 404 with `status: 0`. The new route accepts 8–14 numeric digits unchanged and classifies HTTP 404/status 0 as PRODUCT_NOT_FOUND, separately from network errors, timeout, 429, upstream 5xx and malformed responses. Known sample `3017620422003` still returned a real product. The earlier intermittent failure itself was not reproduced; the old generic handler discarded its upstream status. New safe request-ID/status/latency logs and collapsed lookup details make that failure diagnosable instead of guessing its cause. One transient retry, in-flight coalescing and five-minute successful-result caching reduce repeated upstream calls; 429 does not auto-retry.
- Before editing, synthetic reproductions of both reported voice phrases already returned apples / 1 bag and a free-text total of 12. The original phone recording/raw provider response was not retained, so that specific omission cannot be attributed conclusively to Gemini versus uncertainty filtering. The schema previously had no separate contents count. It now supplies numeric contentsCount; the prompt explicitly treats a/an as one singular package, keeps food name and package count independent of uncertainty in other fields, and handles clear “both” location instructions. Opt-in per-request diagnostics expose model grocery proposals before sanitization for direct comparison, without secrets/media/history or persistent logging.
- The live Project 3 location collection was empty at diagnosis. Therefore a recognized fridge had no saved ID to match; this was a reference-data issue in the reproduced case. New review refreshes saved references and matches names without case/whitespace sensitivity. Unknown names display an explicit suggestion and do not create a location. Shared storage applies to both clearly referenced model items; dates remain item-specific.
- The compact review keeps editable details first, uses concise uncertainty labels, places source wording/recordings/technical details in collapsed sections, keeps the photo thumbnail visible, and contains the native date control within shrinkable grid tracks.

Completed after these changes: **63 unit/API tests**, **21 browser tests** (20 Chromium, 1 WebKit iPhone review test), build/syntax validation and screenshot inspection. Browser coverage includes a failed camera lookup retried without rescanning, exact ten-digit preservation, a new scan cancelling an older lookup, contents count correction saved through the existing stock API as package contents (without changing package quantity), reference refresh/case matching for two items, no automatic location creation, and populated/empty date controls at 320/390/430 pixels. Physical iPhone retesting is still distinct from emulated WebKit coverage.

The test runner is pinned to Playwright 1.59.0 because 1.66's driver was incompatible with the frozen macOS 14 WebKit build before page setup. The full suite passed with the pinned runner, matching Chromium 147 and the supported WebKit build. A stalled browser installer was bypassed with the documented optional Chromium executable-path setting; no application behavior was changed for testing.

Live verification of application commit `4c3ddc66aa6cac4e91ef590a3ea11da1f04f9dcc` passed after Vercel marked deployment `9s2ozxfEovf7ZMNMnDhu18rGZfSn` successful:

- `2891536521` returned HTTP 404 / PRODUCT_NOT_FOUND with upstreamStatus 404, one attempt, and a request ID. It was sent unchanged. Known product `3017620422003` returned HTTP 200 and Nutella details.
- Production page, new `capture-drafts.js` helper, capture JavaScript, styles and Gemini status returned HTTP 200. Gemini remained configured as `gemini-3.5-flash-lite`.
- A real Gemini request using synthetic speech for “a bag of apples that has a total of 12 in it” returned raw proposal name apples, quantity 1, unit bag, contentsCount 12. The sanitized draft retained all four values unchanged; optional missing fields became blank.
- A second independent synthetic-speech request containing the apples, “one box of milk ... December 26, 2026” and “Put both in the fridge” returned raw storage fridge for BOTH items. Both sanitized drafts retained that location. Milk retained quantity 1, unit box, expiry 2026-12-26; apples retained a blank expiry. Raw proposals were compared directly with sanitized drafts through explicit per-request diagnostics.
- The production saved-location list was still empty. No Fridge reference was created. The UI regression with existing mixed-case FrIdGe data matches both items by ID; the empty/unmatched case shows a clear suggestion and leaves assignment optional.

These live checks created no inventory or location records. Physical iPhone Safari retesting remains recommended because WebKit emulation does not reproduce every native keyboard/date-picker interaction. The final documentation-only commit records the successful deployment checks; application behavior remains the tested code above.

## Existing-item matching review

All capture methods now use a shared read-only inventory matching check and an explicit existing/new decision when a candidate exists. Existing duplicates are never consolidated or removed by deployment, review or name similarity. The manual Add baseline remains unchanged.

Verified locally with **70 unit/API tests and 29 browser tests**, plus build/syntax checking and screenshot review:

- coconut water / organic coconut water suggest an existing identity but do not merge automatically; the user can use it or retain the organic distinction as a new item;
- generic mushrooms return all relevant stored varieties, with no preselected destination and no generic alias learning;
- genuinely new food can be confirmed as new; a separate full-inventory picker handles names the conservative lexical suggestions miss;
- selected purchases keep the existing user-defined name, ID and category, append a new batch and preserve the new quantity, exact custom unit, package contents, storage and expiry; older batches remain byte-for-byte unchanged in tests;
- different units/package labels remain separate totals; matching units can be summarized without losing distinct dated batches;
- opted-in alternative names are stored as suggestion-only aliases. Future capture and shopping matching must still obtain an explicit choice for these aliases. Generic names, conflicting aliases and another inventory identity's real name are not silently reassigned;
- matching is read-only and checks the entire inventory. Editing a draft name invalidates the choice without losing other edits; a changed/deleted inventory target requires fresh review at save time;
- stock, optional alias and capture receipt are atomic; concurrent submits and lost replies retry the same confirmed payload/key; failed receipt or alias writes roll back stock; a receipt survives later stock deletion;
- match controls, aliases, editable quantities/date controls and collapsed details remain inside phone-width cards at 320/390/430 pixels in both Chromium and WebKit. These viewport checks are separate from a physical phone test.

The implementation reuses resolveMatch, conservative name normalization, ingredient_aliases, stockOf, purchasedBatch, existing ingredient validation, the inventory matching transaction lock, and a shared appendStockBatch helper also used by shopping transfers. It adds no migration, external matching model or automatic cleanup operation.

Known limits: suggestions are conservative lexical matches, not translation/spelling correction or a guarantee that similar foods are identical. Use the full inventory selector for missed synonyms. Aliases remain optional suggestions, and existing duplicate cleanup needs a separately authorized task. Old browser tabs need reloading to load the new review.

Application commit `9bbee41a6c1726b099bf24e51002a6b5e2d45188` deployed successfully on Vercel (`6xgnQE3q2oDUFSDHwjJezPvn4eK5`). Production HTML, capture-matches-ui.js, capture-drafts.js and capture status returned HTTP 200.

Real production matching checks passed. The initial read-only check found two candidates for both coconut water and organic coconut water, a mushroom candidate with generic alias learning blocked, and no dragonfruit candidate. No existing records were changed by that check.

Only newly created, uniquely named disposable identities were used for production writes. Their checks passed qualifier-difference suggestions, multiple mushroom candidates, explicit selection, preservation of the saved name and complete old batch, separate L/bottles totals and distinct expiry dates, concurrent same-key requests adding exactly one batch, Keep as new creating a separate identity, a genuinely new-item path, and HTTP 409 when an unresolved possible match was submitted as new. Only the disposable identities returned by this script were removed afterwards, after checking their original names. No pre-existing user duplicate or alias was modified; no production test aliases were added. Normal durable capture receipts intentionally remain for safe retries.

Alias opt-in, generic-name restrictions, alias conflicts and alias/receipt rollback were tested against isolated collections and in the browser fixture server. Physical phone interaction remains a follow-up check beyond the successful WebKit viewport coverage. The final documentation-only commit records these live checks without changing the tested application code.

## User-testing UI update — December 12, 2026

Implemented locally in the existing Project 3 checkout at `/private/tmp/kitchen-project-3`, origin `renyinxusheridan/kitchen-project-3`. The supplied `kitchen-api` workspace has the Project 2 origin and remains clean. No deployment, environment, migration or live database changes were made for this update. Figma documentation was not changed. The attachment contained the written request only; its palette and interaction specifications guided the styling.

- A single bottom-right floating Add control opens four equal icon/label actions in My Kitchen and Shopping List. Opening it or choosing a method does not request device permission. The + rotates to X, actions fade/translate over 200–220 ms with a 12 ms stagger, and reduced motion disables transitions. Escape/outside/X dismissal, expanded state, inert closed actions, focus restoration, normal Tab and arrow/Home/End navigation are covered.
- Shared warm beige/off-white/orange tokens replace green accents in navigation, cards, forms, buttons, dialogs, focus states and checkmarks. Warning/error colours remain. Mobile removes the old 60 px header inset, prototype action strip and external bottom spacer. Each normal view has one available-height list scroller, with internal end/scroll padding for the floating button. Existing dynamic/visual viewport sheet sizing and safe-area support remain.
- Manual entry uses the existing editors. Recognition review keeps the originating destination and existing matching/alias flow. Shopping capture saves unpicked planned quantities and links, without stock writes. Receipt keys include the destination in shopping fingerprints; repeat requests are safe. Duplicate linked plans return an editable recovery error. Existing checkmark/transfer confirmation still records the purchase.
- Switching recognition methods retains reviewed fields and confirmed matches, and appends fresh results. Enter manually keeps those drafts editable. Replacing drafts or closing edited manual/capture drafts asks before discarding. Uncertain saves retain their original payload/key and cannot switch methods until resolved. No barcode availability and missing Open Food Facts coverage have distinct explanations, with retry, method switch and manual recovery.

Final local validation:

- `npm run build`: passed JavaScript syntax checks and the existing barcode decoder/WASM build.
- `npm test`: **73 passed**, including new shopping destination, receipt/alias rollback, idempotency, duplicate-plan and subsequent purchase-transfer checks.
- `npm run test:e2e`: **43 passed** — 34 Chromium and 9 iPhone-sized WebKit journeys. Tests cover both menu destinations, rotation, keyboard/focus/outside dismissal, no permission request on menu open, all method launches, planned barcode/photo/voice saves, retained draft edits and matches, append/retry/discard recovery, checkmark transfer, last-item clearance, short phone/iPhone 16 Pro CSS-sized/desktop layouts, simulated visual-keyboard resizing, reduced motion and existing CRUD/Compare/Settings flows. The Settings dismissal test waits for its existing reference refresh to finish before pressing Escape.
- Screenshots at 320×568, 402×874 and 1280×800 were generated; the iPhone-sized open menu was visually inspected. Native date containment also passes at 320/390/430 widths.
- Tests use the memory-only fixture server, synthetic media, and mocked recognition/product lookups. Chromium runs its actual MediaRecorder with synthetic audio and the existing real barcode decoder fixture. The frozen macOS WebKit build uses a stable media-device/recorder adapter for its voice save test; this does not validate native microphone recording. Optional browser executable paths are supported in the test config.
- `git diff --check`: passed. The Project 2 checkout remains unchanged.

Still requires a physical iPhone 16 Pro: Safari's expanding/collapsing toolbar and actual safe-area values; native keyboard/date-picker reachability and focus; real camera autofocus and barcode capture; camera/microphone permission prompts, recording and interruptions; and photo/voice accuracy with actual groceries. This update does not repeat live provider or production persistence verification from earlier sessions.


## UI update release — December 12, 2026

Published application commit `4c2979d71361ba6db03de6ecebaffef12a30110f` to `renyinxusheridan/kitchen-project-3`, branch `main`. Vercel reported successful deployment `EUWzdiKGRTQp3DpjJ4qy8oFvKYtH` for that exact commit. The public production URL is **https://kitchen-project-3.vercel.app/**. This release supersedes the earlier local-only status above.

Live read-only verification passed:

- Production HTML, styles, Add-menu JavaScript, capture JavaScript and matching JavaScript returned HTTP 200 and matched the released files byte for byte.
- Inventory, shopping, categories and storage-location APIs returned HTTP 200 and valid list responses.
- At 402×874, the warm background rendered correctly and all four entry methods opened from both My Kitchen and Shopping List with the intended destination. Escape closed each dialog and returned focus to the floating Add button.
- Compare and Settings opened and closed correctly; no browser JavaScript errors occurred.

These checks did not save records, invoke recognition, request camera/microphone access, run migrations or change environment settings. Project 2 was not changed or redeployed. Native iPhone checks listed above remain outstanding. The subsequent documentation-only commit records these results without changing application behavior.


## Icon alignment and lighter background — December 12, 2026

Replaced the floating button's font glyph with a symmetric SVG, centered in the existing 60 px button. Both + and its rotated X now share the same geometric center regardless of font metrics. Lightened the page to `#FBFAF7`, card/dialog surfaces to `#FFFEFC`, panel surfaces to `#FDFCF9`, and softened the orange tint and decorative borders. The browser theme colour matches the new page colour.

Validation: build passed; all **14 existing Add-menu browser tests** passed in Chromium and iPhone-sized WebKit. Additional layout measurements confirmed both icon states remain within 0.5 CSS px of the button center in both panels at widths 320, 402 and 1280. Closed/open screenshots were inspected. This update changes presentation only; the remaining physical-device checks above still apply.

## Structured entry sheets and required-field validation — December 12, 2026

Replaced the earlier beige/orange presentation with shared light grey (`#F5F6F8`), white and deep blue (`#17365D`) tokens throughout Project 3. Entry sheets now separate the title, destination, main task, review, alternatives and footer. Barcode separates camera instructions/Start camera from “Enter barcode number instead”; focusing manual barcode entry makes lookup the primary path. Photo/Voice progress from capture to preview, Identify items and review. Retry is hidden until media/a barcode exists or a recoverable error occurs. Footer controls sit outside the scroll area, with a neutral Cancel action, and follow the current step rather than competing with capture/retry controls.

The existing server rules remain unchanged: name, positive finite quantity and unit are required; category, storage, expiry and package details remain optional. Manual and recognition forms now share browser validation in `public/form-validation.js`. Recognized drafts immediately show missing required fields with red borders, pale red backgrounds, inline messages, visible Required labels, `aria-invalid`, linked descriptions, a review summary and a count on each affected item. Corrections clear errors independently. Manual forms validate on interaction or submit. Invalid submissions preserve all drafts and focus/scroll to the first invalid field without sending writes. Manual create flows can carry entered values and their destination into another method; record-edit flows keep their existing editor semantics.

Final local verification:

- Build/syntax and barcode/WASM bundling passed.
- **74 unit/API tests passed**, including the shared required-field rules and all existing persistence/transaction/matching/transfer coverage.
- **53 browser tests passed**: 39 Chromium and 14 iPhone-sized WebKit journeys. New tests cover multiple drafts with different missing fields, correction, accessible field errors, neutral optional blanks, invalid-save blocking and value retention, manual/custom-unit validation/reset, carrying manual work into another method in both views, state-dependent primary buttons/retry, and entry/footer layout at 320×568, 402×874 and 1280×800.
- Simulated 380 px visual-keyboard height keeps the first invalid field and footer reachable in both engines. WebKit's content flex sizing was adjusted so the fixed header/footer retain enough scrolling content space. Existing narrow date-control and compact-review checks still pass.
- Initial Barcode, Photo, Voice and Manual screenshots and review layouts were inspected. The centered floating SVG, animation, reduced motion, spacious lists, matching, correct destinations, Compare, Settings and purchase transfer remain covered.

These tests used the isolated memory fixture server and mocked recognition responses. No recognition provider settings, API behavior, environment variables, database migration or Project 2 files were changed. Physical iPhone testing is still needed for native camera/microphone permission and recording behavior, real recognition accuracy, Safari toolbar/safe-area changes and native keyboard/date-picker interactions.

## Stock summaries and optional item photos — December 12, 2026

Kept the grey/white and deep-blue palette. Inventory cards display one name and a labelled Stock summary. Known unit capitalization and singular/plural variants aggregate for display only (1 box + 2 boxes becomes 3 boxes). Different units and different explicit package sizes remain separate, and saved batch quantities/units are unchanged. View N batches exposes each quantity, storage and exact expiry. Expiry badges count affected active batches, including partially expired stock, instead of labelling the whole item expired.

Both lists and Compare reserve responsive 64–72 px rounded thumbnails. Missing or unavailable images show a neutral Add photo action without collapsing the space. Shopping checkmarks retain separate 44 px controls. Optional manual/capture-review photo editors support choose/take, preview, replacement and removal; direct thumbnail editing changes no batches. Recognition media is never automatically used as every draft's display photo.

Display photos are resized/compressed in the browser and stored as BSON binary in MongoDB item_photos, with item-level version metadata and versioned JPEG retrieval. Linked plans share the canonical inventory photo. Purchase transfer copies a plan's photo only to new/photo-less inventory. Transactional writes preserve the saved image if replacement fails, and roll back transfer if photo storage fails. No new environment variable or migration is needed.

Validation completed:

- Build, syntax and barcode/WASM bundling passed.
- **84 unit/API tests passed**, including durable/versioned binary retrieval, replacement/removal, omitted photo preservation, failed writes, zero-stock photo editing, unchanged batches, linked plans, purchase inheritance, capture idempotency/rollback and separation from recognition media.
- **65 browser tests passed: 45 Chromium and 20 iPhone-sized WebKit journeys.** New tests cover mixed/same-unit summaries, subset expiry and exact details, optional create/edit photos, preview-before-save, invalid decode/server failure recovery, replacement/removal and fresh page reads, explicit photo selection for only one of multiple recognized drafts, shopping transfer and separate checkmarks, Compare alignment and broken-image fallback.
- Phone/desktop widths 320, 402 and 1280 were checked for fixed thumbnail space, consistent alignment, wrapping and no horizontal overflow. Stock/batch and Compare screenshots were inspected. The broken-image test explicitly scrolls a lazy thumbnail into view before expecting its failed network request to produce the placeholder.
- git diff --check passed. Project 2 is unchanged. Tests use isolated memory-backed transactions, synthetic media and mocked recognition responses; production verification is recorded separately after deployment.

Physical iPhone gallery/camera selection, native image formats, permission prompts and keyboard/toolbar behavior remain device checks beyond browser emulation.

Release verification: application commit `d58b8226afa0b065c2067fbb56089c61075d9bb0` was pushed to Project 3 main. Vercel reported successful deployment `3voY4VBn7ZekTYQnUKZFrzKd3m4X` for that exact SHA. The production HTML, stylesheet and eight JavaScript entry/helper files returned HTTP 200 and matched the released local files byte for byte. Inventory/shopping/category/location APIs returned valid lists. At 402×874, all four Add methods opened in each destination, Escape restored focus, Compare and Settings worked, required-field validation blocked writes, and no browser JavaScript errors occurred.

A uniquely named disposable production ingredient with the synthetic JPEG fixture verified real Atlas persistence: create and versioned binary retrieval, fresh inventory reads, invalid replacement retaining the saved image, successful replacement, removal and a fresh read confirming removal. All batches stayed unchanged during photo-only edits. Only that returned test identity was deleted afterwards; no existing user item, alias, provider setting, environment or Project 2 data was modified. The production browser smoke made no writes or recognition requests. This documentation-only follow-up records those results.
