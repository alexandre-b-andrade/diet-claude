import { useCallback } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import type { Attachment } from "../lib/attachments";
import { ABORTED, describeError, runTurn, userContent } from "../lib/claude";
import { avisoDeParada, buildHistory } from "../lib/history";
import { db, type ChatMessage, type Conversation } from "../lib/db";
import { estimateCostUsd, type TokenUsage } from "../lib/pricing";
import { summarizeMessages } from "../lib/summarize";
import { logError } from "../lib/diag";
import { maybeAskNotificationPermission } from "../lib/notify";
import { getApiKey, loadSettings, useSettings } from "../lib/settings";
import { beginRun, endRun, isRunning, lastAttachments, setRunError, stopRun, updateRun, useRun, type StreamingState } from "../lib/coachRuns";
import { buildPrompt, type CoachMode } from "../coach/systemPrompt";
import { loadCoachContext } from "../coach/context";
import { COACH_TOOLS, ONBOARDING_TOOLS } from "../coach/toolsets";

/** Acima disso, as mensagens mais antigas são resumidas e saem do contexto. */
const HISTORY_LIMIT = 40;
/** Quantas mensagens recentes ficam íntegras após um resumo. */
const KEEP_RECENT = 24;

export type { StreamingState };

export function useCoachChat(conversationId: number | undefined, mode: CoachMode) {
  const { apiKey } = useSettings();
  const { streaming, error } = useRun(conversationId);

  const messages = useLiveQuery(
    () =>
      conversationId === undefined
        ? []
        : db.messages.where("conversationId").equals(conversationId).sortBy("createdAt"),
    [conversationId],
  );

  const send = useCallback(
    async (text: string, attachments: Attachment[] = []) => {
      if (conversationId === undefined) {
        logError("send", new Error("conversationId undefined"));
        return;
      }
      if (isRunning(conversationId)) {
        setRunError(conversationId, "Aguarde a resposta atual terminar ou toque em Parar.");
        return;
      }
      if (!getApiKey()) {
        setRunError(conversationId, "API key não encontrada. Configure em Configurações.");
        return;
      }
      const trimmed = text.trim();
      if (!trimmed && !attachments.length) return;
      setRunError(conversationId, null);

      try {
        const now = Date.now();
        const isFirst = !(await db.messages.where("conversationId").equals(conversationId).count());
        await db.messages.add({
          conversationId,
          role: "user",
          content: trimmed || "(anexo)",
          attachments: attachments.map((a) => a.name),
          createdAt: now,
        });
        await db.conversations.update(conversationId, {
          updatedAt: now,
          ...(isFirst && mode === "coach" ? { title: (trimmed || attachments[0]?.name || "Conversa").slice(0, 60) } : {}),
        });
      } catch (err) {
        logError("send.db", err);
        setRunError(conversationId, `Não foi possível gravar a mensagem no aparelho: ${describeError(err)}`);
        return;
      }

      maybeAskNotificationPermission();
      // Não aguarda: a resposta segue em segundo plano mesmo se a tela for fechada.
      void runCoachTurn(conversationId, mode, attachments);
    },
    [conversationId, mode],
  );

  const run = useCallback((convId: number) => runCoachTurn(convId, mode), [mode]);
  /** Refaz a última resposta, com a mesma foto ou PDF se ainda estiver na memória. */
  const retry = useCallback(() => {
    if (conversationId !== undefined) void runCoachTurn(conversationId, mode, lastAttachments(conversationId));
  }, [conversationId, mode]);
  const stop = useCallback(() => {
    if (conversationId !== undefined) stopRun(conversationId);
  }, [conversationId]);

  return { messages, streaming, error, send, run, retry, stop, ready: Boolean(apiKey) };
}

/** Grava a resposta, a menos que a conversa tenha sido apagada enquanto ela era gerada. */
async function saveReply(m: ChatMessage) {
  await db.transaction("rw", db.conversations, db.messages, async () => {
    if (!(await db.conversations.get(m.conversationId))) return;
    await db.messages.add(m);
    await db.conversations.update(m.conversationId, { updatedAt: m.createdAt });
  });
}

const NO_USAGE: TokenUsage = { inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0 };

async function saveUsage(model: string, usage: TokenUsage) {
  await db.usage.add({ createdAt: Date.now(), model, ...usage, costUsd: estimateCostUsd(model, usage) });
}

/**
 * Gera a resposta do coach para o histórico atual de uma conversa. Roda fora do React:
 * trocar de aba não cancela; a resposta é gravada no banco ao terminar.
 */
export async function runCoachTurn(convId: number, mode: CoachMode, attachments: Attachment[] = []): Promise<void> {
  const apiKey = getApiKey();
  if (!apiKey) return;
  const controller = beginRun(convId, attachments);
  if (!controller) return; // já em andamento
  const state: StreamingState = { text: "", toolEvents: [] };
  const model = loadSettings().model;
  let usage = NO_USAGE;
  let usageSaved = false;
  try {
    const all = await db.messages.where("conversationId").equals(convId).sortBy("createdAt");
    const conv = await db.conversations.get(convId);
    let summary = conv?.summary;
    let stored = all.filter((m) => !conv?.summarizedUntilId || (m.id ?? 0) > conv.summarizedUntilId);
    if (stored.length > HISTORY_LIMIT) {
      // Resume o excedente com Haiku e guarda na conversa; falha aqui não impede a resposta.
      const antigas = stored.slice(0, stored.length - KEEP_RECENT);
      try {
        const r = await summarizeMessages(apiKey, summary, antigas.filter((m) => !m.error));
        summary = r.text;
        await db.conversations.update(convId, { summary, summarizedUntilId: antigas.at(-1)!.id });
        await saveUsage("claude-haiku-5-5", { ...NO_USAGE, ...r.usage });
        stored = stored.slice(-KEEP_RECENT);
      } catch {
        stored = stored.slice(-HISTORY_LIMIT);
      }
    }
    const history = buildHistory(stored);
    // Anexos só vão na mensagem atual (a última do usuário); o arquivo não é persistido.
    if (attachments.length && history.length) {
      const last = history[history.length - 1];
      if (last.role === "user" && typeof last.content === "string") last.content = userContent(last.content, attachments);
    }

    const context = await loadCoachContext();
    const result = await runTurn({
      apiKey,
      model,
      prompt: buildPrompt(mode, context, new Date(), summary),
      history,
      tools: mode === "onboarding" ? ONBOARDING_TOOLS : COACH_TOOLS,
      signal: controller.signal,
      onText: (delta) => {
        state.text += delta;
        updateRun(convId, state);
      },
      onToolEvent: (ev) => {
        state.toolEvents.push(ev);
        updateRun(convId, state);
      },
      onUsage: (u) => {
        usage = u;
      },
    });
    usageSaved = true;
    await saveUsage(result.servedBy, result.usage);

    let aviso = avisoDeParada(result.stopReason);
    let content = result.text.trim();
    if (!content && !aviso) {
      // O modelo encerrou só com ferramentas: mostra o que foi feito em vez de um balão vazio.
      if (result.toolEvents.length) content = "Pronto, está registrado.";
      else aviso = "O coach não devolveu nenhum texto. Tente de novo.";
    }
    // Com `error`, a resposta aparece na tela mas não volta para o modelo como histórico.
    const falhou = Boolean(aviso) && (!content || result.stopReason === "refusal");
    if (content || result.toolEvents.length) {
      await saveReply({ conversationId: convId, role: "assistant", content, toolEvents: result.toolEvents, createdAt: Date.now(), ...(falhou ? { error: aviso! } : {}) });
    }
    endRun(convId, aviso, content);
  } catch (err) {
    const msg = describeError(err);
    if (msg !== ABORTED) logError("coach.run", err);
    // As chamadas já concluídas nesta resposta foram cobradas.
    if (!usageSaved && usage !== NO_USAGE) await saveUsage(model, usage).catch(() => {});
    if (state.text || state.toolEvents.length) {
      await saveReply({ conversationId: convId, role: "assistant", content: state.text, toolEvents: state.toolEvents, createdAt: Date.now(), error: msg }).catch(() => {});
    }
    endRun(convId, msg, state.text);
  }
}

export async function createConversation(kind: Conversation["kind"], title = kind === "onboarding" ? "Entrevista inicial" : "Nova conversa"): Promise<number> {
  const now = Date.now();
  const id = await db.conversations.add({ title, kind, createdAt: now, updatedAt: now });
  return id as number;
}
