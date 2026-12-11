import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import { ErrorBoundary } from "@/components/field/ErrorBoundary";
import { FieldApp } from "@/components/field/FieldApp";
import "./styles.css";

if (typeof window !== "undefined" && "serviceWorker" in navigator) {
  registerSW({ immediate: true });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <FieldApp />
    </ErrorBoundary>
  </StrictMode>,
);
