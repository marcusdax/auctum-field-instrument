/**
 * AUCTUM Field server: serves the app, health probe, and server-side
 * Gemini audio transcription + EUDR agricultural keyword analysis.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Request, type Response } from "express";
import { GoogleGenAI, Type } from "@google/genai";
import pkg from "./package.json" with { type: "json" };
import { aiBlocked, redactPii, type AiBlockCode } from "./src/auctum/aiGuard";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === "production";

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    })
  : null;

const ALLOWED_AUDIO_MIME_PREFIXES = [
  "audio/webm",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/ogg",
  "audio/aac",
  "audio/flac",
];

function normalizeAudioMime(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const base = raw.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!ALLOWED_AUDIO_MIME_PREFIXES.includes(base)) return null;
  if (base === "audio/mp3") return "audio/mpeg";
  if (base === "audio/x-wav") return "audio/wav";
  if (base === "audio/x-m4a" || base === "audio/m4a") return "audio/mp4";
  return base;
}

function sendBlocked(res: Response, status: number, code: AiBlockCode) {
  res.status(status).json({ blocked: aiBlocked(code) });
}

const VALID_TAG_CATEGORIES = new Set(["crop", "eudr", "labour", "finance", "quality", "location"]);

async function startServer() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "16mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true, app: pkg.name, version: pkg.version, aiConfigured: Boolean(ai) });
  });

  app.post("/api/audio/analyze", async (req: Request, res: Response) => {
    if (!ai) {
      res.status(503).json({
        error: "Server GEMINI_API_KEY is not configured. Configure GEMINI_API_KEY in the runtime environment to analyze audio memos.",
      });
      return;
    }

    const { audioBase64, mimeType, plotId, contextNote } = req.body ?? {};
    const normalizedMime = normalizeAudioMime(mimeType);
    if (!normalizedMime) {
      res.status(400).json({ error: "Unsupported or missing audio mimeType (expected webm, wav, mp3, mp4/m4a, ogg, aac, or flac)." });
      return;
    }

    if (typeof audioBase64 !== "string" || audioBase64.trim().length < 16) {
      res.status(400).json({ error: "Audio payload is empty or invalid." });
      return;
    }
    const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, "").trim();
    if (cleanBase64.length > 16_000_000) {
      res.status(413).json({ error: "Audio recording exceeds 12 MB upload limit." });
      return;
    }

    const safePlotId = typeof plotId === "string" ? plotId.trim().slice(0, 32) : "";
    const safeNote = typeof contextNote === "string" ? redactPii(contextNote.trim().slice(0, 240)).text : "";

    try {
      const transcribeResp = await ai.models.generateContent({
        model: "gemini-3.5-transcribe",
        contents: [
          {
            inlineData: {
              mimeType: normalizedMime,
              data: cleanBase64,
            },
          },
          {
            text: "Transcribe this agricultural coffee field voice memo verbatim in the original spoken language. Preserve details about land history, tree age, forest boundaries, harvest processing, moisture, defects, labour, or farmer payment receipts.",
          },
        ],
      });

      const transcript = (transcribeResp.text ?? "").trim();
      if (!transcript) {
        res.status(422).json({ error: "No audible speech could be transcribed from this recording." });
        return;
      }

      const tagPrompt = [
        "Analyze the following coffee field collector/auditor voice memo transcript for agricultural operations and EUDR (Regulation EU 2023/1115) compliance.",
        safePlotId ? `Linked Plot ID: ${safePlotId}` : "",
        safeNote ? `Collector note: ${safeNote}` : "",
        "",
        "Return a structured JSON summary with:",
        "- detectedLanguage: ISO code or short language name (e.g. 'vi', 'en', 'vi-VN').",
        "- summary: 1-2 factual sentences summarizing observations (under 400 chars, no PII).",
        "- tags: 3 to 12 concise agricultural & compliance keyword tags. Category must be one of: crop, eudr, labour, finance, quality, location.",
        "- complianceFlags: specific EUDR or labour/custody warning strings if any risks exist (empty array if clean).",
        "- suggestedAction: concise recommended next step for the field collector or importer.",
        "",
        "Transcript (personal details replaced with [phone], [email], [id]):",
        redactPii(transcript.slice(0, 10000)).text,
      ]
        .filter(Boolean)
        .join("\n");

      const tagResp = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: tagPrompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detectedLanguage: { type: Type.STRING },
              summary: { type: Type.STRING },
              tags: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    keyword: { type: Type.STRING },
                    category: {
                      type: Type.STRING,
                      enum: ["crop", "eudr", "labour", "finance", "quality", "location"],
                    },
                  },
                  required: ["keyword", "category"],
                },
              },
              complianceFlags: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              suggestedAction: { type: Type.STRING },
            },
            required: ["detectedLanguage", "summary", "tags", "complianceFlags", "suggestedAction"],
          },
        },
      });

      const parsed = JSON.parse(tagResp.text || "{}") as {
        detectedLanguage?: string;
        summary?: string;
        tags?: { keyword?: string; category?: string }[];
        complianceFlags?: string[];
        suggestedAction?: string;
      };

      const tags = (Array.isArray(parsed.tags) ? parsed.tags : [])
        .map((t) => ({
          keyword: typeof t.keyword === "string" ? t.keyword.trim().slice(0, 60) : "",
          category: VALID_TAG_CATEGORIES.has(String(t.category)) ? String(t.category) : "crop",
        }))
        .filter((t) => t.keyword.length > 0)
        .slice(0, 20);

      const complianceFlags = (Array.isArray(parsed.complianceFlags) ? parsed.complianceFlags : [])
        .map((f) => (typeof f === "string" ? f.trim().slice(0, 160) : ""))
        .filter((f) => f.length > 0)
        .slice(0, 10);

      res.json({
        transcript: transcript.slice(0, 12000),
        detectedLanguage: (parsed.detectedLanguage || "unknown").trim().slice(0, 40),
        summary: (parsed.summary || transcript.slice(0, 240)).trim().slice(0, 1000),
        tags,
        complianceFlags,
        suggestedAction: (parsed.suggestedAction || "Attach memo record to plot evidence packet.").trim().slice(0, 500),
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.error("Audio analysis error:", detail);
      res.status(502).json({ error: `Audio analysis failed: ${detail}` });
    }
  });

  // --- Auctum Platform <-> Field App Integration API v1 ---
  const seenBatchKeys = new Set<string>();
  const seenActionKeys = new Set<string>();
  const serverVersions = new Map<string, number>([
    ["field_scouting", 4],
    ["labor_tasks", 3],
    ["compliance_traceability", 5],
    ["weather_irrigation", 2],
    ["input_inventory", 7],
    ["equipment_maintenance", 2],
    ["crop_planning", 2],
    ["market_prices", 6],
    ["finance_invoicing", 4],
    ["contracts", 3],
  ]);
  const serverToolLog = new Map<string, Array<{ id: string; summary: string; at: string; source: "server" }>>();

  const SERVER_TOOL_SLUGS = new Set([
    "field_scouting",
    "labor_tasks",
    "compliance_traceability",
    "weather_irrigation",
    "input_inventory",
    "equipment_maintenance",
    "crop_planning",
    "market_prices",
    "finance_invoicing",
    "contracts",
  ]);
  const SERVER_AUTHORITATIVE_TOOLS = new Set(["compliance_traceability", "input_inventory", "finance_invoicing", "contracts"]);

  app.get("/api/v1/field/tools/catalog", (req: Request, res: Response) => {
    const farmId = typeof req.query.farmId === "string" ? req.query.farmId.slice(0, 40) : "FARM-DL-01";
    res.setHeader("ETag", `"auctum-catalog-v1-${farmId}"`);
    res.json({
      schemaVersion: "1.0.0",
      farmId,
      featureFlags: { field_tools_v1: true },
      syncedAt: new Date().toISOString(),
    });
  });

  app.put("/api/v1/field/tools/enablements", (req: Request, res: Response) => {
    const idem = req.header("Idempotency-Key");
    if (!idem || idem.length < 8) {
      res.status(400).json({ error: "Idempotency-Key header is required." });
      return;
    }
    const body = req.body as { farmId?: unknown; updates?: unknown[] };
    const farmId = typeof body?.farmId === "string" ? body.farmId.slice(0, 40) : "FARM-DL-01";
    const updates = Array.isArray(body?.updates) ? body.updates.slice(0, 20) : [];
    res.json({
      ok: true,
      farmId,
      appliedCount: updates.length,
      reconciledAt: new Date().toISOString(),
    });
  });

  app.get("/api/v1/field/tools/:toolId/snapshot", (req: Request, res: Response) => {
    const toolId = String(req.params.toolId || "");
    if (!SERVER_TOOL_SLUGS.has(toolId)) {
      res.status(404).json({ error: "Unknown toolId." });
      return;
    }
    const farmId = typeof req.query.farmId === "string" ? req.query.farmId.slice(0, 40) : "FARM-DL-01";
    const now = new Date().toISOString();
    const version = serverVersions.get(toolId) ?? 1;
    const extraEntries = serverToolLog.get(toolId) ?? [];

    const summaryByTool: Record<string, { primaryKpi: string; secondaryDetail: string; alertCount: number }> = {
      field_scouting: { primaryKpi: "3 open alerts", secondaryDetail: "East ridge leaf rust check · Plot DL-0142", alertCount: 3 },
      labor_tasks: { primaryKpi: "6 / 8 blocks done", secondaryDetail: "Selective cherry pick · 4 workers on ridge", alertCount: 2 },
      compliance_traceability: { primaryKpi: "Not checked", secondaryDetail: "Sample data · run a plot walk to check EUDR status", alertCount: 0 },
      weather_irrigation: { primaryKpi: "24°C · 18 mm rain", secondaryDetail: "Optimal morning drip window · Humidity 74%", alertCount: 0 },
      input_inventory: { primaryKpi: "42 bags NPK left", secondaryDetail: "Storehouse B · Trichoderma stock nominal", alertCount: 1 },
      equipment_maintenance: { primaryKpi: "Pulper 420 hrs OK", secondaryDetail: "Next tractor oil check in 30 engine hrs", alertCount: 0 },
      crop_planning: { primaryKpi: "2.8 t/ha projected", secondaryDetail: "Cherry ripening 82% · Peak harvest in 9 days", alertCount: 0 },
      market_prices: { primaryKpi: "118k VND / kg", secondaryDetail: "Dak Lak R1 Robusta FAQ (+4k vs last week)", alertCount: 0 },
      finance_invoicing: { primaryKpi: "2 batches pending", secondaryDetail: "412M VND settlement ready for review", alertCount: 2 },
      contracts: { primaryKpi: "18.0 / 24.0 MT filled", secondaryDetail: "Sample data · EUDR status not checked", alertCount: 0 },
    };
    const meta = summaryByTool[toolId]!;
    res.json({
      toolId,
      farmId,
      primaryKpi: meta.primaryKpi,
      secondaryDetail: extraEntries[0]?.summary ? `Synced: ${extraEntries[0].summary}` : meta.secondaryDetail,
      alertCount: meta.alertCount,
      // These figures are placeholders until the platform sync is connected.
      isSample: true,
      serverVersion: version,
      syncedAt: now,
      recentEntries: extraEntries.slice(0, 6),
    });
  });

  app.post("/api/v1/field/actions/batch", (req: Request, res: Response) => {
    const batchIdem = req.header("Idempotency-Key");
    if (!batchIdem || batchIdem.length < 8) {
      res.status(400).json({ error: "Idempotency-Key header is required." });
      return;
    }
    const actions = Array.isArray(req.body?.actions) ? req.body.actions.slice(0, 50) : [];
    const results = actions.map((raw: Record<string, unknown>) => {
      const actionId = typeof raw?.actionId === "string" ? raw.actionId.slice(0, 64) : "";
      const idemKey = typeof raw?.idempotencyKey === "string" ? raw.idempotencyKey.slice(0, 64) : "";
      const toolId = typeof raw?.toolId === "string" ? raw.toolId : "";
      const recordHash = typeof raw?.recordHash === "string" ? raw.recordHash : "";
      if (!actionId || !idemKey || !SERVER_TOOL_SLUGS.has(toolId) || !/^[a-f0-9]{64}$/.test(recordHash)) {
        return { actionId: actionId || "invalid", status: "validation_error", reason: "Malformed action envelope or SHA-256 hash." };
      }
      if (seenActionKeys.has(idemKey)) {
        return { actionId, status: "duplicate", serverVersion: serverVersions.get(toolId) ?? 1 };
      }

      const currentVer = serverVersions.get(toolId) ?? 1;
      const expectedVer = typeof raw?.expectedServerVersion === "number" ? raw.expectedServerVersion : currentVer;
      const forceConflict = Boolean(raw?.simulateConflict);

      if ((SERVER_AUTHORITATIVE_TOOLS.has(toolId) && expectedVer < currentVer) || forceConflict) {
        const nextVer = currentVer + 1;
        serverVersions.set(toolId, nextVer);
        return {
          actionId,
          status: "conflict",
          serverVersion: nextVer,
          reason: `Server-authoritative ${toolId} state changed (v${nextVer}) while device was offline.`,
          conflict: {
            conflictId: `CONF-${actionId}`,
            serverSummary: `Office Desk updated ${toolId} baseline to v${nextVer} before sync.`,
          },
        };
      }

      seenActionKeys.add(idemKey);
      const nextVer = currentVer + 1;
      serverVersions.set(toolId, nextVer);
      const list = serverToolLog.get(toolId) ?? [];
      list.unshift({
        id: actionId,
        summary: `Synced action ${actionId}`,
        at: new Date().toISOString(),
        source: "server",
      });
      serverToolLog.set(toolId, list.slice(0, 12));

      return { actionId, status: "accepted", serverVersion: nextVer };
    });

    seenBatchKeys.add(batchIdem);
    res.status(207).json({ batchIdem, processedAt: new Date().toISOString(), results });
  });

  app.post("/api/v1/field/conflicts/:conflictId/resolve", (req: Request, res: Response) => {
    const conflictId = String(req.params.conflictId || "").slice(0, 64);
    const resolution = req.body?.resolution === "accept_server" ? "accepted_server" : "submitted_adjustment";
    res.json({ ok: true, conflictId, status: resolution, resolvedAt: new Date().toISOString() });
  });

  app.post("/api/v1/field/telemetry", (req: Request, res: Response) => {
    const events = Array.isArray(req.body?.events) ? req.body.events.slice(0, 50) : [];
    res.status(202).json({ accepted: events.length });
  });

  // Research helpers. A model answer here is advice only: it never states that
  // a lot or document is compliant. When the model is unavailable the response is
  // an explicit block (code, reason, remedy), never an invented result.
  app.post("/api/v1/research/embed", async (req: Request, res: Response) => {
    const query = typeof req.body?.query === "string" ? req.body.query.trim().slice(0, 2000) : "";
    if (!query) return sendBlocked(res, 400, "AI_EMPTY_INPUT");
    if (!ai) return sendBlocked(res, 503, "AI_NOT_CONFIGURED");
    try {
      const resp = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Give a concise, 2-sentence research summary for this agricultural / EUDR question. Say plainly when evidence is uncertain. Question: "${redactPii(query).text}"`,
      });
      const summary = resp.text?.trim();
      if (!summary) return sendBlocked(res, 502, "AI_EMPTY_RESPONSE");
      res.json({ summary: summary.slice(0, 2000), advisory: true, model: "gemini-4-hydrogen" });
    } catch (err) {
      console.error("research/embed failed:", err instanceof Error ? err.message : String(err));
      sendBlocked(res, 502, "AI_UPSTREAM_FAILED");
    }
  });

  app.post("/api/v1/research/analyze-doc", async (req: Request, res: Response) => {
    const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";
    if (!content) return sendBlocked(res, 400, "AI_EMPTY_INPUT");
    if (!ai) return sendBlocked(res, 503, "AI_NOT_CONFIGURED");
    try {
      const resp = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: [
          "Review this agricultural compliance document or settlement record and list what it contains and what looks missing or inconsistent.",
          "Do not state that anything is compliant, verified or approved; a person makes that decision.",
          "",
          redactPii(content.slice(0, 8000)).text,
        ].join("\n"),
      });
      const analysis = resp.text?.trim();
      if (!analysis) return sendBlocked(res, 502, "AI_EMPTY_RESPONSE");
      res.json({ analysis: analysis.slice(0, 6000), advisory: true, model: "gemini-4-hydrogen" });
    } catch (err) {
      console.error("research/analyze-doc failed:", err instanceof Error ? err.message : String(err));
      sendBlocked(res, 502, "AI_UPSTREAM_FAILED");
    }
  });

  app.post("/api/v1/research/translate", async (req: Request, res: Response) => {
    const text = typeof req.body?.text === "string" ? req.body.text.trim().slice(0, 4000) : "";
    const targetLang = typeof req.body?.targetLang === "string" ? req.body.targetLang.slice(0, 12) : "vi";
    if (!text) return sendBlocked(res, 400, "AI_EMPTY_INPUT");
    if (!ai) return sendBlocked(res, 503, "AI_NOT_CONFIGURED");
    try {
      const resp = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Translate the following agricultural field text into language code "${targetLang}". Return only the translation.\n\n${redactPii(text).text}`,
      });
      const translated = resp.text?.trim();
      if (!translated) return sendBlocked(res, 502, "AI_EMPTY_RESPONSE");
      res.json({ translated: translated.slice(0, 6000), machineTranslated: true });
    } catch (err) {
      console.error("research/translate failed:", err instanceof Error ? err.message : String(err));
      sendBlocked(res, 502, "AI_UPSTREAM_FAILED");
    }
  });

  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "No such endpoint." });
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({ server: { middlewareMode: true, hmr: false }, appType: "spa" });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`AUCTUM Field server on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("AUCTUM Field server failed to start:", err);
  process.exit(1);
});
