# AUCTUM Platform — Engineering Handoff & Sprint Blueprint

11 December 2026 · Living copy: https://claude.ai/artifact/WTG8rBTiS6AeQx6ihZYcQV (diagrams are drawn there)

## Summary

Build **auctum-platform**: one monorepo that holds the AUCTUM Field app (built, v0.7) and a new Importer's Desk web app. They share one evidence-chain package, one set of domain rules and one ingest service. Ten two-week sprints, 14 Dec 2026 to 7 May 2027, deliver the twelve desk tools. Sprint 0 ships an EUDR filing pack before large operators must comply on 30 December 2026 ([EU Access2Markets](https://trade.ec.europa.eu/access-to-markets/en/news/delay-until-december-2026-and-other-developments-implementation-eudr-regulation)).

This document is written for coding agents and the people who review them. Each sprint has a goal, the tickets, the files they touch and a test that proves it done.

### Spec sheet

| Item | Decision |
| --- | --- |
| Product | auctum-platform: AUCTUM Field (Android and PWA) paired with the Importer's Desk (web), served under auctum.coffee |
| Users | Collectors, QC leads, auditors and exporters at origin (Vietnam); importers, their compliance staff and their buyers in the EU and US |
| Repo | `marcusdax/auctum-platform`, a pnpm workspace; `auctum-field-instrument` moves in as `apps/field` with its history |
| Front end | React 19, Vite, TypeScript strict; Astryx design system themed with AUCTUM tokens; Capacitor 6 for Android |
| Back end | TypeScript on Node 24 (Fastify) for ingest and desk API; Python 3.12 (FastAPI) for vision, OCR, earth observation, forecasting and the AG-UI assistant |
| Data | Firestore origin store (field, per ADR 0002); PostgreSQL 16 tenant vault with row-level security (desk); object storage keyed by SHA-256 for photos and documents |
| Messaging | Transactional outbox in Postgres, published to Google Pub/Sub; consumers are idempotent by `eventId` |
| Hosting | Google Cloud Run in `asia-southeast1` (origin) and `europe-west1` (desk); Webflow for auctum.coffee marketing and public `/scan/:lot` pages |
| Evidence | SHA-256 hash chain with Merkle seals (existing `chain.ts`); hybrid Ed25519 and ML-DSA-87 signatures added in Sprint 1 |
| AI | All model calls go through one relay that strips personal data and logs model id, prompt hash and response hash as evidence |
| Money | Decimal strings in JSON, `numeric(14,4)` in SQL; never floats; working is shown on every figure |
| Quality bar | Unit, rules, contract and end-to-end tests in CI; WCAG 2.2 AA; p95 desk page under 1.5 s; packet sync under 30 s on 2G |
| Release | Every merge to `main` deploys to staging; production by tagged release with a feature flag per desk tool |
| Done when | An importer opens the desk, sees a sealed container with its plot proofs, files its due diligence statement, and sends a buyer a Proof Link |

## Product scope

The desk turns sealed field evidence into four outcomes an importer pays for: a filed due diligence statement, a ship or hold decision per lot, proof that farmers were paid the floor, and an offer a buyer can trust. The field app already produces the evidence; the desk is where it is checked, combined and shown.

### Users and their main job

| User | Works in | Main job | First screen |
| --- | --- | --- | --- |
| Collector | Field app | Map plots with consent, log harvests | Plots |
| QC lead | Field app | Weigh, test and grade a lot at intake | Intake |
| Auditor | Field app | Run a checklist visit and issue a report | Audit |
| Exporter | Field app and desk | Attest payments, stuff and seal a container | Container |
| Importer compliance lead | Desk | File the statement; clear or hold lots | Ship / Hold queue |
| Importer trader | Desk | Price lots, send offers, manage exposure | Lots |
| Buyer (roaster) | Proof Link page | Check a claim without seeing farm data | Proof page |
| AUCTUM admin | Desk admin | Create tenants and members, rotate keys | Tenants |

### The twelve desk tools

The tools come from the importer brief, [AUCTUM Importer's Desk: Proof Without Exposure](https://claude.ai/artifact/UFk4REsMNu8q1TDq8k4z4t). Each ships behind its own feature flag.

| Tool | Fed by (field mode) | Output | Sprint |
| --- | --- | --- | --- |
| Operator Filing Desk | Plot Walk, Container | Due diligence statement data for TRACES-NT, plus an offline audit bundle | 0 (pack), 3 (desk) |
| Network Register | Plot Walk | One consented register of farms; duplicate and overlapping plots flagged across all phones | 1 |
| Container Seal | Container Stuffing | Mass-balance check, Merkle root, QR verify view | 2 |
| Ship / Hold gate | All modes | Yes or no per lot with every reason and its remedy | 2 |
| Shipping Document Reader | Desk upload, phone photo | Fields from bill of lading, CMR, phytosanitary and origin certificates, matched to lots | 3 |
| Pass-through Monitor | Payment Attest | Floor and 80% share reconciliation per lot, anomalies flagged | 4 |
| Collector Voice Check | Register codes, consent | Vietnamese phone check-ins on volumes and money received, logged as fingerprints | 4 (pilot) |
| Canopy Watch | Plot Walk polygons | Alert when a plot loses canopy after 31 Dec 2020; opens a review, never an automatic block | 5 |
| False-Forest Appeal Builder | Plot Walk, Harvest Log | Appeal packet: satellite time series, ground points, harvest history | 5 |
| Green Grade Camera | Intake QC tray photos | Defect count by category, offline on the phone; counts by hand stay the grade of record until it passes agreement tests | 6 |
| Sealed Offer Sheet and Proof Link | Container, Payment Attest | Expiring, watermarked offer per buyer; a short proof any buyer can verify | 7 |
| Offer Price Band and Exposure Planner | Contract book, market series | Low, middle and high price per lot; value at risk for a "what if" | 8 |

Ask the Ledger (plain-language questions over the importer's own data) ships in Sprint 8 as a panel on every desk page, not as a separate tool.

### Out of scope for this blueprint

- Roaster and shop doors (Door 02, Door 03) beyond the public proof and `/scan/:lot` pages.
- Payments that move money. The desk records and reconciles payments; it does not send them.
- Automatic filing without a person pressing Submit.

## System architecture

Two apps, one evidence chain, one door between them. The field app writes to the origin store in Vietnam; the ingest service verifies each sealed packet and publishes an event; the desk builds its own tenant vault from those events and never reads the origin store.

_Diagram: auctum-platform architecture (see the living copy)._

The accented boxes are the two places evidence is created and checked. Dashed lines mean a code import, not a network call.

### Service boundaries

| Service | Language | Owns | Talks to |
| --- | --- | --- | --- |
| `apps/field` | TypeScript, Capacitor | Device vault, outbox of sealed packets | Origin store, photo store |
| `services/ingest` | TypeScript, Fastify | Packet verification, register, dedupe | Origin store (read), Postgres outbox (write) |
| `services/desk-api` | TypeScript, Fastify | Lots, containers, filings, offers, decisions | Tenant vault, Python services through the relay |
| `apps/desk` | TypeScript, React 19 | Screens only; no business rules of its own | Desk API |
| `services/relay` | Python, FastAPI | Personal-data stripping, model routing, cost and hash logging | Gemini, OpenRouter or local models (BYOK) |
| `services/vision` | Python | Defect model training and export; document OCR | Roboflow, object storage |
| `services/eo` | Python | Canopy series per plot, appeal packets | Copernicus STAC catalogue |
| `services/forecast` | Python | Price bands, exposure scenarios | Tenant vault (read-only role) |
| `services/assistant` | Python | AG-UI stream for Ask the Ledger | Relay, tenant vault (read-only role) |

### How the field pairs with the desk

1. **Pairing.** A desk admin creates a tenant and issues a pairing code. The field app scans it, stores the tenant id and its public key in the device vault, and creates a device key pair in the Android Keystore. The desk registers the device's public key.
2. **Sealing.** Each field mode seals a packet (records plus Merkle root) and signs the root with the device key. Nothing changes in the existing slice logic.
3. **Upload.** The field outbox retries with exponential backoff. Each packet carries an `Idempotency-Key` equal to its Merkle root, so a retry never creates a duplicate.
4. **Verification.** Ingest recomputes every hash and the root, checks the signature against the registered device, and checks the register (overlaps, unknown farmer codes). A failed packet is stored as rejected with its reason, and the field app shows the reason and the remedy.
5. **Events.** Accepted packets write one outbox row in the same transaction; a relay publishes it to Pub/Sub. The desk consumes `plot.sealed`, `intake.graded`, `audit.sealed`, `payment.attested`, `container.sealed`, keyed by `eventId`, so a repeated delivery is ignored.
6. **Back to the field.** The desk sends decisions back the same way (`lot.held`, `register.updated`), so a collector's phone sees overlaps found on other phones.

### Why this shape

- **A modular monolith per side, not microservices.** Ingest and desk API are each one deployable. The Python services are split only where the runtime differs (GPU, large libraries).
- **Events between sides, not shared tables.** Farmer files stay in the origin store, which keeps the Vietnam data-residency decision in one place.
- **The chain is the contract.** Both apps import `packages/chain`; a packet that verifies on the phone verifies on the server with the same code.

## Domain model, schema and API contracts

The desk stores facts it received (packets, events) separately from decisions people made (holds, filings, offers). Facts are append-only; decisions are new rows that point at the facts they rest on. Every table carries `tenant_id`, and row-level security filters on it.

### House rules every agent follows

1. Money is `numeric(14,4)` in SQL and a decimal string in JSON. Weights are integer grams.
2. No polymorphic foreign keys. A row that can point at a lot or a container has two nullable columns and a check that exactly one is set.
3. Evidence, events and audit rows are insert-only; a correction is a new row that names the one it corrects.
4. A blocked state always carries a reason code, a sentence a person can read, and a remedy.
5. Every computed figure stores its working (inputs and formula version) next to the result.
6. Decisions that need a person are flagged, never assumed: the code raises `DecisionNeeded` with the question.

### Bounded contexts

| Context | Aggregates | Lives in |
| --- | --- | --- |
| Evidence | Packet, Record, Seal, DeviceKey | `packages/chain`, ingest |
| Register | Actor (register code only), Plot, PlotVersion, Overlap | ingest, mirrored to vault |
| Trade | Lot, Intake, Container, Contract, Buyer | desk API |
| Compliance | Filing (due diligence statement), CanopyAlert, Appeal, Decision (ship or hold) | desk API |
| Payments | PaymentAttest, Reconciliation | desk API |
| Disclosure | Offer, ProofLink, Grant | desk API |
| Tenancy | Tenant, Member, Role, PairingCode | desk API, admin only |

### Core tables (desk vault, first migration)

```sql
create table tenant (id uuid primary key, name text not null, plan text not null check (plan in ('exporter','import_house','trading_desk')), created_at timestamptz not null default now());

create table member (id uuid primary key, tenant_id uuid not null references tenant, auth_uid text not null unique, role text not null check (role in ('admin','compliance','trader','viewer')));

create table device (id uuid primary key, tenant_id uuid not null references tenant, public_key_ed25519 bytea not null, public_key_mldsa bytea, paired_at timestamptz not null, revoked_at timestamptz);

create table packet (merkle_root char(64) primary key, tenant_id uuid not null references tenant, device_id uuid not null references device, kind text not null, sealed_at timestamptz not null, received_at timestamptz not null default now(), status text not null check (status in ('accepted','rejected')), reject_code text, reject_reason text, records jsonb not null);

create table plot (id text primary key, tenant_id uuid not null references tenant, farmer_code text not null, area_ha numeric(10,4) not null, geometry_sha256 char(64) not null, packet_root char(64) not null references packet, practice boolean not null default false);

create table lot (id text primary key, tenant_id uuid not null references tenant, net_g bigint not null check (net_g > 0), grade text, intake_root char(64) references packet, eu_traceable boolean not null);

create table lot_plot (lot_id text not null references lot, plot_id text not null references plot, primary key (lot_id, plot_id));

create table container (id text primary key, tenant_id uuid not null references tenant, iso6346 char(11) not null, scale_g bigint not null, seal_root char(64) not null references packet);

create table container_lot (container_id text not null references container, lot_id text not null references lot unique, primary key (container_id, lot_id));

create table decision (id uuid primary key, tenant_id uuid not null references tenant, lot_id text references lot, container_id text references container, verdict text not null check (verdict in ('ship','hold')), reasons jsonb not null, decided_by uuid references member, decided_at timestamptz not null default now(), supersedes uuid references decision, check ((lot_id is null) <> (container_id is null)));

create table filing (id uuid primary key, tenant_id uuid not null references tenant, container_id text not null references container, status text not null check (status in ('draft','ready','submitted','accepted','rejected')), traces_reference text, payload jsonb not null, payload_sha256 char(64) not null, submitted_by uuid references member, submitted_at timestamptz);

create table payment_attest (id uuid primary key, tenant_id uuid not null references tenant, lot_id text not null references lot, farmer_code text not null, paid_usd numeric(14,4) not null, floor_usd numeric(14,4) not null, share_pct numeric(7,4) not null, packet_root char(64) not null references packet);

create table outbox (event_id uuid primary key, tenant_id uuid not null, topic text not null, payload jsonb not null, created_at timestamptz not null default now(), published_at timestamptz);

alter table lot enable row level security;
create policy lot_tenant on lot using (tenant_id = current_setting('app.tenant_id')::uuid);
-- the same policy on every tenant table; a CI test fails if a table with tenant_id has none
```

### Events (Pub/Sub topics, JSON, versioned)

| Topic | Producer | Key fields | Consumers |
| --- | --- | --- | --- |
| `plot.sealed.v1` | ingest | plotId, farmerCode, areaHa, geometrySha256, root | register, Canopy Watch, Filing Desk |
| `intake.graded.v1` | ingest | lotId, netG, grade, defects, plotIds, root | lot ledger, Green Grade training set |
| `audit.sealed.v1` | ingest | visitId, outcome, findings\[\], root | Ship / Hold gate |
| `payment.attested.v1` | ingest | lotId, farmerCode, paidUsd, floorUsd, sharePct, root | Pass-through Monitor |
| `container.sealed.v1` | ingest | containerId, iso6346, scaleG, lotIds, root | Container Seal, Filing Desk, Proof Link |
| `lot.decided.v1` | desk API | lotId, verdict, reasons\[\] | field app, notifications |
| `canopy.alert.v1` | eo | plotId, lossHa, sceneDates, confidence | Ship / Hold gate, review queue |
| `filing.submitted.v1` | desk API | filingId, containerId, payloadSha256 | audit log |

Every event has `eventId`, `tenantId`, `occurredAt`, `schemaVersion`. Schemas live in `packages/contracts` as Zod definitions and JSON Schema; a contract test fails the build if a producer and consumer disagree.

### Desk API (REST, `/v1`, OpenAPI 3.1)

| Method and path | Purpose | Notes |
| --- | --- | --- |
| `POST /v1/packets` | Field upload | `Idempotency-Key` = Merkle root; 201 accepted, 422 rejected with code, reason, remedy |
| `POST /v1/pairing-codes` | Create a device pairing code | Admin only; expires in 15 minutes |
| `GET /v1/lots?status=&cursor=` | Lot ledger | Keyset pagination |
| `GET /v1/lots/{id}/gate` | Ship / Hold verdict with reasons | Pure function of current facts; cached by fact version |
| `POST /v1/lots/{id}/decisions` | Record a person's ship or hold | Needs `compliance` role |
| `GET /v1/containers/{id}` | Seal, mass balance, lots, plot proofs | Includes the QR payload |
| `POST /v1/containers/{id}/filings` | Build a due diligence statement draft | Returns the payload and its SHA-256 |
| `POST /v1/filings/{id}/submit` | Submit to TRACES-NT | Person presses Submit; idempotent |
| `POST /v1/documents` | Upload a shipping document for reading | Returns extracted fields and mismatches |
| `GET /v1/reconciliations?lotId=` | Floor and share working per farmer code |  |
| `POST /v1/offers` | Sealed Offer Sheet for a buyer | Returns an expiring link and the watermark id |
| `GET /p/{proofId}` | Public Proof Link page | No login; shows only granted claims |

Errors follow RFC 9457 problem details with an added `remedy` field.

## Security, privacy, AI and connector use

No farmer name, phone number, bank detail or raw coordinate leaves the origin store, and no model ever sees one. The desk works from register codes, geometry fingerprints, results and proofs. Every external tool below is placed where it adds value under that rule.

### Security controls

| Control | How | Checked by |
| --- | --- | --- |
| Tenant isolation | Postgres row-level security on every tenant table; `app.tenant_id` set per request from the verified token | CI test that fails on any tenant table without a policy; cross-tenant attack tests |
| Origin store rules | Existing Firestore rules, extended to intakes, audits, payments and containers | Emulator rules tests (21 today, target 60) |
| Device trust | Pairing code, Keystore key pair, Ed25519 and ML-DSA-87 signature on every seal root | Ingest rejects unsigned or revoked-device packets |
| Sign-in | Firebase Authentication with email verification for desk users; passkeys in Sprint 9 | Rules and API tests |
| Secrets | Google Secret Manager; no keys in the repo; secret scanning on every push | GitHub secret scanning, `gitleaks` in CI |
| Audit trail | Every decision, filing and grant writes an insert-only audit row | Nightly hash-chain check of the audit table |
| Buyer links | Offer and Proof links expire, carry a per-buyer watermark id and log each open | End-to-end test |

The live API keys found earlier in the experts PDF (pages 50 and 51) must be rotated before any service in this plan is deployed.

### Where each resource is used

| Resource | Used for | Sprint | Guardrail |
| --- | --- | --- | --- |
| [k-dense-byok](https://github.com/marcusdax/k-dense-byok) `masternex/auctum/agui_endpoint.py` | AG-UI streaming endpoint for Ask the Ledger, with BYOK model routing and cost metadata | 8 | Read-only database role; relay strips personal data first |
| k-dense-byok `masternex/intel/zk_attest.py` | Proof Link attestations (start with signed Merkle proofs; zero-knowledge proofs only where a claim needs them) | 7 | Proof bundles hold hashes and results, never inputs |
| k-dense-byok `masternex/edge/wasm_export.py`, `masternex/auctum/pwa_shell.py` | ONNX export and integrity-checked caching of the defect model for offline use | 6 | Model file verified by SHA-256 before use |
| [vision-ocr-ai-agent-logistics](https://github.com/marcusdax/vision-ocr-ai-agent-logistics) | Shipping Document Reader: OCR and field extraction for bill of lading, CMR, phytosanitary and origin certificates | 3 | Extraction only; a person confirms each mismatch |
| [scientific-agent-skills](https://github.com/marcusdax/scientific-agent-skills): `geomaster`, `geopandas` | Canopy Watch and False-Forest packets | 5 | Alerts open a review; never an automatic hold |
| scientific-agent-skills: `timesfm-forecasting`, `statsmodels`, `statistical-analysis` | Offer Price Band; agreement statistics between the defect model and Q graders | 6, 8 | Bands are advice with their inputs shown |
| [astryx](https://github.com/marcusdax/astryx) | Desk design system (React 19, 150+ accessible components, themes as CSS variables) | 0 | AUCTUM theme package; no forked components |
| [superset](https://github.com/marcusdax/superset) | Analyst dashboards (volume, grades, pass-through, exposure) for Import House and trading-desk plans | 8 | Connects to a read replica with tenant row security; embedded with guest tokens |
| [superpowers](https://github.com/marcusdax/superpowers) | The build method for agents: plans, test-first, review, verification before done | All | See the agent protocol section |
| Roboflow | Label sealed tray photos, train an RF-DETR detection model, evaluate per defect class, export weights | 6 | Tray photos only; no faces or people |
| Hugging Face | Private model and dataset repos for versioned defect weights | 6 | Private repos; weights referenced by SHA-256 |
| ThunderPhone | Collector Voice Check: outbound Vietnamese check-ins (supported as a premium language, 5 cents a minute extra) | 4 | Written consent first; the agent asks for volumes and amounts against register codes only; transcripts reduced to fingerprints |
| Webflow | auctum.coffee pages and public `/scan/:lot` story pages fed from proof cards | 7 | Only granted, zero-personal-data fields are published |
| Figma | Desk screen designs and the AUCTUM token library mapped to Astryx variables | 0 to 2 | Tokens are the single source for both apps |
| Consensus, SciSpace, Wiley Scholar Gateway, Lacuna, nature.com | Evidence for model and method choices (bean defect detection, Sentinel-2 change detection, forecasting) recorded as ADR references | Each sprint's research ticket | Cited in the ADR; no claim without a source |
| Supabase | Fallback host for the tenant vault if Cloud SQL is not chosen | Decision | Same schema and policies either way |
| Vercel, Render | Not used; Cloud Run keeps the stack in one cloud with Pub/Sub and Gemini |  |  |

Tortellini CNC intelligence is not reachable from this workspace; it is left out until its interface is known.

### AI relay rules

1. Every model call goes through `services/relay`; services hold no provider keys.
2. The relay removes names, phone numbers, bank details and coordinates, and refuses a request that still matches those patterns.
3. It logs model id, prompt SHA-256, response SHA-256, tokens and cost as an evidence record.
4. Models explain; rules decide. A ship or hold verdict, a grade of record and a filing come from tested code, never from a model's answer.
5. Generated images are labelled as generated and never enter the evidence chain.

## Front end and design system

One token set drives both apps: the field app keeps its large, glove-friendly controls, and the desk uses Astryx components themed with the same colours and type. The desk is a work tool for people clearing containers against a deadline, so every screen leads with what is blocked and what to do next.

### Tokens

`packages/tokens` holds the AUCTUM brand values already used in the decks and field app (sand linen, oxblood red, sage, deep green, slate, gold, roaster brown) as CSS custom properties. An Astryx theme package maps them onto Astryx variables. The field app's Tailwind v4 theme reads the same file. Contrast is checked in CI: every text and background pair must reach 4.5:1, or 3:1 for text 18.66 px bold and larger.

### Desk screens

| Screen | Leads with | Key components | Chart |
| --- | --- | --- | --- |
| Ship / Hold queue (home) | Lots on hold, each with its reason and remedy | Table with status chips, side panel | None; the queue is the view |
| Lot | Gate verdict, then plots, intake, payments, audit | Tabs, proof cards, working shown inline | Defect counts by category (bars) |
| Container | Seal status, mass balance, QR | Proof cards, verify button | Lot weights against container weight (bullet bar) |
| Filing Desk | What is missing before Submit | Checklist, payload preview with SHA-256 | None |
| Network Register | Overlaps and duplicates to resolve | Map (MapLibre, plot outlines from fingerprinted GeoJSON in the vault), list | None |
| Canopy Watch | Plots with open alerts | Map, scene pair viewer | Canopy index per plot over time (line, 31 Dec 2020 marked) |
| Pass-through | Lots below floor or share | Reconciliation table with working | Paid against floor per farmer code (dot plot) |
| Offers and Proofs | Live links, opens, expiry | Table, grant editor | None |
| Exposure Planner | Value at risk for the chosen scenario | Scenario form | Exposure by buyer (sorted bars) |
| Ask the Ledger | Answer with the query and rows it used | Streaming panel (AG-UI) | Inline chart when the answer is a series |

### Rules for every screen

- A blocked item shows its reason and remedy in the row, not behind a click.
- Numbers right-aligned, units in headers, working one click away.
- Keyboard first: every action reachable by keyboard; focus visible.
- Charts: one accent colour for the thing that needs action, the rest neutral; dark mode from the same tokens.
- Performance budget: under 200 KB of JavaScript for the first desk screen; maps and charts load on demand.
- Copy: plain English for importers; the field app stays bilingual Vietnamese and English.

### Public pages

The Proof Link page and `/scan/:lot` story page are static, fast and readable on a phone: claim, verdict, date, and a Verify button that re-checks the proof in the browser. Webflow hosts the marketing site; the proof pages are served by the desk so they cannot drift from the evidence.

## Multi-sprint blueprint

Ten sprints. Sprint 0 is short and aimed at one date: a filing pack an importer can use on 30 December 2026. Sprint 2 closes the field app's step 7: the desk shows a sealed container with its plot proofs. Each later sprint adds one or two desk tools behind flags.

_Diagram: sprint timeline, EUDR date marked (see the living copy)._

Sprint 0 runs over the holidays and carries only what the EUDR date needs. Everything else waits for Sprint 1.

### Fix main before Sprint 0

The latest commit on the field repo's `main` (15cc522, 11 Dec 2026, Gemini audio transcription and EUDR analysis) fails CI. These three tickets come first:

1. **Type check.** `src/components/auctum/OfflineOriginMap.tsx` declares map layer classes that do not extend a Leaflet class (TS4112, TS2339 at lines 70 to 396). Unit tests still pass (68), so only the type check blocks the build and the APK release.
2. **Relay.** `POST /api/audio/analyze` sends farmer voice memos straight to Gemini. Move it behind `services/relay` so names and phone numbers are stripped and the call is logged as evidence; until then, keep it off in production.
3. **Config and rules.** The commit restores `firebase-applet-config.json` for an AI Studio project and rewrites `firestore.rules` (108 lines). Confirm which Firebase project is production, keep web config out of the repo (environment variables), and re-run the 21 rules tests against the new rules.

### Sprint by sprint

| Sprint | Goal | Tickets (main files) | Done when |
| --- | --- | --- | --- |
| 0 | Monorepo and an EUDR filing pack | Create `auctum-platform` (pnpm workspace); move the field repo in as `apps/field` with history; extract `packages/chain` and `packages/domain`; `tools/filing-pack` CLI that turns sealed plot packets and a container's lots into GeoJSON (six decimals, polygons over 4 ha, points up to 4 ha) plus a CSV of due diligence statement fields; CI for the workspace | A real container's plots export as a pack that a compliance lead enters into TRACES-NT by hand; field tests (54 unit, 21 rules) still pass |
| 1 | Desk sync and the shared register | Device pairing and Keystore signing; field outbox with retries; `services/ingest` with packet verification and idempotency; Postgres schema v1 and row security; Pub/Sub outbox relay; Network Register with cross-phone overlap checks; `register.updated` back to phones | A packet uploaded twice is stored once; a tampered packet is rejected with its reason on the phone; an overlap drawn on phone A shows on phone B |
| 2 | Lots, Ship / Hold gate, Container Seal | `apps/desk` shell (React 19, Astryx, AUCTUM theme, sign-in); lot ledger; gate rules in `packages/domain/gate.ts` with every reason code; container page with mass balance and QR verify | The desk shows a sealed container with its plot proofs (field step 7 done); every hold names its remedy |
| 3 | Filing Desk and Shipping Document Reader | Filing drafts with payload SHA-256; TRACES-NT connector (API if access is granted, otherwise guided entry with copy fields); `services/vision` OCR route adapted from the logistics repo; mismatch rules for weight, marks, container number | A compliance lead files one container end to end; a bill-of-lading photo with a wrong container number is flagged |
| 4 | Pass-through Monitor and Collector Voice Check pilot | Reconciliation per lot and farmer code with working; anomaly flags (rules first, then a score); ThunderPhone agent in Vietnamese with a consent script, register codes only, transcripts reduced to fingerprints | Reconciliation matches the field app's figures to the cent on the pilot lots; 10 consented check-in calls logged |
| 5 | Canopy Watch and False-Forest Appeal Builder | `services/eo`: Sentinel-2 scenes via STAC per plot, cloud masking, canopy index series, change after 31 Dec 2020; review queue; appeal packet PDF | Alerts on three known test plots match a manual check; no alert holds a lot without a person |
| 6 | Green Grade Camera | Export sealed trays to Roboflow; label; train RF-DETR (nano first); per-class evaluation; ONNX export, SHA-256 manifest; offline inference in the field app beside hand counts | On 200 held-out trays the model's grade agrees with Q graders at least as well as two graders agree with each other; hand counts stay the grade of record until you approve |
| 7 | Sealed Offer Sheet and Proof Link | Offers with grants, expiry and watermark; signed Merkle proofs for claims; public proof page with in-browser verify; Webflow `/scan/:lot` fed from proof cards | A buyer verifies "floor paid on every lot" for a container without seeing a farmer code |
| 8 | Offer Price Band, Exposure Planner, Ask the Ledger | TimesFM bands with inputs shown; scenario engine over the contract book; AG-UI assistant from `agui_endpoint.py` on a read-only role; Superset dashboards for paid plans | Ask the Ledger answers 20 scripted questions with the SQL it ran; no answer reaches another tenant's rows |
| 9 | Hardening and launch | Load test at 10 times harvest peak; chaos tests on Pub/Sub and ingest; external penetration test; passkeys; key rotation runbook; billing for the three plans; on-call runbooks | Pen-test findings rated high are closed; a restore from backup is rehearsed; the first paying importer is live |

### Each sprint, every time

- Day 1: a research ticket records sources for any new method in an ADR (Consensus, SciSpace or Wiley for papers; the repo docs for code).
- Tickets are written as failing tests first, then code.
- Demo on the last Thursday; release notes and the field app version bump on Friday.
- Metrics reviewed: lead time per ticket, escaped defects, p95 latency, packets rejected and why.

## Agent build-out protocol

Agents build; people approve anything that cannot be undone. One lead agent owns each sprint, breaks it into tickets, hands tickets to specialist agents, and merges only what passes review and the done-when test. The repo's `AGENTS.md` carries this section so every agent reads it before its first change.

### Roles

| Role | Agent or skill | Owns | Must not |
| --- | --- | --- | --- |
| Sprint lead | `superpowers:writing-plans`, `superpowers:subagent-driven-development` | Ticket plan, order, merges | Merge its own unreviewed code |
| Domain engineer | `feature-dev:code-architect`, `backend-design:component-architect` | `packages/domain`, `packages/chain`, desk API | Change a rule without a failing test first |
| Schema reviewer | `backend-design:schema-reviewer`, `backend-design:review-migration` | Every migration | Approve a migration that locks a large table or drops data |
| Security reviewer | `backend-design:security-reviewer`, `agentic-council:Guardian` | Row security, rules, relay, secrets | Skip the cross-tenant tests |
| Front-end engineer | `frontend-design`, Astryx CLI docs, Figma | `apps/desk`, `packages/tokens` | Add colours outside the tokens |
| Mobile engineer | `agentic-council:Pathfinder` | `apps/field`, Capacitor, offline | Weaken device storage or permissions |
| Data and ML engineer | Roboflow skills, `scientific-agent-skills` | `services/vision`, `services/eo`, `services/forecast` | Ship a model without per-class evaluation |
| Researcher | Consensus, SciSpace, Wiley, Lacuna | Sources for each ADR | State a method claim without a citation |
| QA engineer | `superpowers:verification-before-completion`, Playwright | End-to-end and contract tests | Mark done without running the test |
| Code reviewer | `code-review:code-review`, `feature-dev:code-reviewer` | Every pull request | Approve its own author's work |

### Ticket template

```markdown
## <Verb> <thing> (Sprint N)
Why: <business outcome in one line>
Files: <paths>
Test first: <the failing test, by name, and what it asserts>
Done when: <observable result>
Out of scope: <what not to touch>
Decisions needed: <questions for a person, or none>
```

### Definition of done

- [ ] Failing test written first, now passing; coverage of new domain code at least 90%
- [ ] Typecheck, lint, unit, rules, contract and end-to-end tests green in CI
- [ ] Migration reviewed; rollback written and tried on a copy
- [ ] Every blocked state has a reason code, a sentence and a remedy
- [ ] Money and weights follow the house rules; working stored
- [ ] No personal data in logs, events or model calls (CI scan passes)
- [ ] Screens meet WCAG 2.2 AA (axe check) and the performance budget
- [ ] Feature flag in place; release note written
- [ ] Reviewed by a different agent and, for security or money changes, by a person

### Stop and ask a person before

1. Deploying to production, or changing production data.
2. Submitting a filing to TRACES-NT or sending any message to a buyer, farmer or collector.
3. Placing an outbound phone call.
4. Changing a grading table, price floor, pass-through share, moisture band or tolerance.
5. Adding a dependency with a non-permissive licence, or any paid service.
6. Deleting anything: files, branches, tables, records.

### Repo layout agents work in

```text
auctum-platform/
  apps/field          AUCTUM Field (moved in with history)
  apps/desk           Importer's Desk web
  packages/chain      hash chain, Merkle seals, signatures
  packages/domain     EUDR, intake, audit, payment, container, gate rules
  packages/contracts  event and API schemas (Zod, JSON Schema, OpenAPI)
  packages/tokens     AUCTUM design tokens
  services/ingest     packet verification and outbox
  services/desk-api   desk REST API
  services/relay      AI relay (Python)
  services/vision     defect model and OCR (Python)
  services/eo         earth observation (Python)
  services/forecast   price bands and scenarios (Python)
  services/assistant  AG-UI Ask the Ledger (Python)
  tools/filing-pack   Sprint 0 CLI
  infra/              Terraform for Cloud Run, Pub/Sub, Cloud SQL, buckets
  docs/adr/           decisions, numbered from 0005
  AGENTS.md           this protocol
```

## Decisions needed and risks

Four decisions block Sprint 0 and Sprint 1; the rest can wait for the sprint that uses them. Agents raise each one as a `DecisionNeeded` and build around it, as the field app already does for the moisture band.

### Decisions

| Decision | Recommendation | Blocks |
| --- | --- | --- |
| Create the `auctum-platform` repo and move the field app in with history | Yes; the field repo becomes read-only with a pointer | Sprint 0 |
| Google Cloud and Firebase project for production | One Google Cloud organisation, separate projects for origin and desk | Sprint 0 |
| Tenant vault host | Cloud SQL for PostgreSQL in `europe-west1` (Supabase as fallback) | Sprint 1 |
| Who signs a seal: device, person or tenant key | Device key signs; person's sign-in is recorded in the packet | Sprint 1 |
| Origin store in Vietnam: Firestore Singapore or an in-country host | Counsel's call under Decree 13/2023; code keeps it behind one interface | Sprint 1 |
| TRACES-NT access: API or guided manual entry | Apply for API access now; build guided entry first | Sprint 3 |
| Moisture band, Robusta defect table, 0.5% tolerances, audit deadlines | Carry over from the field app's open list | Sprints 2 and 6 |
| Collector Voice Check consent wording | Native-speaker and counsel review before any call | Sprint 4 |
| Superset hosting for paid plans | Managed Superset on Cloud Run, read replica only | Sprint 8 |

### Risks

| Risk | Effect | Mitigation |
| --- | --- | --- |
| Sprint 0 falls over the holidays | Filing pack late for 30 December | Pack is a CLI, not a desk; manual TRACES-NT entry is the fallback |
| TRACES-NT API access is slow or refused | Filing Desk stays semi-manual | Guided entry with copy fields and a checklist; the payload hash still seals what was filed |
| Too few sealed trays to train the defect model | Green Grade Camera slips | Hand counts stay the grade of record; train when 1,000 labelled trays exist |
| Sentinel-2 cloud cover over Central Highlands plots | Gaps in Canopy Watch | Longer windows, cloud masking, and the alert says when data was too thin to judge |
| Personal data leaks through a model prompt | Breach of farmer trust and law | Relay strips and refuses; CI scan; prompts stored only as hashes |
| Agent work drifts from the house rules | Rework and defects | AGENTS.md, ticket template, review by a second agent, person review for money and security |

## Sources

- [Delay until December 2026 and other developments in the implementation of the EUDR Regulation](https://trade.ec.europa.eu/access-to-markets/en/news/delay-until-december-2026-and-other-developments-implementation-eudr-regulation), European Commission Access2Markets
- [AUCTUM Importer's Desk: Proof Without Exposure](https://claude.ai/artifact/UFk4REsMNu8q1TDq8k4z4t) (tool list and plans)
- [marcusdax/auctum-field-instrument](https://github.com/marcusdax/auctum-field-instrument), v0.7.0: `docs/PLAN.md`, `docs/ARCHITECTURE.md`, `docs/IMPORTER_DESK_GEMINI.md`
- [marcusdax/k-dense-byok](https://github.com/marcusdax/k-dense-byok): `masternex/auctum/agui_endpoint.py`, `masternex/intel/zk_attest.py`, `masternex/edge/wasm_export.py`, `masternex/auctum/pwa_shell.py`
- [marcusdax/vision-ocr-ai-agent-logistics](https://github.com/marcusdax/vision-ocr-ai-agent-logistics), [marcusdax/scientific-agent-skills](https://github.com/marcusdax/scientific-agent-skills), [marcusdax/astryx](https://github.com/marcusdax/astryx), [marcusdax/superset](https://github.com/marcusdax/superset), [marcusdax/superpowers](https://github.com/marcusdax/superpowers)
- ThunderPhone supported-languages list (Vietnamese, premium tier), read 11 December 2026
