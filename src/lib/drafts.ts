import type { Attachment } from "./attachments";

/** Rascunhos por conversa: trocar de aba (ou atualizar o app) não apaga o que foi digitado. */
const PREFIX = "dietcoach.draft.";
/** Anexos ficam só em memória: são grandes demais para o sessionStorage. */
const anexos = new Map<string, Attachment[]>();

export function getDraft(key: string): string {
  try {
    return sessionStorage.getItem(PREFIX + key) ?? "";
  } catch {
    return "";
  }
}

export function setDraft(key: string, text: string) {
  try {
    if (text) sessionStorage.setItem(PREFIX + key, text);
    else sessionStorage.removeItem(PREFIX + key);
  } catch {
    /* sem storage */
  }
}

export const getDraftFiles = (key: string): Attachment[] => anexos.get(key) ?? [];

export function setDraftFiles(key: string, files: Attachment[]) {
  if (files.length) anexos.set(key, files);
  else anexos.delete(key);
}

export const hasDraftFiles = () => anexos.size > 0;
