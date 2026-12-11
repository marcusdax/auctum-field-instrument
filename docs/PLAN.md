# Build plan

Vertical slices: each one ends with something a person can use in the field.

| Slice | Delivers | Main files | Done when |
| --- | --- | --- | --- |
| 0. Fork and core (this commit) | Repo, rebranded ids, AUCTUM record kinds, domain checks with tests | `src/auctum/*`, `src/field/chain.ts` | `npm test` and `npm run typecheck` pass |
| 1. Plot Walk (built; field trial pending) | Consent, boundary walk, checks on screen, sealed plot packet, GeoJSON export | `src/auctum/plotWalk.ts`, `plotStore.ts`, `consentScript.ts`, `src/components/auctum/PlotWalkScreen.tsx` | A collector maps a real plot in Đắk Lắk offline and the packet verifies |
| 2. Strip the roof (done, v0.3) | Roof code moved to `legacy/` (outside the build); lean server; AUCTUM name, metadata and icon; APK workflow renamed | `server.ts`, `legacy/`, `public/`, `.github/workflows/build-apk.yml` | No roof wording left in the app |
| 3. Device security (done, v0.4) | Encrypted device storage; tenant Firestore rules with emulator tests; CI gate and automatic releases | `src/auctum/vault.ts`, `firestore.rules`, `tests/rules/`, `.github/workflows/ci.yml` | Rules tests cover the attack cases for the new paths |
| 4. Intake QC (built, v0.5; model and field trial pending) | Weight and moisture checks, tray photo, defect counting, grade, exceptions, seal | `src/auctum/intakeQc.ts`, `photo.ts`, `intakeStore.ts`, `src/components/auctum/IntakeQcScreen.tsx` | A QC lead grades 20 trays; counts match a Q-grader within agreed tolerance |
| 5. Origin Audit (built, v0.6; pilot audit pending) | Checklist packs, findings, payment checks, PDF report | `src/auctum/originAudit.ts`, `auditReport.ts`, `src/components/auctum/OriginAuditScreen.tsx` | An auditor completes a Karmic Circle pilot audit end to end |
| 6. Payment Attest and Container Stuffing (built, v0.7; pilot container pending) | Floor and share checks per farmer, lot gates, mass balance, seal, QR label, verifier | `src/auctum/paymentAttest.ts`, `containerStuff.ts`, `src/components/auctum/PaymentAttestScreen.tsx`, `ContainerScreen.tsx` | One pilot container sealed with a QR the desk verifies |
| 7. Desk sync | Outbox, ingest verification, events to the desk; Canopy Watch and Ship/Hold gate | server, Pub/Sub | The desk shows a sealed container with its plot proofs |

## Decisions needed from you

1. Origin store hosting in Vietnam (Firestore Singapore or an in-country host).
2. Moisture specification: 11.0–12.5% or 10.5–12.5%.
3. Container scale tolerance (the tests use 0.5%).
4. Who signs a seal: device, person or tenant key.

## Slice 1 notes: Plot Walk

Built:
- Consent step: script read in Vietnamese or English (version recorded), farmer and collector register codes (names and phone numbers refused), how the farmer agreed.
- Walk step: boundary or single point; GPS fixes worse than 10 m are skipped, corners kept every 3 m, screen kept awake; undo; live corner count, accuracy and gap to start; offline sketch of the walk.
- Checks run on every fix: consent, walk closed within 15 m, EUDR point-vs-boundary rule (more than 4 ha needs a boundary), self-crossing, area against the farmer's stated area, overlap with plots sealed on this phone.
- Seal: CONSENT → PLOT_WALK → SEAL records. The chain holds the map's SHA-256, never raw coordinates or names. Verify catches any edit to records or map.
- Export: GeoJSON (six decimals) and the evidence records.
- Practice walk: a sample 1 ha plot to train collectors; sealed as practice and never counted as registered land.

Before the field trial:
1. Have the Vietnamese consent text reviewed by a native speaker and by counsel (Decree 13/2023).
2. Android: the build workflow already adds the location and camera permissions when it generates the Android project. Each push to `main` publishes the APK on the Releases page (see slice 3 notes).
3. The walk only records while the screen is on. Collectors keep the app open while walking; background GPS is a native plugin decision for later.
4. Overlap checks only see plots sealed on the same phone until desk sync (slice 7) shares a register.

## Slice 2 notes: roof removed

- The app ships only AUCTUM code: `src/auctum`, `src/components/auctum`, and the chain core in `src/field/chain.ts`. App download fell from 2.7 MB to about 0.25 MB.
- `server.ts` now serves the app and `/api/health` only. The old Gemini, weather, research and APK routes are in `legacy/server.fieldwright.ts`.
- Android builds: superseded in slice 3, see below.
- The roof-era Firestore rules, blueprint and security spec were replaced in slice 3 (old copies in `legacy/`).

## Slice 3 notes: device security

- **Phone storage** is encrypted (AES-256-GCM); on Android the key is in the Keystore. Android backups are off. Walks saved in plain text by v0.2 move into encrypted storage on first launch. See `docs/SECURITY.md` and ADR 0004.
- **Firestore rules** for tenants, roles, append-only plots and corrections replace the roof rules. 21 emulator tests (`npm run test:rules`).
- **CI** (`.github/workflows/ci.yml`): every push and pull request runs the type check, unit tests, rules tests and web build. Android only builds after those pass.
- **Releases are automatic.** Each version in `package.json` gets one GitHub pre-release, `v<version>-android`, with the APK and its SHA-256. Pushes on the same version replace the APK; bumping the version starts a new release.
- **Actions** updated to checkout v7, setup-node v7 (Node 24), setup-java v6, upload-artifact v7. Dependabot proposes action updates and minor, patch and security package updates weekly; major package versions (React, Vite, TypeScript, Capacitor) are planned upgrades, done by hand.

Before deploying the rules to the new Firebase project:
1. Turn on Firebase Authentication with email verification.
2. Create the tenant and member documents with the Admin SDK or console (clients cannot).
3. `npx firebase deploy --only firestore:rules --project <your-project>`.

## Slice 4 notes: Intake QC

Built:
- **Lot:** lot, collector and QC register codes (names refused); plot IDs typed or picked from plots sealed on the phone. A lot with no plot link can be graded but is marked not EU-traceable.
- **Weight:** bags × empty-bag weight = tare; gross − tare = net, compared with the collector's stated net (flag above 0.5%). Payment uses the weighed net; both figures are kept. Integer grams throughout, working shown.
- **Moisture:** held outside 10.5–12.5% with a remedy (dry further, or re-test the meter). 10.5–11.0% is accepted **with a flag** until the moisture-spec decision is made, so neither option is assumed.
- **Tray:** 340–360 g or no grade; photo required (shrunk to 1600 px, SHA-256 fingerprinted, stored encrypted in the phone's database); retained-sample label required.
- **Grading:** tap counters per defect, SCA heritage table (2004 Defect Handbook): Specialty = 0 category 1 and ≤5 full defects in 350 g; Premium ≤8 full. Each defect type rounds down to whole full defects.
- **Seal:** PHOTO → INTAKE_QC → SEAL records; Verify re-checks the records and that the stored photo still matches its fingerprint. Evidence and photo export.
- **Defect model:** not installed. The screen says so; counts by hand are the grade of record. Every sealed tray (photo + counts) is the training set for the model (docs/VISION_PIPELINE.md).

Before the field trial:
1. **Robusta table.** The pilot is Robusta. Have a Q Robusta grader confirm whether the CQI Fine Robusta defect equivalents differ from the SCA table; if they do, add a second table (it is one constant, `GRADING_TABLE`).
2. **Moisture spec** decision (removes the flag band).
3. **Weight tolerance** (0.5% assumed, same as the container seal).
4. Grade 20 trays alongside a Q-grader and compare counts (plan "done when").
5. Intake records sync with plots in step 7; Firestore rules for intakes come with it.

## Slice 5 notes: Origin Audit

Built:
- **Visit:** auditor and farmer register codes, plots (typed or picked from the phone), checklists to use, and the farmer's consent to the visit, private worker interviews and photos (no faces or personal documents).
- **Three checklists, versioned** (`2026-12-a`), 15 items. Each item has a question, how to check it, a severity and the required action:
  - *EUDR: deforestation-free and legal*: boundary matches the sealed map; no clearing after 31 Dec 2020 (photo required on "no"); land-use right; no child or forced labour; workers paid and safe; chemicals stored; no land dispute; sales recorded.
  - *Fair payment*: farmer understands the floor and share; farmer's receipts match the collector's report; plus payment checks that run the floor and 80% pass-through calculation on real receipts.
  - *Post-harvest*: ripe picking; drying off bare soil (photo on "no"); covered drying; fermentation log (N/A allowed); dry storage (photo on "no").
- **Rules:** every item answered; "no" and "N/A" need a note; N/A only where allowed; photos where required. A "no" becomes a finding with its action and deadline. Any critical finding (including a short floor or share payment) makes the outcome **Fail: stop purchases**; any other finding, **Pass with actions**.
- **Seal:** CONSENT → PHOTO… → AUDIT_FINDING… → ATTEST (outcome and a fingerprint of all answers) → SEAL. Notes are fingerprinted, not copied, into the chain.
- **PDF report (A4), made on the phone offline:** outcome, findings with actions, deadlines and photos, payment working, every answer, and the seal fingerprints. Vietnamese notes print correctly (bundled DejaVu Sans, cut to Latin and Vietnamese characters).
- **Size:** the PDF engine loads only when a report is made; unused parts of it are kept out of the offline download.

To decide before the pilot audit:
1. **Correction deadlines** (proposed): critical stops purchases until resolved; major 30 days; minor 90 days.
2. **Checklist wording**: review the 15 items with the importer's responsible-sourcing lead and counsel; translate the questions into Vietnamese for auditors who prefer it.
3. **Land-use evidence**: which documents count (land-use certificate, commune confirmation) for Vietnam.
4. Run the Karmic Circle pilot audit end to end (plan "done when").

## Slice 6 notes: Payment Attest and Container Stuffing

Built:
- **Payment Attest:** one line per farmer in a lot: weight delivered, amount paid, share to farmer and to collector, payment reference. Each line runs the floor ($3.00/lb on verified lots of 80+, rounded up to the cent in the farmer's favour) and the 80% share check, with the working shown. Farmers' weights are checked against the lot's intake weight. Payment references that look like bank account numbers are refused.
- **Shortfalls are sealed, not hidden.** An attestation with a shortfall can be sealed and says exactly what to pay. It is fixed by paying and sealing a new attestation for the lot; the newest one counts.
- **Container Stuffing:** container number with its ISO 6346 check digit, bolt-seal number, EU shipment yes/no, lots added from sealed intakes. Each lot shows three gates: graded, plots linked (required for the EU), farmers paid fairly. The scale must match the lots within tolerance (working shown). Loading more of a lot than was received is refused.
- **Seal and QR:** CONTAINER_STUFF and SEAL records. The container's seal fingerprint covers its own record and every lot's intake and payment seals. The QR label (SVG, prints at 100 × 132 mm) carries container number, bolt seal, lot count, time and that fingerprint. It decodes with an independent QR reader.
- **Check a container:** scan the label (where the phone supports it) or paste its code, load the evidence file, and the app re-computes every fingerprint and checks they match the label. This is the desk-side check the plan asks for; the Importer's Desk will run the same function.

To decide before the pilot container:
1. **Scale tolerance** for containers (0.5% proposed).
2. **Who holds the evidence file** in transit (desk sync in step 7 removes the manual file step).
3. Seal the Karmic Circle pilot container and verify its label at the desk (plan "done when").
