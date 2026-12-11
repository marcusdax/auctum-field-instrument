# Fieldwright Firestore Security Specification

## 1. Data Invariants
1. **Strict Ownership**: Every document under `/users/{userId}` and its nested collections (`parcels`, `packets`, `photos`) belongs strictly to `userId == request.auth.uid` with `request.auth.token.email_verified == true`.
2. **No Cross-User PII Leakage**: User email and display name live only under `/users/{userId}`, readable and writable exclusively by the matching UID.
3. **Photo Manifest Relational Integrity**: A `PhotoManifest` at `/users/{userId}/packets/{packetId}/photos/{photoId}` cannot exist without a valid parent `SealedPacket` owned by `userId` (`get(...)` Master Gate).
4. **Merkle & Audit Immutability**: Once a `SealedPacket` is sealed (`merkle` matches `^[a-f0-9]{64}$`), `merkle`, `records` counts, `ownerId`, `jobId`, and `createdAt` cannot be rewritten; once `atlasFiled == true` (terminal state), no further client updates are permitted.
5. **Bounded Payloads**: No base64 image blobs in Firestore. All strings have explicit max lengths matching `firebase-blueprint.json`.
6. **Temporal Integrity**: `createdAt` and `updatedAt` must equal `request.time` on creation, and `updatedAt` must equal `request.time` on updates with immutable `createdAt`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Be Rejected)
1. **Unauthenticated read/write** to `/users/uid1/packets/pkt1` (`request.auth == null`).
2. **Unverified email write** (`request.auth.token.email_verified == false`) attempting to create `/users/uid1`.
3. **Self-assigned admin role** (`{ "role": "admin", ... }`) in `/users/uid1`.
4. **Cross-user PII read** (`uid2` calling `get` on `/users/uid1`).
5. **Owner spoofing** (`uid2` creating `/users/uid1/packets/pkt1` or `/users/uid2/packets/pkt1` with `ownerId: "uid1"`).
6. **Shadow/ghost field injection** (`{ ..., "isVerifiedByAdmin": true }`) on packet creation or update.
7. **ID poisoning** (`packetId` containing `/` or spaces or > 128 chars).
8. **Malformed Merkle hash** (`merkle: "not-a-sha256"` failing `^[a-f0-9]{64}$`).
9. **Spoofed timestamp** (`createdAt` set to a backdated client timestamp instead of `request.time`).
10. **Terminal state bypass** (`atlasFiled: true` packet modified back to `atlasFiled: false` or altered `squares`).
11. **Orphaned photo manifest** (`PhotoManifest` written under a nonexistent or non-owned parent `packetId`).
12. **Blanket list scraping** (`uid2` listing `/users/uid1/packets` or `/users/uid1/parcels`).
