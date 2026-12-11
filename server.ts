/**
 * AUCTUM Field server: serves the app, health probe, and server-side
 * Gemini audio transcription + EUDR agricultural keyword analysis.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Request, type Response } from "express";
import { GoogleGenAI, Type } from "@google/genai";
import pkg from "./package.json" with { type: "json" };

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
    const safeNote = typeof contextNote === "string" ? contextNote.trim().slice(0, 240) : "";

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
        "Transcript:",
        transcript.slice(0, 10000),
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
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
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
