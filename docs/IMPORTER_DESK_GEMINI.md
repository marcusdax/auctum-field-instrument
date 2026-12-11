# Google Cloud Gemini features for the Importer's Desk

Source: the Google Cloud Gemini workbench document (12 tabs). Below are the parts that add value to the importer, what each becomes on the desk, and how the field instrument feeds it. Model names are as given in that document; confirm availability in the Google Cloud project before building.

| Workbench feature | Desk feature | Fed by (field mode) | Guardrail |
| --- | --- | --- | --- |
| NDVI alerts (Sentinel-2 canopy drop, push alerts) | **Canopy Watch**: an alert when a registered plot loses canopy after 31 Dec 2020 | Plot Walk polygons | Alert opens a review, never an automatic block; the False-Forest appeal packet is one tap away |
| Decisions Gate (gemini-decision-1; EUDR Art. 9 dossier and $3.00/lb floor preset) | **Ship / Hold gate** per lot: yes/no with every reason and remedy listed | Plot Walk, Payment Attest, Container Stuffing | The model explains; the deterministic checks in `src/auctum/` decide. A gate result never overrides a failed check |
| Port custody triage (Tier 0–3) | **Custody triage** of containers at port | Container Stuffing seal and Merkle root | Tier changes are logged as evidence records |
| Doc & COA Analyzer (gemini-4-hydrogen; PDF, DOCX, XLSX) | **Paper Desk**: reads certificates of analysis, phyto certificates, contracts and DDS drafts, then flags mismatches against the lot record | Intake QC lot data | Read-only; extracted values are *asserted* until a person confirms them |
| Voice, Live Translate, Transcribe (gemini-3.8-live, gemini-3.5-live-translate-preview, 8 languages including Vietnamese) | **Origin Line**: live interpreted call with a collector or farmer; transcript attached to the visit | Harvest Log, Origin Audit voice notes | Consent recorded before any recording; transcripts redacted before storage |
| 6-domain custody and SQL | **Ask the Ledger**: plain-language questions over the importer's own tenant data | All modes | Queries run against the importer's tenant only, read-only role |
| gemini-embedding-2 | Similar-lot search, duplicate-document detection | Intake QC | Embeddings of documents, never of farmer identity |
| nano-banana-2.1 (images) | Marketing art for roaster-facing lot pages | — | Never evidentiary; generated images are labelled and never enter the chain |

## Routing and privacy

All Gemini calls go through the server relay in `server.ts`, which:

1. strips names, phone numbers, bank details and coordinates (Sovereign Shield pattern);
2. sends only the importer tenant's own data;
3. logs the model id, prompt hash and response hash as an evidence record.

Farmer origin data (Vietnam) stays in the origin store; the desk sees the lot, the checks' results and the proofs, not the farmer's personal file.
