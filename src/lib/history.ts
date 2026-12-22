import type { ChatMessage } from "./db";
import type { HistoryTurn } from "./claude";

/** Ferramentas que só leem; não precisam ser lembradas numa nova tentativa. */
const SO_LEITURA = /^(buscar_|consultar_|listar_|calcular_)/;

/**
 * Converte as mensagens gravadas em turnos para a API, que exige alternância user/assistant e
 * recusa conteúdo vazio: uma única resposta em branco travaria a conversa para sempre.
 * Respostas que falharam ficam de fora, mas o que elas já gravaram é avisado ao modelo, para
 * uma nova tentativa não registrar a mesma refeição duas vezes.
 */
export function buildHistory(messages: ChatMessage[]): HistoryTurn[] {
  const turns: HistoryTurn[] = [];
  let gravado: string[] = [];
  for (const m of messages) {
    if (m.error) {
      gravado.push(...(m.toolEvents ?? []).filter((e) => !SO_LEITURA.test(e.name)).map((e) => e.summary));
      continue;
    }
    if (m.role === "assistant") {
      if (!m.content.trim()) continue;
      gravado = [];
    }
    const content = m.attachments?.length ? `${m.content}\n[Anexos enviados: ${m.attachments.join(", ")}]` : m.content;
    const last = turns[turns.length - 1];
    if (last && last.role === m.role && typeof last.content === "string") last.content += `\n\n${content}`;
    else turns.push({ role: m.role, content });
  }
  while (turns.length && turns[0].role === "assistant") turns.shift();
  const last = turns[turns.length - 1];
  if (gravado.length && last?.role === "user" && typeof last.content === "string") {
    last.content += `\n\n[Nota do app: a resposta anterior foi interrompida depois de já gravar: ${gravado.join("; ")}. Não grave de novo.]`;
  }
  return turns;
}

/** Aviso quando a resposta terminou sem estar completa. */
export function avisoDeParada(stopReason: string | null): string | null {
  switch (stopReason) {
    case "refusal":
      return "O modelo recusou responder a esta mensagem.";
    case "max_tokens":
    case "model_context_window_exceeded":
      return "A resposta foi cortada por ser longa demais. Peça para continuar ou divida o pedido.";
    case "tool_use":
      return "O coach precisou de etapas demais e parou antes de concluir. Confira o que foi gravado e peça para continuar.";
    default:
      return null;
  }
}
