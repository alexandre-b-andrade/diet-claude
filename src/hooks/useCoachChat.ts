import { useCallback } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import type { Attachment } from "../lib/attachments";
import { describeError, runTurn, userContent, type HistoryTurn } from "../lib/claude";
import { db, type ChatMessage, type Conversation } from "../lib/db";
import { estimateCostUsd } from "../lib/pricing";
import { summarizeMessages } from "../lib/summarize";
import { logError } from "../lib/diag";
import { maybeAskNotificationPermission } from "../lib/notify";
import { getApiKey, loadSettings, useSettings } from "../lib/settings";
import { beginRun, endRun, isRunning, setRunError, stopRun, updateRun, useRun, type StreamingState } from "../lib/coachRuns";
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
  const stop = useCallback(() => {
    if (conversationId !== undefined) stopRun(conversationId);
  }, [conversationId]);

  return { messages, streaming, error, send, run, stop, ready: Boolean(apiKey) };
}

/**
 * Gera a resposta do coach para o histórico atual de uma conversa. Roda fora do React:
 * trocar de aba não cancela; a resposta é gravada no banco ao terminar.
 */
export async function runCoachTurn(convId: number, mode: CoachMode, attachments: Attachment[] = []): Promise<void> {
  const apiKey = getApiKey();
  if (!apiKey) return;
  const controller = beginRun(convId);
  if (!controller) return; // já em andamento
  const state: StreamingState = { text: "", toolEvents: [] };
  try {
    const all = (await db.messages.where("conversationId").equals(convId).sortBy("createdAt")).filter((m) => !m.error);
    const conv = await db.conversations.get(convId);
    let summary = conv?.summary;
    let stored = all.filter((m) => !conv?.summarizedUntilId || (m.id ?? 0) > conv.summarizedUntilId);
    if (stored.length > HISTORY_LIMIT) {
      // Resume o excedente com Haiku e guarda na conversa; falha aqui não impede a resposta.
      const antigas = stored.slice(0, stored.length - KEEP_RECENT);
      try {
        const r = await summarizeMessages(apiKey, summary, antigas);
        summary = r.text;
        await db.conversations.update(convId, { summary, summarizedUntilId: antigas.at(-1)!.id });
        await db.usage.add({
          createdAt: Date.now(),
          model: "claude-haiku-5-5",
          inputTokens: r.usage.inputTokens,
          outputTokens: r.usage.outputTokens,
          cacheWriteTokens: 0,
          cacheReadTokens: 0,
          costUsd: estimateCostUsd("claude-haiku-5-5", { inputTokens: r.usage.inputTokens, outputTokens: r.usage.outputTokens, cacheWriteTokens: 0, cacheReadTokens: 0 }),
        });
        stored = stored.slice(-KEEP_RECENT);
      } catch {
        stored = stored.slice(-HISTORY_LIMIT);
      }
    }
    const history = mergeTurns(stored);
    // Anexos só vão na mensagem atual (a última do usuário); o arquivo não é persistido.
    if (attachments.length && history.length) {
      const last = history[history.length - 1];
      if (last.role === "user" && typeof last.content === "string") last.content = userContent(last.content, attachments);
    }

    const context = await loadCoachContext();
    const result = await runTurn({
      apiKey,
      model: loadSettings().model,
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
    });
    await db.messages.add({
      conversationId: convId,
      role: "assistant",
      content: result.text,
      toolEvents: result.toolEvents,
      createdAt: Date.now(),
    });
    await db.conversations.update(convId, { updatedAt: Date.now() });
    await db.usage.add({
      createdAt: Date.now(),
      model: result.servedBy,
      ...result.usage,
      costUsd: estimateCostUsd(result.servedBy, result.usage),
    });
    endRun(convId, result.stopReason === "refusal" ? "O modelo recusou responder a esta mensagem." : null, result.text);
  } catch (err) {
    logError("coach.run", err);
    const msg = describeError(err);
    if (state.text) {
      await db.messages
        .add({ conversationId: convId, role: "assistant", content: state.text, toolEvents: state.toolEvents, createdAt: Date.now(), error: msg })
        .catch(() => {});
    }
    endRun(convId, msg, state.text);
  }
}

export async function createConversation(kind: Conversation["kind"], title = kind === "onboarding" ? "Entrevista inicial" : "Nova conversa"): Promise<number> {
  const now = Date.now();
  const id = await db.conversations.add({ title, kind, createdAt: now, updatedAt: now });
  return id as number;
}

/** A API exige alternância user/assistant; junta mensagens consecutivas do mesmo papel. */
function mergeTurns(history: ChatMessage[]): HistoryTurn[] {
  const turns: HistoryTurn[] = [];
  for (const m of history) {
    const last = turns[turns.length - 1];
    const content = m.attachments?.length ? `${m.content}\n[Anexos enviados: ${m.attachments.join(", ")}]` : m.content;
    if (last && last.role === m.role && typeof last.content === "string") last.content += `\n\n${content}`;
    else turns.push({ role: m.role, content });
  }
  while (turns.length && turns[0].role === "assistant") turns.shift();
  return turns;
}
