import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import { ErrorBoundary } from "@/components/auctum/ErrorBoundary";
import { AuctumShell } from "@/components/auctum/AuctumShell";
import "./styles.css";

if (typeof window !== "undefined" && "serviceWorker" in navigator) {
  registerSW({ immediate: true });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <AuctumShell />
    </ErrorBoundary>
  </StrictMode>,
);
