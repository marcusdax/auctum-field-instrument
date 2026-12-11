# Security model (v0.4)

## On the phone

| What | How |
| --- | --- |
| Walks in progress and sealed plots | AES-256-GCM, one device key, slot name bound as associated data (`src/auctum/vault.ts`) |
| Device key, Android app | Held by the Android Keystore through `@aparajita/capacitor-secure-storage`; never in app storage |
| Device key, browser | Non-extractable WebCrypto key in IndexedDB. Protects against reading storage, not against someone with the unlocked browser profile |
| Android backups | Turned off (`allowBackup="false"`, set by CI). The Keystore key is not backed up, so a backup would only be exposure |
| Key lost (reset, reinstall) | Data cannot be read. It is set aside, not deleted, and the collector is told to contact the coordinator |
| v0.2 plain-text saves | Moved into the vault on first launch, checked, then the plain copy is removed |
| Personal data | None stored: farmer and collector register codes only. Names and phone numbers are refused at entry |

## In Firestore (`firestore.rules`, tested in `tests/rules/`)

- **Tenants.** Each import house is `/tenants/{t}`. Membership is `/tenants/{t}/members/{uid}` with one role: `collector`, `auditor`, `qc`, `viewer` or `importer_admin`. Roles are granted only with the Admin SDK or the console.
- **Who can do what.** Members read their own tenant only. Collectors, auditors and admins upload plots. Only admins list the member register.
- **Sealed is final.** Plots and corrections are create-only; no update, no delete. A mistake is fixed by adding a correction (`farmer_request`, `boundary_dispute`, `data_error`, `withdrawal`).
- **Upload checks.** Exact field list; plot ID format and match; register-code format; SHA-256 format; record kinds in order (consent, walk, seal); walk and seal fingerprints match the document; uploader and time set from the server; practice walks refused.
- **No coordinates or names in Firestore.** The plot map stays on the phone until the origin-store decision (hosting in Vietnam) is made. Only its SHA-256 is uploaded.
- **Not checkable in rules:** the hash links themselves. The ingest service re-verifies every chain before the desk trusts it (plan step 7).

Tests: `npm run test:rules` starts the Firestore emulator and runs 21 cases (3 allowed, 18 attacks), using a plot sealed by the app's own code.

## In CI

Every push and pull request: type check, unit tests, rules tests, web build. Android builds and releases run only after those pass. Dependabot proposes action updates and minor, patch and security updates to packages weekly; major package versions are upgraded by hand.

## Known gaps

1. The browser build's key protection is weaker than Android's (above).
2. Debug APKs are published from a **public** repository. They contain no secrets, but anyone can download them.
3. Firebase Authentication setup (who can sign in, email verification) is not configured yet; the rules assume verified emails.
