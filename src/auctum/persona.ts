/**
 * Role-scoped navigation. When the desk pairs a handset it fixes the field role and the modes
 * the handset may use (platform: field_role_modes). The app shows the tools for those modes and
 * hides the rest, so a collector sees plot walks, intake and the vault, not payment attestation
 * or container stuffing. An unpaired handset shows every tool, as before.
 */
export type AppMode = "home" | "plot" | "intake" | "audit" | "pay" | "container" | "vault" | "memos" | "atlas" | "research" | "manual";

/** Tools every handset keeps: home, notes, the vault, the guide and research help. */
const ALWAYS: AppMode[] = ["home", "memos", "vault", "research", "manual"];

/** Which app screens each paired device mode unlocks. */
const BY_DEVICE_MODE: Record<string, AppMode[]> = {
  PLOT_WALK: ["plot", "atlas"],
  HARVEST: ["memos"],
  INTAKE_QC: ["intake"],
  SPECLAB_NIR: ["intake"],
  ORIGIN_AUDIT: ["audit", "atlas"],
  PAYMENT_ATTEST: ["pay"],
  CONTAINER_STUFF: ["container"],
};

/** null = not paired: every tool is shown. */
export function visibleModes(allowedDeviceModes: string[] | null): Set<AppMode> {
  if (allowedDeviceModes === null) {
    return new Set<AppMode>(["home", "plot", "intake", "audit", "pay", "container", "vault", "memos", "atlas", "research", "manual"]);
  }
  const out = new Set<AppMode>(ALWAYS);
  for (const m of allowedDeviceModes) for (const a of BY_DEVICE_MODE[m] ?? []) out.add(a);
  return out;
}

const ROLE_NAMES: Record<string, { en: string; vi: string }> = {
  collector: { en: "Collector", vi: "Người thu mua" },
  auditor: { en: "Origin auditor", vi: "Kiểm toán viên" },
  qc: { en: "QC station", vi: "Trạm kiểm định" },
  logistics: { en: "Stuffing supervisor", vi: "Giám sát đóng container" },
  finance: { en: "Payment attestor", vi: "Xác nhận thanh toán" },
};

export function roleName(role: string, lang: string): string {
  const r = ROLE_NAMES[role];
  if (!r) return role;
  return lang === "vi" ? r.vi : r.en;
}

const MODE_NAMES: Record<string, { en: string; vi: string }> = {
  PLOT_WALK: { en: "plot walks", vi: "đo lô" },
  HARVEST: { en: "harvest notes", vi: "ghi chép thu hoạch" },
  INTAKE_QC: { en: "intake grading", vi: "kiểm định thu mua" },
  SPECLAB_NIR: { en: "NIR lab", vi: "phòng đo NIR" },
  ORIGIN_AUDIT: { en: "origin audits", vi: "kiểm toán nguồn gốc" },
  PAYMENT_ATTEST: { en: "payment checks", vi: "xác nhận thanh toán" },
  CONTAINER_STUFF: { en: "container loading", vi: "đóng container" },
};

export function modeNames(modes: string[], lang: string): string {
  return modes.map((m) => (lang === "vi" ? MODE_NAMES[m]?.vi : MODE_NAMES[m]?.en) ?? m).join(", ");
}

const TOPIC_NAMES: Record<string, { en: string; vi: string }> = {
  "register.updated.v1": { en: "The plot register was updated", vi: "Sổ đăng ký lô đã được cập nhật" },
  "lot.decided.v1": { en: "A lot decision was made", vi: "Đã có quyết định cho một lô hàng" },
  "model.manifest.v1": { en: "A new grading model is ready", vi: "Có mô hình chấm điểm mới" },
  "booking.manifest.v1": { en: "A container booking arrived", vi: "Có lịch đặt container mới" },
  "device.revoked.v1": { en: "This phone was disconnected", vi: "Máy này đã bị ngắt kết nối" },
};

export function topicName(topic: string, lang: string): string {
  const n = TOPIC_NAMES[topic];
  return n ? (lang === "vi" ? n.vi : n.en) : topic;
}
