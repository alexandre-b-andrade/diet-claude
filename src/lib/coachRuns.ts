/**
 * Respostas do coach em andamento, fora do ciclo de vida das telas.
 * Uma resposta continua sendo gerada (e é gravada no banco ao terminar) mesmo que o usuário
 * troque de aba; a tela de chat apenas se inscreve para mostrar o progresso.
 */
import { useSyncExternalStore } from "react";
import type { Attachment } from "./attachments";
import type { ToolEvent } from "./claude";

/** Mensagem gravada quando o usuário para a resposta. */
export const ABORTED = "Resposta interrompida.";

export interface StreamingState {
  text: string;
  toolEvents: ToolEvent[];
}

interface RunEntry {
  streaming: StreamingState | null;
  error: string | null;
  controller: AbortController | null;
  /** Resposta terminou enquanto o usuário não estava vendo esta conversa. */
  unseen: boolean;
  /** Anexos da última mensagem, para "Tentar novamente" reenviar a foto. */
  attachments: Attachment[];
}

const runs = new Map<number, RunEntry>();
const listeners = new Set<() => void>();
/** Conversa aberta na tela agora (para saber se a resposta foi vista). */
let viewing: number | undefined;
let version = 0;

/** Intervalo mínimo entre atualizações da tela durante o streaming. */
const EMIT_MS = 60;
let pending: ReturnType<typeof setTimeout> | undefined;

/** Junta os trechos que chegam em rajada: redesenhar a cada token trava celulares simples. */
function emitSoon() {
  pending ??= setTimeout(emit, EMIT_MS);
}

function emit() {
  clearTimeout(pending);
  pending = undefined;
  version++;
  listeners.forEach((l) => l());
}

function entry(id: number): RunEntry {
  let e = runs.get(id);
  if (!e) {
    e = { streaming: null, error: null, controller: null, unseen: false, attachments: [] };
    runs.set(id, e);
  }
  return e;
}

export function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function isRunning(id: number): boolean {
  return Boolean(runs.get(id)?.controller);
}

export function hasActiveRuns(): boolean {
  return [...runs.values()].some((e) => e.controller);
}

export function lastAttachments(id: number): Attachment[] {
  return runs.get(id)?.attachments ?? [];
}

export function beginRun(id: number, attachments: Attachment[] = []): AbortController | null {
  const e = entry(id);
  if (e.controller) return null; // já há uma resposta em andamento nesta conversa
  e.controller = new AbortController();
  e.streaming = { text: "", toolEvents: [] };
  e.error = null;
  e.attachments = attachments;
  e.unseen = false;
  emit();
  return e.controller;
}

export function updateRun(id: number, s: StreamingState) {
  const e = entry(id);
  e.streaming = { text: s.text, toolEvents: [...s.toolEvents] };
  emitSoon();
}

type ReplyListener = (id: number, text: string, error: string | null) => void;
let onReplyAway: ReplyListener | null = null;

/** Registra quem avisa o usuário quando uma resposta termina fora da conversa visível. */
export function setReplyAwayListener(l: ReplyListener | null) {
  onReplyAway = l;
}

export function endRun(id: number, error: string | null = null, text = "") {
  const e = entry(id);
  const aborted = error === ABORTED;
  e.controller = null;
  e.streaming = null;
  e.error = error;
  if (!error) e.attachments = [];
  // Fora da conversa ou com o app em segundo plano: conta como não vista e avisa.
  const away = viewing !== id || (typeof document !== "undefined" && document.visibilityState !== "visible");
  e.unseen = viewing !== id;
  emit();
  if (away && !aborted) onReplyAway?.(id, text, error);
}

export function setRunError(id: number, error: string | null) {
  entry(id).error = error;
  emit();
}

export function stopRun(id: number) {
  runs.get(id)?.controller?.abort();
}

/** A tela de chat informa qual conversa está visível; marca a resposta como vista. */
export function setViewing(id: number | undefined) {
  viewing = id;
  if (id !== undefined && runs.get(id)?.unseen) {
    runs.get(id)!.unseen = false;
    emit();
  }
}

const EMPTY = { streaming: null, error: null };

export function useRun(id: number | undefined): { streaming: StreamingState | null; error: string | null } {
  useSyncExternalStore(subscribe, () => version);
  if (id === undefined) return EMPTY;
  const e = runs.get(id);
  return e ? { streaming: e.streaming, error: e.error } : EMPTY;
}

/** Estado agregado para o indicador na aba Coach. */
export function useCoachActivity(): { running: boolean; unseen: boolean } {
  useSyncExternalStore(subscribe, () => version);
  let running = false;
  let unseen = false;
  for (const e of runs.values()) {
    if (e.controller) running = true;
    if (e.unseen) unseen = true;
  }
  return { running, unseen };
}
