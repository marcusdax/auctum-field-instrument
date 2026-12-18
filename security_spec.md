# AUCTUM Field Security Specification (Firestore Rules Phase 0)

## 1. Data Invariants
1. **Owner & Email Verification**: Writes and reads to `/collectors/{userId}/plots/{plotId}`, `/collectors/{userId}/memos/{memoId}`, `/collectors/{userId}/toolEnablements/{toolId}`, and `/collectors/{userId}/toolActions/{actionId}` require `request.auth != null && request.auth.token.email_verified == true && request.auth.uid == userId`.
2. **PII & Coordinate Isolation**: Sealed plot packets flushed to Firestore MUST NOT contain raw plot coordinates (`geojson`), farmer names, or phone numbers. `farmerRef` and `collectorRef` must match pseudonymous register codes (`^[A-Za-z0-9][A-Za-z0-9-]{2,31}$`).
3. **Append-Only Sealed Evidence & Action Receipts**: Once written, `/collectors/{userId}/plots/{plotId}`, `/collectors/{userId}/toolActions/{actionId}`, `/tenants/{t}/plots/{plotId}`, and `/tenants/{t}/plots/{plotId}/corrections/{correctionId}` cannot be updated or deleted (`allow update, delete: if false`). `/collectors/{userId}/toolEnablements/{toolId}` permits owner updates strictly limited to `['enabled', 'sortOrder', 'version', 'updatedAt']` with immutable `toolId` and `ownerId`.
4. **Practice Exclusion**: Practice walks (`demo == true`) are rejected by Firestore rules.
5. **Server Timestamp & Identity Binding**: `uploadedBy == request.auth.uid`, `ownerId == request.auth.uid`, and `uploadedAt == request.time` / `createdAt == request.time` / `updatedAt == request.time`.
6. **Bounded Arrays, Strings & Hashes**: All strings enforce `.size()` limits; `warnings` (`<= 20`), `tags` (`<= 20`), `complianceFlags` (`<= 10`), and `records` (`== 3`) are strictly bounded; `toolActions` require 64-char lowercase hex SHA-256 `idempotencyKey` and `recordHash`.

## 2. Dirty Dozen Attack Payloads (Verified Denied)
1. Unauthenticated write to `/collectors/{uid}/plots/{plotId}` or `/collectors/{uid}/toolActions/{actionId}`.
2. Unverified email token (`email_verified: false`) writing a plot, memo, tool enablement, or tool action.
3. Cross-user access: `uidA` reading, listing, or writing `/collectors/{uidB}/plots/...`, `memos/...`, `toolEnablements/...`, or `toolActions/...`.
4. Spoofed `ownerId` or `uploadedBy` mismatching `request.auth.uid`.
5. Shadow/ghost field injection (`{ ghost: true }`) rejected by `keys().hasOnly(...)`.
6. Malformed document ID or mismatched `plotId` / `memoId` / `toolId` / `actionId`.
7. Invalid or forged `merkleRoot` / `geometrySha256` / `idempotencyKey` / `recordHash` not matching `^[a-f0-9]{64}$` or disagreeing with sealed records.
8. Client-forged `uploadedAt`, `createdAt`, or `updatedAt` timestamp not equal to `request.time`.
9. Attempted `update` or `delete` on a sealed plot packet or append-only `toolActions` receipt, or mutating `ownerId`/`toolId` on `toolEnablements`.
10. Practice walk (`demo: true`) upload attempt.
11. Raw `geojson` or unformatted farmer name (`"Nguyen Van A"`) slipped into `farmerRef`.
12. Unbounded `tags` (`> 20`), oversized `transcript` (`> 12000` chars), or out-of-range `sortOrder` (`> 50`).
