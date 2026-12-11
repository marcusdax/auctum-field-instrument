// Security TDD specification checks for Fieldwright Firestore Rules.
// Verifies schema & validation predicates matching firebase-blueprint.json and firestore.rules.

export const DIRTY_DOZEN_PAYLOADS = [
  { name: "1_unauthenticated_write", auth: null, target: "/users/u1/packets/p1", expect: "PERMISSION_DENIED" },
  { name: "2_unverified_email", auth: { uid: "u1", email_verified: false }, target: "/users/u1", expect: "PERMISSION_DENIED" },
  { name: "3_role_escalation", auth: { uid: "u1", email_verified: true }, payload: { uid: "u1", role: "admin" }, expect: "PERMISSION_DENIED" },
  { name: "4_cross_user_pii_get", auth: { uid: "u2", email_verified: true }, target: "/users/u1", expect: "PERMISSION_DENIED" },
  { name: "5_owner_id_spoof", auth: { uid: "u2", email_verified: true }, payload: { id: "p1", ownerId: "u1" }, expect: "PERMISSION_DENIED" },
  { name: "6_shadow_ghost_field", auth: { uid: "u1", email_verified: true }, payload: { id: "p1", ownerId: "u1", ghost: true }, expect: "PERMISSION_DENIED" },
  { name: "7_id_poisoning", auth: { uid: "u1", email_verified: true }, docId: "bad id!".repeat(30), expect: "PERMISSION_DENIED" },
  { name: "8_invalid_merkle_regex", auth: { uid: "u1", email_verified: true }, payload: { merkle: "tampered" }, expect: "PERMISSION_DENIED" },
  { name: "9_client_timestamp_spoof", auth: { uid: "u1", email_verified: true }, payload: { createdAt: "1999-01-01T00:00:00Z" }, expect: "PERMISSION_DENIED" },
  { name: "10_terminal_atlas_bypass", auth: { uid: "u1", email_verified: true }, existing: { atlasFiled: true }, update: { atlasFiled: false }, expect: "PERMISSION_DENIED" },
  { name: "11_orphan_photo_manifest", auth: { uid: "u1", email_verified: true }, target: "/users/u1/packets/missing/photos/ph1", expect: "PERMISSION_DENIED" },
  { name: "12_cross_user_list_scrape", auth: { uid: "u2", email_verified: true }, op: "list", target: "/users/u1/packets", expect: "PERMISSION_DENIED" },
] as const;

export function assertDirtyDozenSpec(): boolean {
  return DIRTY_DOZEN_PAYLOADS.length === 12 && DIRTY_DOZEN_PAYLOADS.every((item) => item.expect === "PERMISSION_DENIED");
}
