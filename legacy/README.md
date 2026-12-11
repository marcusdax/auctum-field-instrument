# Legacy: Fieldwright parts bin

The roof-survey code inherited from `fieldwright-spatial-instrument`, moved out of the app in v0.3. **Nothing here is built, type-checked, tested or shipped** (`tsconfig.json` and `eslint.config.mjs` exclude this folder), and imports still point at the old paths.

It stays in the repo because later slices rebuild these parts for coffee:

| Part | File | Becomes (slice) |
| --- | --- | --- |
| Phone camera rig | `components/field/PhoneCameraRig.tsx` | Sample-tray capture (4, Intake QC) |
| Edge vision heads, offline transcription | `field/edgeAi.ts`, `components/field/OfflineEdgeDesk.tsx` | Bean defects, leaf disease, Vietnamese notes (4) |
| Form builder | `components/field/AtlasFormStudio.tsx` | Not reused: audit checklists were written as versioned packs in `src/auctum/originAudit.ts` |
| PDF report | `components/field/AtlasPdfReport.tsx` | Not reused for audits (`src/auctum/auditReport.ts`); may still help the False-Forest appeal packet |
| Heat-stress model and tests | `field/wbgtSafety.ts` | Picker and drying-bed heat safety (Harvest Log) |
| Thermal tile layer | `field/thermalMap.ts` | Canopy-change layer (7, Canopy Watch) |
| Google map | `components/field/GoogleFieldMap.tsx` | Map under the Plot Walk sketch, when online |
| Firebase sync | `field/firebase.ts` | Outbox sync (3 and 7) |
| Gemini server routes (chat, voice findings, decisions) | `server.fieldwright.ts` | Redacting relay for the Importer's Desk (7) |
| Evidence bundle builders | `field/chain.ts` (full original) | Plot and audit bundles |

When a part is rebuilt, move what is reused into `src/`, rewrite its wording and checks, and delete the legacy file. Delete this folder once it is empty.
