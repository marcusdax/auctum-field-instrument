# Build plan

Vertical slices: each one ends with something a person can use in the field.

| Slice | Delivers | Main files | Done when |
| --- | --- | --- | --- |
| 0. Fork and core (this commit) | Repo, rebranded ids, AUCTUM record kinds, domain checks with tests | `src/auctum/*`, `src/field/chain.ts` | `npm test` and `npm run typecheck` pass |
| 1. Plot Walk (built; field trial pending) | Consent, boundary walk, checks on screen, sealed plot packet, GeoJSON export | `src/auctum/plotWalk.ts`, `plotStore.ts`, `consentScript.ts`, `src/components/auctum/PlotWalkScreen.tsx` | A collector maps a real plot in Đắk Lắk offline and the packet verifies |
| 2. Strip the roof (done, v0.3) | Roof code moved to `legacy/` (outside the build); lean server; AUCTUM name, metadata and icon; APK workflow renamed | `server.ts`, `legacy/`, `public/`, `.github/workflows/build-apk.yml` | No roof wording left in the app |
| 3. Device security (done, v0.4) | Encrypted device storage; tenant Firestore rules with emulator tests; CI gate and automatic releases | `src/auctum/vault.ts`, `firestore.rules`, `tests/rules/`, `.github/workflows/ci.yml` | Rules tests cover the attack cases for the new paths |
| 4. Intake QC | Tray camera, moisture and weight entry, defect model (bootstrap), exceptions | `PhoneCameraRig.tsx`, `edgeAi.ts` | A QC lead grades 20 trays; counts match a Q-grader within agreed tolerance |
| 5. Origin Audit | Checklist packs, findings, PDF report | `AtlasFormStudio.tsx`, `AtlasPdfReport.tsx` | An auditor completes a Karmic Circle pilot audit end to end |
| 6. Payment Attest and Container Stuffing | Floor and share checks, mass balance, seal, Merkle QR | `src/auctum/passThrough.ts`, `containerSeal.ts` | One pilot container sealed with a QR the desk verifies |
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
