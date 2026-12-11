import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Request, type Response } from "express";
import { GoogleGenAI, Modality, ThinkingLevel, Type, type LiveServerMessage } from "@google/genai";
import { WebSocket, WebSocketServer } from "ws";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === "production";

const sharedHttpOptions = {
  headers: {
    "User-Agent": "aistudio-build",
  },
};

function getApiKey(): string | undefined {
  return process.env.GEMINI_API_KEY?.trim() || undefined;
}

let cachedAi: GoogleGenAI | null = null;
let cachedDecisionsAi: GoogleGenAI | null = null;
let cachedLiveAi: GoogleGenAI | null = null;
let cachedKey: string | undefined;

function ensureClients() {
  const key = getApiKey();
  if (!key) return null;
  if (cachedKey === key && cachedAi && cachedDecisionsAi && cachedLiveAi) {
    return { ai: cachedAi, decisionsAi: cachedDecisionsAi, liveAi: cachedLiveAi };
  }
  cachedKey = key;
  cachedAi = new GoogleGenAI({
    apiKey: key,
    httpOptions: sharedHttpOptions,
  });
  cachedDecisionsAi = new GoogleGenAI({
    apiKey: key,
    apiVersion: "v1beta",
    httpOptions: sharedHttpOptions,
  });
  cachedLiveAi = new GoogleGenAI({
    apiKey: key,
    apiVersion: "v1beta",
    httpOptions: sharedHttpOptions,
  });
  return { ai: cachedAi, decisionsAi: cachedDecisionsAi, liveAi: cachedLiveAi };
}

function sendError(res: Response, err: unknown) {
  const anyErr = err as { status?: number; statusCode?: number; message?: string };
  const status = typeof anyErr?.status === "number" ? anyErr.status : typeof anyErr?.statusCode === "number" ? anyErr.statusCode : 500;
  const message = err instanceof Error ? err.message : String(err || "Upstream Gemini request failed.");
  res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
}

const ALLOWED_CHAT_MODELS = new Set([
  "gemini-4-hydrogen",
  "gemini-3.1-flash-lite",
  "gemini-4-neon",
  "gemini-4-carbon",
]);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "12mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    const hasMapsKey = Boolean(
      process.env.GOOGLE_MAPS_API_KEY?.trim() || process.env.VITE_GOOGLE_MAPS_API_KEY?.trim(),
    );
    const hasEmailWebhook = Boolean(process.env.EMAIL_WEBHOOK_URL?.trim());
    res.json({
      ok: true,
      hasGeminiKey: Boolean(getApiKey()),
      hasMapsKey,
      hasEmailWebhook,
    });
  });

  app.post("/api/email/dispatch", async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      to?: string;
      cc?: string;
      subject?: string;
      body?: string;
      jobCode?: string;
      attachmentNames?: string[];
      fromName?: string;
      fromEmail?: string;
      companyName?: string;
    };

    const to = typeof body.to === "string" ? body.to.trim().slice(0, 200) : "";
    if (!to || !to.includes("@")) {
      res.status(400).json({ error: "A valid recipient email address is required." });
      return;
    }

    const cc = typeof body.cc === "string" ? body.cc.trim().slice(0, 200) : "";
    const subject = (typeof body.subject === "string" && body.subject.trim()
      ? body.subject.trim()
      : "Fieldwright Inspection Dispatch").slice(0, 240);
    const textBody = (typeof body.body === "string" ? body.body : "").slice(0, 24000);
    const jobCode = (typeof body.jobCode === "string" ? body.jobCode.trim() : "FW-SITE").slice(0, 32);
    const fromName = (typeof body.fromName === "string" && body.fromName.trim()
      ? body.fromName.trim()
      : "Fieldwright Spatial Instrument").slice(0, 120);
    const fromEmail = (typeof body.fromEmail === "string" && body.fromEmail.includes("@")
      ? body.fromEmail.trim()
      : "dispatch@auctum.atlas").slice(0, 160);
    const companyName = (typeof body.companyName === "string" ? body.companyName.trim() : "Auctum Fieldwright").slice(0, 120);
    const attachments = Array.isArray(body.attachmentNames)
      ? body.attachmentNames.filter((a): a is string => typeof a === "string").slice(0, 16)
      : [];

    const sanitizeHeader = (val: string) => val.replace(/[\r\n]+/g, " ").trim();
    const safeDate = new Date().toUTCString();
    const headerLines = [
      `From: "${sanitizeHeader(fromName).replace(/"/g, "'")}" <${sanitizeHeader(fromEmail)}>`,
      `To: ${sanitizeHeader(to)}`,
      ...(cc ? [`Cc: ${sanitizeHeader(cc)}`] : []),
      `Subject: ${sanitizeHeader(subject)}`,
      `Date: ${safeDate}`,
      `X-Fieldwright-Job: ${sanitizeHeader(jobCode)}`,
      `X-Fieldwright-Company: ${sanitizeHeader(companyName)}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
      "Content-Transfer-Encoding: 8bit",
    ];
    const attachmentFooter =
      attachments.length > 0
        ? `\n\n--- Referenced Local Deliverables (${attachments.length}) ---\n${attachments.map((n) => `- ${n}`).join("\n")}`
        : "";
    const emlContent = `${headerLines.join("\r\n")}\r\n\r\n${textBody}${attachmentFooter}\r\n`;

    const webhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
    if (webhookUrl) {
      try {
        const relayResp = await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to,
            cc,
            subject,
            body: `${textBody}${attachmentFooter}`,
            jobCode,
            fromName,
            fromEmail,
            companyName,
            attachmentNames: attachments,
            emlContent,
            dispatchedAt: new Date().toISOString(),
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (!relayResp.ok) {
          res.status(502).json({
            error: `Email webhook returned HTTP ${relayResp.status}. Email saved as .eml handoff.`,
            emlContent,
          });
          return;
        }
        res.json({
          status: "dispatched",
          detail: `Dispatched to ${to} via configured server email relay.`,
          emlContent,
        });
        return;
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : "Email webhook delivery failed.",
          emlContent,
        });
        return;
      }
    }

    res.json({
      status: "prepared_eml",
      detail: `Server email relay queued/packaged as RFC-2822 .eml (${attachments.length} attachment ref${attachments.length === 1 ? "" : "s"}).`,
      emlContent,
    });
  });

  app.post("/api/chat", async (req: Request, res: Response) => {
    const clients = ensureClients();
    if (!clients) {
      res.status(503).json({ error: "GEMINI_API_KEY is not configured on the server." });
      return;
    }

    try {
      const body = (req.body ?? {}) as {
        messages?: Array<{ role?: string; text?: string }>;
        model?: string;
        thinking?: string;
        parcelContext?: Record<string, unknown>;
      };

      const requestedModel = typeof body.model === "string" && ALLOWED_CHAT_MODELS.has(body.model)
        ? body.model
        : "gemini-4-hydrogen";

      const rawMessages = Array.isArray(body.messages) ? body.messages : [];
      const contents = rawMessages
        .filter((m) => (m.role === "user" || m.role === "model") && typeof m.text === "string" && m.text.trim().length > 0)
        .slice(-24)
        .map((m) => ({
          role: m.role as "user" | "model",
          parts: [{ text: m.text!.slice(0, 8000) }],
        }));

      if (contents.length === 0) {
        res.status(400).json({ error: "At least one non-empty user message is required." });
        return;
      }

      const contextJson = body.parcelContext ? JSON.stringify(body.parcelContext).slice(0, 6000) : "{}";
      const systemInstruction =
        "You are the Fieldwright Roof & Structure Survey Engineering Desk. Answer precisely using concise, plain-English field engineering guidance for roof geometry, storm/hail evidence, ST-CoMerge topology, clinometer slope measurements, and AUCTUM custody sealing. Never invent measurements or coordinates that are not in the active parcel context.\n" +
        `Active parcel context: ${contextJson}`;

      const thinkingLevel =
        requestedModel === "gemini-4-carbon"
          ? body.thinking === "low"
            ? ThinkingLevel.LOW
            : ThinkingLevel.HIGH
          : requestedModel === "gemini-4-neon"
            ? body.thinking === "high"
              ? ThinkingLevel.HIGH
              : ThinkingLevel.MEDIUM
            : undefined;

      const response = await clients.ai.models.generateContent({
        model: requestedModel,
        contents,
        config: {
          systemInstruction,
          ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
        },
      });

      res.json({
        model: requestedModel,
        text: response.text ?? "",
        finishReason: response.candidates?.[0]?.finishReason ?? null,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/api/maps-grounding", async (req: Request, res: Response) => {
    const clients = ensureClients();
    if (!clients) {
      res.status(503).json({ error: "GEMINI_API_KEY is not configured on the server." });
      return;
    }

    try {
      const body = (req.body ?? {}) as {
        query?: string;
        lat?: number;
        lng?: number;
        parcelAddress?: string;
      };
      const queryText = typeof body.query === "string" ? body.query.trim() : "";
      if (!queryText || queryText.length > 600) {
        res.status(400).json({ error: "Provide a location query between 1 and 600 characters." });
        return;
      }

      const hasCoords =
        typeof body.lat === "number" &&
        typeof body.lng === "number" &&
        Number.isFinite(body.lat) &&
        Number.isFinite(body.lng);

      const prompt = body.parcelAddress
        ? `For active roof survey site "${String(body.parcelAddress).slice(0, 180)}": ${queryText}`
        : queryText;

      const response = await clients.ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          tools: [{ googleMaps: {} }],
          ...(hasCoords
            ? {
                toolConfig: {
                  retrievalConfig: {
                    latLng: {
                      latitude: body.lat!,
                      longitude: body.lng!,
                    },
                  },
                },
              }
            : {}),
        },
      });

      const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const places = rawChunks
        .map((chunk) => {
          const maps = (chunk as {
            maps?: {
              uri?: string;
              title?: string;
              placeId?: string;
              placeAnswerSources?: { reviewSnippets?: Array<{ uri?: string; title?: string; text?: string }> };
            };
          }).maps;
          if (!maps?.uri) return null;
          return {
            title: maps.title || "Google Maps place",
            uri: maps.uri,
            placeId: maps.placeId || null,
            reviewSnippets: (maps.placeAnswerSources?.reviewSnippets ?? []).map((r) => ({
              title: r.title || "Review",
              uri: r.uri || maps.uri!,
              text: r.text || "",
            })),
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      res.json({
        text: response.text ?? "",
        places,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/api/decisions/triage", async (req: Request, res: Response) => {
    const clients = ensureClients();
    if (!clients) {
      res.status(503).json({ error: "GEMINI_API_KEY is not configured on the server." });
      return;
    }

    try {
      const body = (req.body ?? {}) as {
        parcel?: Record<string, unknown>;
        notes?: string;
        findings?: unknown[];
        imageBase64?: string;
        imageMimeType?: string;
      };

      if (!body.parcel || typeof body.parcel !== "object") {
        res.status(400).json({ error: "Parcel payload is required for calibrated triage." });
        return;
      }

      const payload = {
        parcel: body.parcel,
        fieldNotes: typeof body.notes === "string" ? body.notes.slice(0, 2000) : "",
        findings: Array.isArray(body.findings) ? body.findings.slice(0, 12) : [],
      };

      const inputBlocks: Array<
        | { type: "text"; text: string }
        | { type: "image"; data: string; mime_type: string; resolution: "low" | "medium" }
      > = [{ type: "text", text: `${JSON.stringify(payload)}\n` }];

      if (typeof body.imageBase64 === "string" && body.imageBase64.length > 32) {
        const cleanB64 = body.imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "");
        if (cleanB64.length > 0 && cleanB64.length < 4_500_000) {
          inputBlocks.push({
            type: "image",
            data: cleanB64,
            mime_type: body.imageMimeType === "image/png" ? "image/png" : "image/jpeg",
            resolution: "low",
          });
        }
      }

      const result = await clients.decisionsAi.decisions.create({
        model: "gemini-decision-1",
        input: inputBlocks,
        questions: {
          acute_storm_damage: {
            type: "noul",
            instructions: "Does the parcel evidence, findings, or image indicate acute storm, hail, wind, or ponding damage rather than intact roofing?",
            criteria: {
              true_description: "Active hail bruising, missing ridge cap, lifted flashing, ponding basin, or open membrane lap.",
              false_description: "Intact structure with no active storm damage reported.",
            },
          },
          harness_required: {
            type: "noul",
            instructions: "Do roof pitch (>= 7:12), story height, wet membrane slip hazards, or field hazards require fall-arrest rigging?",
          },
          seal_readiness: {
            type: "noul",
            instructions: "Are inspection frames, topology merge, material label, eave scale, and site lock sufficiently satisfied to seal an evidentiary packet?",
          },
          dispatch_routing: {
            type: "choice",
            instructions: "Which downstream field workflow should receive this parcel first?",
            criteria: {
              adjuster_claim: "Insurance hail/wind claim dossier review in Atlas.",
              emergency_tarp: "Immediate tarping or exposed underlayment weatherproofing dispatch.",
              seam_repair: "Targeted flashing, lap weld, or local maintenance repair.",
              other: "Hold pending additional site inspection photos.",
            },
          },
          severity_rubric: {
            type: "score",
            instructions: "Rate overall roof structural and waterproofing severity from lowest (0) to highest (3).",
            criteria: [
              "Level 0: Intact roof plane with minor cosmetic wear",
              "Level 1: Localized flashing, seam, or single-course defect",
              "Level 2: Widespread hail impact, ponding stain, or wind loss",
              "Level 3: Severe storm breach with exposed substrate requiring urgent mitigation",
            ],
          },
        },
      });

      if (!result.answers) {
        res.status(422).json({
          error: "Decisions API returned no calibrated answers.",
          promptFeedback: result.prompt_feedback ?? null,
        });
        return;
      }

      res.json({
        model: "gemini-decision-1",
        answers: result.answers,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/api/voice/extract-findings", async (req: Request, res: Response) => {
    const clients = ensureClients();
    if (!clients) {
      res.status(503).json({ error: "GEMINI_API_KEY is not configured on the server." });
      return;
    }

    try {
      const body = (req.body ?? {}) as {
        audioBase64?: string;
        audioMimeType?: string;
        transcript?: string;
        jobCode?: string;
        roofClass?: string;
        planes?: Array<{ id?: string; name?: string; kind?: string }>;
      };

      let transcript = typeof body.transcript === "string" ? body.transcript.trim().slice(0, 12000) : "";

      if (!transcript && typeof body.audioBase64 === "string" && body.audioBase64.length > 24) {
        const cleanB64 = body.audioBase64.replace(/^data:audio\/[a-zA-Z0-9.+;= -]+;base64,/, "");
        if (cleanB64.length > 10_000_000) {
          res.status(400).json({ error: "Voice memo audio exceeds 10MB limit." });
          return;
        }
        const mimeType =
          typeof body.audioMimeType === "string" && body.audioMimeType.startsWith("audio/")
            ? body.audioMimeType.split(";")[0] || "audio/webm"
            : "audio/webm";

        const trRes = await clients.ai.models.generateContent({
          model: "gemini-3.5-transcribe",
          contents: {
            parts: [
              { inlineData: { mimeType, data: cleanB64 } },
              { text: "Transcribe this field roof inspection voice memo accurately verbatim." },
            ],
          },
        });
        transcript = (trRes.text ?? "").trim();
      }

      if (!transcript) {
        res.status(400).json({ error: "Provide either a spoken audio recording or a non-empty voice transcript." });
        return;
      }

      const planeList = Array.isArray(body.planes)
        ? body.planes
            .filter((p) => typeof p?.id === "string" && typeof p?.name === "string")
            .slice(0, 12)
            .map((p) => `${p.id} (${p.name}, ${p.kind || "slope"})`)
        : [];
      const fallbackPlane = body.planes?.[0]?.id && typeof body.planes[0].id === "string" ? body.planes[0].id : "n";

      const extractRes = await clients.ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents:
          `Inspector transcript on job ${String(body.jobCode || "FW-SITE")} (${String(body.roofClass || "Roof system")}):\n` +
          `"""${transcript}"""\n\n` +
          `Available parcel roof planes: ${planeList.length > 0 ? planeList.join(", ") : `${fallbackPlane} (primary slope)`}.\n` +
          `Extract every concrete property defect, damage observation, flashing/vent issue, safety hazard, or structural condition mentioned in the transcript as structured property findings. ` +
          `If the transcript only contains greetings or meta commands with zero roof/property observations, return an empty findings array.`,
        config: {
          systemInstruction:
            "You convert spoken roof & structure field inspection memos into strict structured JSON property findings. " +
            "Map each observation to one of the supplied planeId values (default to the primary planeId if unspecified). " +
            "Set severity to 'minor', 'moderate', or 'severe' based on waterproofing or structural urgency. " +
            "Confidence must be between 0.55 and 0.98. Keep labels concise (2-5 words) and detail factual from the transcript only.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summaryNote: {
                type: Type.STRING,
                description: "Concise one-sentence summary of the field memo.",
              },
              findings: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    planeId: { type: Type.STRING },
                    label: { type: Type.STRING },
                    detail: { type: Type.STRING },
                    severity: { type: Type.STRING },
                    category: { type: Type.STRING },
                    confidence: { type: Type.NUMBER },
                  },
                  required: ["planeId", "label", "detail", "severity", "category", "confidence"],
                },
              },
            },
            required: ["summaryNote", "findings"],
          },
        },
      });

      const parsed = JSON.parse((extractRes.text ?? "{}").trim()) as {
        summaryNote?: string;
        findings?: Array<{
          planeId?: string;
          label?: string;
          detail?: string;
          severity?: string;
          category?: string;
          confidence?: number;
        }>;
      };

      const validPlaneIds = new Set(
        (Array.isArray(body.planes) ? body.planes : [])
          .map((p) => p?.id)
          .filter((id): id is string => typeof id === "string" && id.length > 0),
      );

      const now = new Date().toISOString();
      const findings = (Array.isArray(parsed.findings) ? parsed.findings : [])
        .filter((f) => typeof f?.label === "string" && f.label.trim().length > 0)
        .slice(0, 8)
        .map((f, idx) => {
          const sev = f.severity === "severe" || f.severity === "moderate" ? f.severity : "minor";
          const planeId = f.planeId && validPlaneIds.has(f.planeId) ? f.planeId : fallbackPlane;
          return {
            id: `vf-${Date.now()}-${idx}`,
            planeId,
            label: String(f.label).trim().slice(0, 80),
            detail: String(f.detail || transcript).trim().slice(0, 280),
            severity: sev as "minor" | "moderate" | "severe",
            category: String(f.category || "inspection").trim().slice(0, 40),
            confidence: Math.max(0.55, Math.min(0.98, Number(f.confidence) || 0.85)),
            transcript: transcript.slice(0, 500),
            capturedAt: now,
            u: Number((0.28 + ((idx * 0.21) % 0.52)).toFixed(2)),
            v: Number((0.35 + ((idx * 0.17) % 0.42)).toFixed(2)),
          };
        });

      res.json({
        transcript,
        summaryNote: typeof parsed.summaryNote === "string" ? parsed.summaryNote : "",
        findings,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get("/api/weather/parcel", async (req: Request, res: Response) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      res.status(400).json({ error: "Valid lat and lng query parameters are required." });
      return;
    }

    type NormalizedAlert = {
      id: string;
      title: string;
      eventType: string;
      severity: string;
      urgency: string;
      areaDesc: string;
      headline: string;
      instruction: string;
      expires: string | null;
      polygons: Array<Array<{ lat: number; lng: number }>>;
      dataSource: {
        name: string;
        authorityUri: string;
      };
    };

    const alerts: NormalizedAlert[] = [];
    let conditions: {
      temperatureF: number | null;
      windSpeed: string;
      windDirection: string;
      shortForecast: string;
      precipProbability: number | null;
      sourceName: string;
      sourceUri: string;
    } | null = null;

    const mapsKey = process.env.GOOGLE_MAPS_API_KEY?.trim() || process.env.VITE_GOOGLE_MAPS_API_KEY?.trim();

    // 1. Live NWS Alerts (US authoritative severe weather alerts & warning polygons)
    try {
      const nwsHeaders = {
        "User-Agent": "FieldwrightSpatialInstrument/1.0 (https://fieldwright.app)",
        Accept: "application/geo+json",
      };
      const alertResp = await fetch(
        `https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lng.toFixed(4)}`,
        { headers: nwsHeaders, signal: AbortSignal.timeout(5500) },
      );
      if (alertResp.ok) {
        const alertJson = (await alertResp.json()) as {
          features?: Array<{
            id?: string;
            geometry?: {
              type?: string;
              coordinates?: unknown;
            } | null;
            properties?: {
              id?: string;
              event?: string;
              severity?: string;
              urgency?: string;
              areaDesc?: string;
              headline?: string;
              description?: string;
              instruction?: string;
              expires?: string;
              senderName?: string;
            };
          }>;
        };

        for (const feat of alertJson.features ?? []) {
          const p = feat.properties ?? {};
          const rings: Array<Array<{ lat: number; lng: number }>> = [];
          if (feat.geometry?.type === "Polygon" && Array.isArray(feat.geometry.coordinates)) {
            const outer = feat.geometry.coordinates[0] as number[][];
            if (Array.isArray(outer)) {
              rings.push(
                outer
                  .filter((pt) => Array.isArray(pt) && pt.length >= 2)
                  .map((pt) => ({ lat: Number(pt[1]), lng: Number(pt[0]) })),
              );
            }
          } else if (feat.geometry?.type === "MultiPolygon" && Array.isArray(feat.geometry.coordinates)) {
            for (const poly of feat.geometry.coordinates as number[][][][]) {
              const outer = poly?.[0];
              if (Array.isArray(outer)) {
                rings.push(
                  outer
                    .filter((pt) => Array.isArray(pt) && pt.length >= 2)
                    .map((pt) => ({ lat: Number(pt[1]), lng: Number(pt[0]) })),
                );
              }
            }
          }

          alerts.push({
            id: String(p.id || feat.id || `nws-${alerts.length}`),
            title: String(p.event || "Weather Advisory"),
            eventType: String(p.event || "ADVISORY"),
            severity: String(p.severity || "MODERATE").toUpperCase(),
            urgency: String(p.urgency || "EXPECTED").toUpperCase(),
            areaDesc: String(p.areaDesc || ""),
            headline: String(p.headline || p.description || "").slice(0, 320),
            instruction: String(p.instruction || "").slice(0, 320),
            expires: p.expires ?? null,
            polygons: rings.filter((r) => r.length >= 3),
            dataSource: {
              name: p.senderName || "NOAA National Weather Service",
              authorityUri: "https://www.weather.gov/",
            },
          });
        }
      }

      // Fetch NWS point hourly/period forecast
      const ptResp = await fetch(
        `https://api.weather.gov/points/${lat.toFixed(4)},${lng.toFixed(4)}`,
        { headers: nwsHeaders, signal: AbortSignal.timeout(4500) },
      );
      if (ptResp.ok) {
        const ptJson = (await ptResp.json()) as { properties?: { forecastHourly?: string } };
        const hourlyUrl = ptJson.properties?.forecastHourly;
        if (typeof hourlyUrl === "string" && hourlyUrl.startsWith("https://api.weather.gov/")) {
          const hrResp = await fetch(hourlyUrl, { headers: nwsHeaders, signal: AbortSignal.timeout(4500) });
          if (hrResp.ok) {
            const hrJson = (await hrResp.json()) as {
              properties?: {
                periods?: Array<{
                  temperature?: number;
                  windSpeed?: string;
                  windDirection?: string;
                  shortForecast?: string;
                  probabilityOfPrecipitation?: { value?: number | null };
                }>;
              };
            };
            const cur = hrJson.properties?.periods?.[0];
            if (cur) {
              conditions = {
                temperatureF: typeof cur.temperature === "number" ? cur.temperature : null,
                windSpeed: cur.windSpeed || "N/A",
                windDirection: cur.windDirection || "",
                shortForecast: cur.shortForecast || "",
                precipProbability:
                  typeof cur.probabilityOfPrecipitation?.value === "number"
                    ? cur.probabilityOfPrecipitation.value
                    : null,
                sourceName: "NOAA National Weather Service",
                sourceUri: "https://www.weather.gov/",
              };
            }
          }
        }
      }
    } catch {
      // Upstream NWS check failed or timed out cleanly
    }

    // 2. Optional Google Maps Weather API publicAlerts fallback/enrichment when Weather API is enabled
    if (mapsKey && alerts.length === 0) {
      try {
        const gUrl = new URL("https://weather.googleapis.com/v1/publicAlerts:lookup");
        gUrl.searchParams.set("key", mapsKey);
        gUrl.searchParams.set("location.latitude", lat.toFixed(5));
        gUrl.searchParams.set("location.longitude", lng.toFixed(5));
        gUrl.searchParams.set("languageCode", "en");
        const gResp = await fetch(gUrl.toString(), {
          headers: { "X-Goog-Maps-Solution-ID": "gmp_mcp_codeassist_v1_aistudio" },
          signal: AbortSignal.timeout(4000),
        });
        if (gResp.ok) {
          const gJson = (await gResp.json()) as {
            weatherAlerts?: Array<{
              alertId?: string;
              alertTitle?: { text?: string };
              eventType?: string;
              severity?: string;
              urgency?: string;
              areaName?: string;
              description?: string;
              instruction?: string[];
              polygon?: string;
              expirationTime?: string;
              dataSource?: { name?: string; authorityUri?: string };
            }>;
          };
          for (const a of gJson.weatherAlerts ?? []) {
            const rings: Array<Array<{ lat: number; lng: number }>> = [];
            if (typeof a.polygon === "string") {
              try {
                const polyObj = JSON.parse(a.polygon) as { type?: string; coordinates?: number[][][] };
                const outer = polyObj.coordinates?.[0];
                if (Array.isArray(outer)) {
                  rings.push(outer.map((pt) => ({ lat: Number(pt[1]), lng: Number(pt[0]) })));
                }
              } catch {
                // ignore bad polygon JSON
              }
            }
            alerts.push({
              id: a.alertId || `gmp-wx-${alerts.length}`,
              title: a.alertTitle?.text || a.eventType || "Weather Alert",
              eventType: a.eventType || "ADVISORY",
              severity: a.severity || "MODERATE",
              urgency: a.urgency || "EXPECTED",
              areaDesc: a.areaName || "",
              headline: (a.description || "").slice(0, 320),
              instruction: (a.instruction ?? []).join(" ").slice(0, 320),
              expires: a.expirationTime ?? null,
              polygons: rings.filter((r) => r.length >= 3),
              dataSource: {
                name: a.dataSource?.name || "National Weather Service",
                authorityUri: a.dataSource?.authorityUri || "https://www.weather.gov/",
              },
            });
          }
        }
      } catch {
        // Ignore if Google Weather API is not enabled on key
      }
    }

    res.json({
      lat,
      lng,
      checkedAt: new Date().toISOString(),
      radarProvider: "NOAA / IEM NEXRAD Base Reflectivity",
      conditions,
      alerts,
    });
  });

  app.get("/api/weather/radar/:z/:x/:y.png", async (req: Request, res: Response) => {
    const z = Number.parseInt(String(req.params.z ?? ""), 10);
    const x = Number.parseInt(String(req.params.x ?? ""), 10);
    const y = Number.parseInt(String(req.params.y ?? ""), 10);
    if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y) || z < 0 || z > 18 || x < 0 || y < 0) {
      res.status(400).end();
      return;
    }

    try {
      const iemUrl = `https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/${z}/${x}/${y}.png`;
      const tileResp = await fetch(iemUrl, { signal: AbortSignal.timeout(4500) });
      if (!tileResp.ok) {
        res.status(204).end();
        return;
      }
      const buf = Buffer.from(await tileResp.arrayBuffer());
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "no-store, max-age=0");
      res.send(buf);
    } catch {
      res.status(204).end();
    }
  });

  app.get("/api/research/scan", async (req: Request, res: Response) => {
    const rawQ = String(req.query.q ?? "").trim();
    const query = (rawQ || "UAV roof inspection photogrammetry thermal 3D Gaussian Splatting").slice(0, 180);
    const topic = String(req.query.topic ?? "all").trim();

    type RadarItem = {
      id: string;
      source: "OpenAlex" | "Semantic Scholar" | "PubMed" | "Hugging Face";
      title: string;
      subtitle: string;
      year: string;
      metric: string;
      url: string;
      snippet: string;
    };

    const results: RadarItem[] = [];
    const warnings: string[] = [];

    const want = (s: string) => topic === "all" || topic === s;

    const tasks: Promise<void>[] = [];

    if (want("openalex")) {
      tasks.push(
        (async () => {
          let gotOpenAlex = false;
          try {
            const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=4&sort=cited_by_count:desc&mailto=desk@fieldwright.app`;
            const resp = await fetch(url, { headers: { "User-Agent": "FieldwrightResearchRadar/1.0 (mailto:desk@fieldwright.app)" }, signal: AbortSignal.timeout(5500) });
            if (resp.ok) {
              const data = (await resp.json()) as {
                results?: Array<{
                  id?: string;
                  title?: string;
                  publication_year?: number;
                  cited_by_count?: number;
                  doi?: string;
                  primary_location?: { source?: { display_name?: string } };
                }>;
              };
              for (const w of data.results ?? []) {
                if (!w.title) continue;
                gotOpenAlex = true;
                const venue = w.primary_location?.source?.display_name || "Indexed Journal / Wiley / IEEE";
                results.push({
                  id: `oa-${w.id ?? Math.random()}`,
                  source: "OpenAlex",
                  title: w.title,
                  subtitle: venue,
                  year: w.publication_year ? String(w.publication_year) : "n.d.",
                  metric: `${w.cited_by_count ?? 0} citations`,
                  url: w.doi || w.id || "https://openalex.org",
                  snippet: "Peer-reviewed scholarly index covering Wiley, IEEE, MDPI & Springer structural photogrammetry.",
                });
              }
            }
          } catch {
            // fall through to Crossref polite pool
          }

          if (!gotOpenAlex) {
            try {
              const crUrl = `https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=4&select=DOI,title,container-title,is-referenced-by-count,published&mailto=desk@fieldwright.app`;
              const crResp = await fetch(crUrl, { headers: { "User-Agent": "FieldwrightResearchRadar/1.0 (mailto:desk@fieldwright.app)" }, signal: AbortSignal.timeout(5500) });
              if (!crResp.ok) throw new Error(`Scholarly index HTTP ${crResp.status}`);
              const crJson = (await crResp.json()) as {
                message?: {
                  items?: Array<{
                    DOI?: string;
                    title?: string[];
                    "container-title"?: string[];
                    "is-referenced-by-count"?: number;
                    published?: { "date-parts"?: number[][] };
                  }>;
                };
              };
              for (const item of crJson.message?.items ?? []) {
                const title = item.title?.[0];
                if (!title) continue;
                const yr = item.published?.["date-parts"]?.[0]?.[0];
                results.push({
                  id: `cr-${item.DOI ?? Math.random()}`,
                  source: "OpenAlex",
                  title,
                  subtitle: item["container-title"]?.[0] || "Crossref · Wiley / IEEE / Elsevier",
                  year: yr ? String(yr) : "n.d.",
                  metric: `${item["is-referenced-by-count"] ?? 0} citations`,
                  url: item.DOI ? `https://doi.org/${item.DOI}` : "https://search.crossref.org",
                  snippet: "Live peer-reviewed scholarly record indexed across Wiley, IEEE, MDPI, and Springer via Crossref DOI.",
                });
              }
            } catch (err) {
              warnings.push(err instanceof Error ? err.message : "Scholarly registry rate-limited");
            }
          }
        })(),
      );
    }

    if (want("semanticscholar")) {
      tasks.push(
        (async () => {
          try {
            const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&limit=4&fields=title,year,citationCount,url,venue,abstract`;
            const resp = await fetch(url, { headers: { "User-Agent": "FieldwrightResearchRadar/1.0" }, signal: AbortSignal.timeout(5500) });
            if (!resp.ok) {
              if (resp.status === 429) return; // quietly defer to OpenAlex/Crossref/PubMed when shared IP is throttled
              throw new Error(`Semantic Scholar HTTP ${resp.status}`);
            }
            const data = (await resp.json()) as {
              data?: Array<{
                paperId?: string;
                title?: string;
                year?: number;
                citationCount?: number;
                url?: string;
                venue?: string;
                abstract?: string;
              }>;
            };
            for (const p of data.data ?? []) {
              if (!p.title) continue;
              results.push({
                id: `s2-${p.paperId ?? Math.random()}`,
                source: "Semantic Scholar",
                title: p.title,
                subtitle: p.venue || "Semantic Scholar Graph",
                year: p.year ? String(p.year) : "n.d.",
                metric: `${p.citationCount ?? 0} citations`,
                url: p.url || "https://www.semanticscholar.org/",
                snippet: (p.abstract || "AI & computer vision research abstract indexed in Semantic Scholar.").slice(0, 180),
              });
            }
          } catch (err) {
            warnings.push(err instanceof Error ? err.message : "Semantic Scholar rate-limited or offline");
          }
        })(),
      );
    }

    if (want("pubmed")) {
      tasks.push(
        (async () => {
          try {
            const words = query.split(/\s+/).filter((w) => w.length > 2).slice(0, 3);
            const pmQ = /heat|wbgt|fall|ergonomic|safety/i.test(query)
              ? words.join(" ")
              : `${words[0] || "roof"} AND (inspection OR thermal OR safety OR ergonomics)`;
            const searchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=3&term=${encodeURIComponent(pmQ)}`;
            const sResp = await fetch(searchUrl, { signal: AbortSignal.timeout(5500) });
            if (!sResp.ok) throw new Error(`PubMed HTTP ${sResp.status}`);
            const sJson = (await sResp.json()) as { esearchresult?: { idlist?: string[] } };
            const ids = sJson.esearchresult?.idlist ?? [];
            if (ids.length === 0) return;

            const sumUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(",")}`;
            const sumResp = await fetch(sumUrl, { signal: AbortSignal.timeout(5500) });
            if (!sumResp.ok) return;
            const sumJson = (await sumResp.json()) as {
              result?: Record<string, { uid?: string; title?: string; fulljournalname?: string; pubdate?: string }>;
            };
            for (const id of ids) {
              const item = sumJson.result?.[id];
              if (!item?.title) continue;
              results.push({
                id: `pm-${id}`,
                source: "PubMed",
                title: item.title,
                subtitle: item.fulljournalname || "NCBI PubMed / NIOSH",
                year: (item.pubdate || "").slice(0, 4) || "n.d.",
                metric: `PMID ${id}`,
                url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
                snippet: "Biomedical & occupational safety study covering WBGT heat strain, steep-slope ergonomics, and fall prevention.",
              });
            }
          } catch (err) {
            warnings.push(err instanceof Error ? err.message : "PubMed unreachable");
          }
        })(),
      );
    }

    if (want("huggingface")) {
      tasks.push(
        (async () => {
          try {
            const matchedKey = query.match(/(depth-anything[\w-]*|whisper[\w-]*|detr|yolo|sam2?|gemma|clip|onnx)/i)?.[0];
            const hfQ = matchedKey || "depth-anything-small";
            const url = `https://huggingface.co/api/models?search=${encodeURIComponent(hfQ)}&limit=4&sort=downloads&direction=-1`;
            const resp = await fetch(url, { signal: AbortSignal.timeout(5500) });
            if (!resp.ok) throw new Error(`Hugging Face HTTP ${resp.status}`);
            const data = (await resp.json()) as Array<{
              id?: string;
              pipeline_tag?: string;
              downloads?: number;
              likes?: number;
              lastModified?: string;
            }>;
            for (const m of data) {
              if (!m.id) continue;
              results.push({
                id: `hf-${m.id}`,
                source: "Hugging Face",
                title: m.id,
                subtitle: m.pipeline_tag || "Transformers.js / ONNX / LiteRT",
                year: (m.lastModified || "").slice(0, 4) || "2026",
                metric: `${(m.downloads ?? 0).toLocaleString()} downloads`,
                url: `https://huggingface.co/${m.id}`,
                snippet: `Open model weights (${m.likes ?? 0} likes) suitable for WebGPU, ONNX Runtime Web, or local edge quantization.`,
              });
            }
          } catch (err) {
            warnings.push(err instanceof Error ? err.message : "Hugging Face Hub unreachable");
          }
        })(),
      );
    }

    await Promise.all(tasks);

    res.json({
      query,
      scannedAt: new Date().toISOString(),
      results,
      warnings,
      externalPortals: [
        { name: "Consensus", url: `https://consensus.app/results/?q=${encodeURIComponent(query)}` },
        { name: "SciSpace", url: `https://scispace.com/search?q=${encodeURIComponent(query)}` },
        { name: "Wiley Scholar Gateway", url: `https://onlinelibrary.wiley.com/action/doSearch?AllField=${encodeURIComponent(query)}` },
        { name: "Roboflow Universe", url: `https://universe.roboflow.com/search?q=${encodeURIComponent("roof hail thermal damage")}` },
        { name: "XDA Local AI & Android NPU", url: `https://www.xda-developers.com/?s=${encodeURIComponent("Snapdragon NPU local AI")}` },
      ],
    });
  });

  app.get("/api/download/apk", async (_req: Request, res: Response) => {
    const apkReleaseUrl =
      "https://github.com/marcusdax/fieldwright-spatial-instrument/releases/download/v1.0.0-android/fieldwright-spatial-instrument-v1.0.0.apk";
    try {
      const apkResp = await fetch(apkReleaseUrl, {
        headers: { "User-Agent": "FieldwrightSpatialInstrument/1.0" },
        signal: AbortSignal.timeout(25000),
      });
      if (!apkResp.ok) {
        res.redirect(302, apkReleaseUrl);
        return;
      }
      const buf = Buffer.from(await apkResp.arrayBuffer());
      res.setHeader("Content-Type", "application/vnd.android.package-archive");
      res.setHeader("Content-Disposition", 'attachment; filename="fieldwright-spatial-instrument-v1.0.0.apk"');
      res.setHeader("Content-Length", String(buf.length));
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.send(buf);
    } catch {
      res.redirect(302, apkReleaseUrl);
    }
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", (request, socket, head) => {
    const reqUrl = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    if (reqUrl.pathname !== "/api/live") return;
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit("connection", ws, request);
    });
  });

  wss.on("connection", async (clientWs: WebSocket, request) => {
    const clients = ensureClients();
    if (!clients) {
      clientWs.send(JSON.stringify({ error: "GEMINI_API_KEY is not configured on the server." }));
      clientWs.close(1011, "Missing API key");
      return;
    }

    const reqUrl = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    const jobCode = (reqUrl.searchParams.get("jobCode") || "FW-SITE").slice(0, 32);
    const address = (reqUrl.searchParams.get("address") || "Active Survey Parcel").slice(0, 140);
    const roofClass = (reqUrl.searchParams.get("roofClass") || "Roof system").slice(0, 80);
    const pitch = (reqUrl.searchParams.get("pitch") || "6:12").slice(0, 24);

    let session: Awaited<ReturnType<typeof clients.liveAi.live.connect>> | null = null;
    let closed = false;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      try {
        session?.close();
      } catch {
        // ignore close error
      }
      session = null;
    };

    clientWs.on("close", cleanup);
    clientWs.on("error", cleanup);

    try {
      session = await clients.liveAi.live.connect({
        model: "gemini-4-live",
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: "Charon",
              },
            },
          },
          systemInstruction:
            `You are Fieldwright Live Voice Assistant helping a field roof inspector hands-free on site. ` +
            `Active parcel: ${jobCode} (${address}), ${roofClass}, pitch ${pitch}. ` +
            `Keep spoken answers crisp, direct, and safety-minded (short sentences suitable for rooftop audio).`,
        },
        callbacks: {
          onopen: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ ready: true }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
            if (content?.turnComplete) {
              clientWs.send(JSON.stringify({ turnComplete: true }));
            }
          },
          onerror: (err: unknown) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              const msg = err instanceof Error ? err.message : "Live voice session error.";
              clientWs.send(JSON.stringify({ error: msg }));
            }
          },
          onclose: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.close(1000, "Gemini session closed");
            }
          },
        },
      });
    } catch (err) {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            error: err instanceof Error ? err.message : "Failed to connect live voice session.",
          }),
        );
        clientWs.close(1011, "Live connect failed");
      }
      return;
    }

    clientWs.on("message", (raw) => {
      if (!session || closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          audio?: string;
          video?: string;
          text?: string;
        };
        if (typeof msg.audio === "string" && msg.audio.length > 0) {
          session.sendRealtimeInput({
            audio: {
              data: msg.audio,
              mimeType: "audio/pcm;rate=16000",
            },
          });
        } else if (typeof msg.video === "string" && msg.video.length > 0) {
          session.sendRealtimeInput({
            video: {
              data: msg.video,
              mimeType: "image/jpeg",
            },
          });
        } else if (typeof msg.text === "string" && msg.text.trim().length > 0) {
          session.sendRealtimeInput({
            text: msg.text.trim().slice(0, 1000),
          });
        }
      } catch {
        // ignore malformed frames
      }
    });
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const noHmrViteClient = `
const sheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
const cspNonce = "document" in globalThis ? document.querySelector("meta[property=csp-nonce]")?.nonce : void 0;
let lastInsertedStyle;
function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (cspNonce) {
      style.setAttribute("nonce", cspNonce);
    }
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => {
        lastInsertedStyle = void 0;
      }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") {
    return url;
  }
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}
function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
class ErrorOverlay extends HTMLElement {}
export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`;

    app.get("/@vite/client", (_req: Request, res: Response) => {
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.send(noHmrViteClient);
    });

    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Fieldwright server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start Fieldwright server:", err);
  process.exit(1);
});
