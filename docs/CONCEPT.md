# Concept: from roof survey to coffee field

Fieldwright walks a roof, captures evidence under consent, seals it into a tamper-evident packet and files a report. AUCTUM needs the same thing at a farm, a warehouse and a container door. The job changes; the instrument does not.

## Six field modes

| Mode | Who | Input | Output | Sealed record kinds |
| --- | --- | --- | --- | --- |
| Plot Walk | Farmer with collector | Consent, GPS walk of the boundary | EUDR-ready plot: point or polygon, area, overlap result | `CONSENT`, `PLOT_WALK`, `SEAL` |
| Harvest Log | Farmer | Voice note in Vietnamese, cherry weight, picker heat check | Harvest record tied to the plot | `HARVEST`, `VOICE_FINDING` |
| Origin Audit | Auditor | Checklist, photos, interviews | Sealed audit packet and PDF report | `CONSENT`, `PHOTO`, `AUDIT_FINDING`, `ATTEST`, `SEAL` |
| Intake QC | Warehouse, QC lead | Sample photo, moisture, weight | Graded lot, retained sample, exception if out of spec | `INTAKE_QC`, `PHOTO`, `CUSTODY` |
| Payment Attest | Collector, importer finance | Payment receipts per farmer | Floor and 80% pass-through check | `PAYMENT_ATTEST` |
| Container Stuffing | Importer, logistics | Lot scans, scale reading | Mass-balance check, seal, Merkle-root QR | `CONTAINER_STUFF`, `SEAL` |

Every mode ends the same way Fieldwright does: records hash-chained on the device, sealed with a Merkle root, synced when a signal returns.

## What each Fieldwright part becomes

Since v0.3 the Fieldwright files below live in `legacy/` (outside the build) until their slice rebuilds them; `src/field/chain.ts` is the exception and stays in the app.

| Fieldwright part | File | AUCTUM use | Change |
| --- | --- | --- | --- |
| Consent-to-seal chain | `src/field/chain.ts` | Evidence for every field act | Six record kinds added (done) |
| Job, Walk, Fix | `src/field/model.ts` | Plot, Visit, GPS fix | Rename and add plot fields |
| GPS walk + map | `GoogleFieldMap.tsx`, `PlatMap.tsx` | Plot Walk boundary capture | Swap roof planes for plot rings; overlay forest reference layer |
| Thermal tile layer | `src/field/thermalMap.ts` | Canopy-change (NDVI) layer | Replace thermal intensity with NDVI delta |
| WBGT heat model | `src/field/wbgtSafety.ts` | Picker and drying-bed heat safety | Replace roof-deck load with open-field and patio loads |
| Six-head edge vision | `src/field/edgeAi.ts` | Bean defects, leaf disease, label OCR | New heads; see `VISION_PIPELINE.md` |
| Phone camera rig | `PhoneCameraRig.tsx` | Standard 350 g sample tray capture | Fixed framing, colour card, scale |
| Offline voice findings | `edgeAi.ts` transcription | Vietnamese harvest and audit notes | Vietnamese model; finding parser for coffee terms |
| Form studio | `AtlasFormStudio.tsx` | Audit checklists (EUDR, floor, fermentation SOP) | New form packs |
| PDF report | `AtlasPdfReport.tsx` | Audit report, False-Forest appeal packet | New templates |
| STAC GeoJSON export | `chain.ts` | Plot dossier for the due diligence statement | Use `plotToGeoJson` six-decimal export |
| Firestore rules | `firestore.rules` | Per-tenant vault; sealed packets immutable | Tenant path, origin-node split |
| APK CI | `.github/workflows/build-apk.yml` | Signed Android build | New app id `coffee.auctum.field` (done) |
| 3D roof stage | `RoofStage.tsx` | Not needed in v1 | Remove in slice 2 |

## Design rules carried in

- Evidence over assertion: each field value says whether it was witnessed, measured, derived or asserted.
- Blocked states explain themselves and give the remedy (every check in `src/auctum/` returns one).
- Arithmetic is shown as working (container seal, floor, share).
- Farmer data is owned by the farmer, shared only with consent, and stays in-country.
- Fairness is never hidden: whether the floor was paid is always public.
