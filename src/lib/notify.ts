/** Avisos de resposta do coach pronta: banner no app e notificação do sistema com o app em segundo plano. */
import { useSyncExternalStore } from "react";
import { loadSettings } from "./settings";

export interface ReplyToast {
  convId: number;
  text: string;
  error: boolean;
  at: number;
}

let toast: ReplyToast | null = null;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function emit() {
  listeners.forEach((l) => l());
}

export function dismissToast() {
  toast = null;
  if (timer) clearTimeout(timer);
  emit();
}

export function useReplyToast(): ReplyToast | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => toast,
  );
}

function preview(text: string): string {
  const flat = text
    .replace(/\|[-:\s|]+\|/g, " ")
    .replace(/[*_`]/g, "")
    .replace(/[#>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > 120 ? `${flat.slice(0, 117)}…` : flat;
}

export function chatUrl(convId: number): string {
  return `${location.origin}${location.pathname}#/chat/${convId}`;
}

/** Chamado quando uma resposta termina fora da conversa que está na tela. */
export async function notifyReplyReady(convId: number, text: string, error: string | null) {
  if (!loadSettings().notifyReplies) return;
  const body = error ? `A resposta falhou: ${error}` : preview(text) || "Toque para ver a resposta.";
  const title = error ? "Coach: a resposta não foi concluída" : "Resposta do coach pronta";

  // Banner dentro do app (visível quando o usuário voltar, se estiver fora).
  toast = { convId, text: body, error: Boolean(error), at: Date.now() };
  if (timer) clearTimeout(timer);
  timer = setTimeout(dismissToast, 12_000);
  emit();

  // Notificação do sistema só com o app fora de vista, para não duplicar o banner.
  if (document.visibilityState === "visible") return;
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const opts: NotificationOptions = { body, tag: `coach-${convId}`, icon: "icons/icon-192.png", badge: "icons/icon-192.png", data: { url: chatUrl(convId) } };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, opts);
    else {
      const n = new Notification(title, opts);
      n.onclick = () => {
        window.focus();
        location.hash = `#/chat/${convId}`;
        n.close();
      };
    }
  } catch {
    /* sem suporte */
  }
}

const ASKED_KEY = "dietcoach.notifyAsked";

/** Pede permissão uma única vez, no gesto de enviar a primeira mensagem. */
export function maybeAskNotificationPermission() {
  try {
    if (!loadSettings().notifyReplies) return;
    if (typeof Notification === "undefined" || Notification.permission !== "default") return;
    if (localStorage.getItem(ASKED_KEY)) return;
    localStorage.setItem(ASKED_KEY, "1");
    void Notification.requestPermission();
  } catch {
    /* ignore */
  }
}

/** Abre a conversa quando o service worker avisa que a notificação foi tocada. */
export function installNotificationClickHandler() {
  navigator.serviceWorker?.addEventListener("message", (ev) => {
    const data = ev.data as { type?: string; url?: string } | undefined;
    if (data?.type === "open-url" && data.url) {
      const hash = data.url.split("#")[1];
      if (hash) location.hash = `#${hash}`;
    }
  });
}
