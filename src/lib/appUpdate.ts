import { useSyncExternalStore } from "react";
import { hasActiveRuns } from "./coachRuns";
import { hasDraftFiles } from "./drafts";

/** Logo após abrir, recarregar é imperceptível; depois disso, quem decide é o usuário. */
const JANELA_MS = 10_000;
const inicio = Date.now();

let pronta = false;
const listeners = new Set<() => void>();

function ocupado(): boolean {
  const el = document.activeElement;
  return hasActiveRuns() || hasDraftFiles() || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
}

/** Nova versão instalada: recarrega na abertura do app; no meio do uso, só avisa. */
export function onNewVersion() {
  if (Date.now() - inicio < JANELA_MS && !ocupado()) {
    location.reload();
    return;
  }
  pronta = true;
  listeners.forEach((l) => l());
}

export function useUpdateReady(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pronta,
  );
}

/**
 * Depois de uma atualização, telas carregadas sob demanda da versão antiga deixam de existir.
 * Se uma delas falhar, oferece a atualização em vez de quebrar a navegação sem explicação.
 */
export function watchStaleChunks() {
  window.addEventListener("vite:preloadError", () => {
    pronta = true;
    listeners.forEach((l) => l());
  });
}
