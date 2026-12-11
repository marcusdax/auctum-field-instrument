# Architecture

## 1. Shape

```
Phone (PWA / Capacitor Android)                Cloud
┌──────────────────────────────┐    outbox     ┌────────────────────────────┐
│ Modes (React)                │ ───────────▶  │ Ingest API (Express → Run) │
│ src/auctum  domain checks    │   when online │  verify chain, dedupe      │
│ src/field/chain  hash chain  │               ├────────────────────────────┤
│ Edge models (ONNX / WASM)    │               │ Origin store (in-country)  │ farmer PII, plot geometry
│ Local store + record outbox  │               │ Tenant vault (importer)    │ lots, prices, buyers
└──────────────────────────────┘               │ Ledger (append-only)       │ hashes, Merkle roots
                                               └──────────┬─────────────────┘
                                                          │ events
                                               ┌──────────▼─────────────────┐
                                               │ Importer's Desk            │
                                               └────────────────────────────┘
```

## 2. Domain model (v1)

| Entity | Key fields | Owner |
| --- | --- | --- |
| Farmer | id, name, phone, consent state | Farmer (origin store) |
| Plot | id, farmerId, geometry, declaredAreaHa, measuredAreaHa, checks | Farmer (origin store) |
| Visit | id, mode, actor, plotId or lotId, records[] | Actor's tenant |
| Lot | id, plotIds[], grams, cupScore, verified, intake results | Importer tenant |
| Payment | lotId, paidToFarmer, shareToFarmer, shareToCollector (decimal strings) | Importer tenant |
| Container | id, lotIds[], scaleKg, seal result, merkleRoot | Importer tenant |
| EvidenceRecord | seq, kind, at, body, prev, hash | Append-only ledger |

House rules apply: decimal money, never integer columns; no polymorphic foreign keys (a Visit has a nullable `plotId` and a nullable `lotId` with a check constraint, not a `subjectType` + `subjectId` pair); append-only event logs; idempotent writes.

## 3. Evidence chain

`src/field/chain.ts` hash-chains each record: `hash = SHA-256(canon({seq, kind, at, body, prev}))`, sealed with a Merkle root. AUCTUM adds six kinds: `PLOT_WALK`, `HARVEST`, `INTAKE_QC`, `AUDIT_FINDING`, `PAYMENT_ATTEST`, `CONTAINER_STUFF`. Bodies hold measurements and references, never raw personal data; photos are referenced by their SHA-256.

Next step: sign each seal with the MASTERNEX hybrid Ed25519 + ML-DSA-87 key so the desk can verify packets offline.

## 4. Sync and messaging

- **Outbox on the device.** Each sealed packet joins a local queue. The record hash is the idempotency key, so a resend never duplicates.
- **Small first, heavy later.** Geometry and records go on any signal; photos wait for Wi-Fi or a user override.
- **Ingest verifies before it accepts.** The server re-runs `verifyChain` and the `src/auctum` checks; a packet that fails is quarantined with its reason.
- **Events to the desk.** Accepted packets publish `plot.sealed`, `intake.graded`, `payment.attested`, `container.sealed` (Pub/Sub in Google Cloud). The desk consumes them; it never reads the field store directly.

## 5. Storage and privacy

| Data | Where | Why |
| --- | --- | --- |
| Farmer identity, phone, bank details, plot geometry | Origin store in the producing country | Vietnam Law 91/2025/QH15 and Decree 13 consent rules |
| Lots, payments, containers, buyers | Importer tenant vault, row-level isolated | Importer IP and relationships |
| Hashes, Merkle roots, seal signatures | Append-only ledger | Public proof without records |
| Photos | Object storage, keyed by SHA-256, per tenant | Large; referenced by hash from records |

Firestore's nearest region (Singapore) is not inside Vietnam. Whether the origin store can be Firestore or must be an in-country host (the Viettel proposal) is an open question for counsel; the code keeps it behind one interface so either works.

On the device: web storage is not encrypted at rest, so the Android build moves the local store to an encrypted SQLite plugin (slice 3).

Gemini and other model calls go through the server, which removes personal data before egress (Sovereign Shield pattern). Farmer names, phones and coordinates are never sent to a model.

## 6. Sizing (back of the envelope)

One import house, one season: 3,000 farms, 40 collectors, 200 audits, 60 containers.

| Item | Per unit | Count | Total |
| --- | --- | --- | --- |
| Plot geometry (200 vertices × ~40 B) | 8 KB | 3,000 | 24 MB |
| Evidence records (~1 KB) | 50 per farm | 150,000 | 150 MB |
| Photos (~300 KB compressed) | 10 per audit or intake | ~5,000 | 1.5 GB |
| Packet sync without photos | ~20 KB | per visit | seconds on 2G |

Peak load is harvest: 40 collectors syncing at dusk is a few hundred packets an hour, well inside one small Cloud Run service. Storage is dominated by photos, so keep them out of the database and deduplicated by hash.

## 7. Open questions

1. In-country hosting for the origin store (Law 91).
2. Which signing key holds a seal: the device, the actor or the tenant.
3. Whether auditors are a separate tenant or a role inside the importer's tenant.
4. Moisture specification conflict carried from AUCTUM docs: 11.0–12.5% or 10.5–12.5%.
