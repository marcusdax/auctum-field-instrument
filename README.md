# AUCTUM Field Instrument

Offline-first web and Android instrument for the coffee field: farmers and collectors map plots, auditors run origin audits, warehouses grade intake, and importers seal containers. Every act is written to a hash-chained evidence record that the AUCTUM Importer's Desk can prove without exposing.

Repurposed from [`fieldwright-spatial-instrument`](https://github.com/marcusdax/fieldwright-spatial-instrument), a roof-survey instrument whose consent-to-seal evidence chain, offline edge AI, GPS walk capture and Android build carry over almost unchanged.

> **Status: v0.7.** Five field modes are built: Plot Walk, Intake QC, Origin Audit, Payment Attest and Container Stuffing. Saved plots are encrypted on the phone, and Firestore rules for importer tenants are written and tested. The inherited roof-survey code is kept for parts in `legacy/`, outside the build. The AUCTUM domain core in `src/auctum/` (EUDR plot checks, container seal, floor and pass-through checks) is implemented and tested. The new field modes are designed in `docs/` and scheduled in `docs/PLAN.md`.

## Who it is for

| Person | Mode | What they leave with |
| --- | --- | --- |
| Farmer, with a collector | Plot Walk, Harvest Log | A consented, EUDR-ready plot and a harvest record they own |
| Collector | Plot Walk, Intake | Mapped plots for the importer, paid as mapping work; intake receipts |
| Auditor | Origin Audit | A sealed audit packet with photos, findings and a PDF report |
| Warehouse or QC lead | Intake QC | Graded lots, retained samples, exceptions with remedies |
| Importer | Container Stuffing, Desk Brief | A sealed container with a Merkle-root QR, synced to the desk |

## What works today

- `src/auctum/eudrPlot.ts`: point-versus-polygon rule (polygons for plots of more than 4 ha), geodesic area, self-intersection, rounded-coordinate warning, overlap with registered plots, six-decimal GeoJSON export.
- `src/auctum/containerSeal.ts`: mass balance in integer grams with the working shown line by line; blocks the seal outside tolerance and says why.
- `src/auctum/passThrough.ts`: $3.00/lb floor on verified 80+ lots and the 80% farmer pass-through, in exact cents, rounding in the farmer's favour.
- `src/auctum/plotWalk.ts` + `src/components/auctum/PlotWalkScreen.tsx`: Plot Walk, from consent to sealed, verifiable plot (see `docs/PLAN.md`, slice 1).
- `src/auctum/intakeQc.ts` + `src/components/auctum/IntakeQcScreen.tsx`: Intake QC, from weighing to a sealed, graded lot with its tray photo (see `docs/PLAN.md`, slice 4).
- `src/auctum/originAudit.ts` + `auditReport.ts` + `src/components/auctum/OriginAuditScreen.tsx`: Origin Audit checklists, findings, payment checks and the PDF report (see `docs/PLAN.md`, slice 5).
- `src/auctum/paymentAttest.ts` + `containerStuff.ts` + their screens: payments per farmer, container gates, mass balance, QR label and verifier (see `docs/PLAN.md`, slice 6).
- `src/field/chain.ts`: the inherited SHA-256 consent-to-seal chain, extended with AUCTUM record kinds.

## Download

The Android app (debug build for pilots) is on the Releases page; each push to `main` updates it after all checks pass.

## Run it

```bash
npm ci
npm test          # 54 tests: AUCTUM checks, all five field modes, the audit PDF, encrypted storage
npm run test:rules # 21 Firestore rules tests (starts the emulator; needs Java 21+)
npm run typecheck
npm run dev       # dev server on http://localhost:3000
```

No API keys are needed yet. `firebase-applet-config.json` holds placeholders: create a new Firebase project for AUCTUM Field rather than reusing Fieldwright's (see `docs/adr/0002-separate-firebase-project.md`).

## Documents

- `docs/CONCEPT.md`: the repurposing, mode by mode, and what each Fieldwright part becomes
- `docs/ARCHITECTURE.md`: data model, evidence chain, sync, privacy, sizing
- `docs/VISION_PIPELINE.md`: Roboflow models for green-bean defects, leaf disease and labels
- `docs/IMPORTER_DESK_GEMINI.md`: Google Cloud Gemini workbench features for the Importer's Desk
- `docs/PLAN.md`: build plan in vertical slices
- `docs/SECURITY.md`: phone encryption, Firestore rules, CI
- `docs/adr/`: decision records
