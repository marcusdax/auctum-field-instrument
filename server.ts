/**
 * AUCTUM Field server: serves the app and a health check.
 *
 * The field app works offline and talks to no AI service yet. The
 * Fieldwright server (roof chat, voice findings, weather, research radar,
 * APK proxy) is kept for parts in legacy/server.fieldwright.ts. Model calls
 * return here in a later slice, behind a relay that strips personal data
 * first (docs/ARCHITECTURE.md §5).
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Request, type Response } from "express";
import pkg from "./package.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === "production";

async function startServer() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true, app: pkg.name, version: pkg.version });
  });

  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "No such endpoint. The field app works offline; sync arrives in a later release." });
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
