import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { z } from "zod";
import { registerSW } from "virtual:pwa-register";
import "./index.css";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import { installGlobalErrorHandlers, logError } from "./lib/diag";
import { setReplyAwayListener } from "./lib/coachRuns";
import { onNewVersion, watchStaleChunks } from "./lib/appUpdate";
import { installNotificationClickHandler, notifyReplyReady } from "./lib/notify";

installGlobalErrorHandlers();
installNotificationClickHandler();
setReplyAwayListener((id, text, error) => void notifyReplyReady(id, text, error));
registerSW({ immediate: true, onNeedReload: onNewVersion, onRegisterError: (e) => logError("sw.register", e) });
// Os dados só existem neste aparelho: pede ao navegador para não apagá-los quando faltar espaço.
void navigator.storage?.persist?.().catch(() => false);
// O zod compila validadores com eval, que a política de segurança da página bloqueia.
z.config({ jitless: true });
watchStaleChunks();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
