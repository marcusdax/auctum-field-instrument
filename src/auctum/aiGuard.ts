/**
 * Guard rails for model calls in AUCTUM Field.
 *
 * Two jobs:
 * 1. When a model is not available, say so plainly (code, reason, remedy)
 *    instead of returning invented results. A model answer is advice; it never
 *    states that something is compliant or verified.
 * 2. Strip personal data (phones, emails, ID and account numbers) from text
 *    before it is sent to a model. Agronomic numbers (weights, moisture,
 *    prices, plot ids, years) are left alone.
 */

export const AI_BLOCK_CODES = [
  "AI_NOT_CONFIGURED",
  "AI_EMPTY_INPUT",
  "AI_UPSTREAM_FAILED",
  "AI_EMPTY_RESPONSE",
  "AI_OFFLINE",
  "AI_FEATURE_NOT_CONNECTED",
] as const;

export type AiBlockCode = (typeof AI_BLOCK_CODES)[number];

export interface AiBlocked {
  code: AiBlockCode;
  reason: string;
  remedy: string;
}

const BLOCKS: Record<AiBlockCode, Omit<AiBlocked, "code">> = {
  AI_NOT_CONFIGURED: {
    reason: "The AI service is not set up on this server, so no analysis was run.",
    remedy: "Ask your AUCTUM admin to configure the AI key, or record the finding by hand.",
  },
  AI_EMPTY_INPUT: {
    reason: "There was no text to send for analysis.",
    remedy: "Type or paste the text, then try again.",
  },
  AI_UPSTREAM_FAILED: {
    reason: "The AI service did not answer, so no analysis was run.",
    remedy: "Try again in a minute. If it keeps failing, record the finding by hand.",
  },
  AI_EMPTY_RESPONSE: {
    reason: "The AI service answered with nothing usable.",
    remedy: "Rephrase the request or try again later.",
  },
  AI_OFFLINE: {
    reason: "This device is offline, so the AI service cannot be reached.",
    remedy: "Reconnect and try again. Your other field work still saves offline.",
  },
  AI_FEATURE_NOT_CONNECTED: {
    reason: "This tool is not connected to a real data source yet, so it shows no results.",
    remedy: "Use the plot walk and evidence screens for compliance work.",
  },
};

export function aiBlocked(code: AiBlockCode): AiBlocked {
  return { code, ...BLOCKS[code] };
}

export function isAiBlocked(value: unknown): value is AiBlocked {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as AiBlocked).code === "string" &&
    (AI_BLOCK_CODES as readonly string[]).includes((value as AiBlocked).code) &&
    typeof (value as AiBlocked).reason === "string" &&
    typeof (value as AiBlocked).remedy === "string"
  );
}

export interface RedactionResult {
  text: string;
  counts: { phone: number; email: number; id: number };
}

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
// Phone: optional +country, then 9–12 digits allowing spaces, dots or dashes between groups.
// Must start with + or 0 so plain quantities (453.6, 118000) are not caught.
const PHONE = /(?<![\p{L}\p{N}])(?:\+\d{1,3}[\s.-]?|0)\d{2,4}(?:[\s.-]?\d{2,4}){2,3}(?![\p{L}\p{N}])/gu;
// ID or account numbers: 10+ unbroken digits (CCCD is 12, bank accounts 10–19).
const LONG_ID = /(?<![\p{L}\p{N}])\d{10,19}(?![\p{L}\p{N}])/gu;

export function redactPii(input: string): RedactionResult {
  const counts = { phone: 0, email: 0, id: 0 };
  let text = input.replace(EMAIL, () => {
    counts.email += 1;
    return "[email]";
  });
  text = text.replace(PHONE, (m) => {
    const digits = m.replace(/\D/g, "");
    if (digits.length < 9) return m;
    // A bare 10+ digit run with no separators and no + is more likely an ID or account.
    if (!/[\s.+-]/.test(m) && digits.length >= 10 && !/^0\d{9}$/.test(m)) return m;
    counts.phone += 1;
    return "[phone]";
  });
  text = text.replace(LONG_ID, () => {
    counts.id += 1;
    return "[id]";
  });
  return { text, counts };
}
