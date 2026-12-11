# Build plan

Vertical slices: each one ends with something a person can use in the field.

| Slice | Delivers | Main files | Done when |
| --- | --- | --- | --- |
| 0. Fork and core (this commit) | Repo, rebranded ids, AUCTUM record kinds, domain checks with tests | `src/auctum/*`, `src/field/chain.ts` | `npm test` and `npm run typecheck` pass |
| 1. Plot Walk | Consent, boundary walk, checks on screen, sealed plot packet, GeoJSON export | `model.ts`, `GoogleFieldMap.tsx`, new `PlotWalk.tsx` | A collector maps a real plot in Đắk Lắk offline and the packet verifies |
| 2. Strip the roof | Remove `RoofStage`, roof prompts in `server.ts`, Fieldwright APK URL and User-Agent | `server.ts`, components | No roof wording left in the app |
| 3. Device security | Encrypted local store on Android; tenant Firestore rules | `firestore.rules`, storage layer | Rules tests cover the Dirty Dozen payloads for the new paths |
| 4. Intake QC | Tray camera, moisture and weight entry, defect model (bootstrap), exceptions | `PhoneCameraRig.tsx`, `edgeAi.ts` | A QC lead grades 20 trays; counts match a Q-grader within agreed tolerance |
| 5. Origin Audit | Checklist packs, findings, PDF report | `AtlasFormStudio.tsx`, `AtlasPdfReport.tsx` | An auditor completes a Karmic Circle pilot audit end to end |
| 6. Payment Attest and Container Stuffing | Floor and share checks, mass balance, seal, Merkle QR | `src/auctum/passThrough.ts`, `containerSeal.ts` | One pilot container sealed with a QR the desk verifies |
| 7. Desk sync | Outbox, ingest verification, events to the desk; Canopy Watch and Ship/Hold gate | server, Pub/Sub | The desk shows a sealed container with its plot proofs |

## Decisions needed from you

1. Origin store hosting in Vietnam (Firestore Singapore or an in-country host).
2. Moisture specification: 11.0–12.5% or 10.5–12.5%.
3. Container scale tolerance (the tests use 0.5%).
4. Who signs a seal: device, person or tenant key.
