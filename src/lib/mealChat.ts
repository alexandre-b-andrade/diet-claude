import { db, type Meal } from "./db";

/**
 * Endereço da resposta do coach em que cada refeição foi registrada (id da refeição → rota).
 * A ligação é pelo horário: o coach grava a refeição depois da mensagem anterior da conversa e
 * antes de a resposta ser salva. Assim vale também para o histórico e para backups mesclados,
 * em que os ids mudam. Refeições registradas de outra forma ficam de fora.
 */
export async function conversasDasRefeicoes(meals: Meal[]): Promise<Map<number, string>> {
  const links = new Map<number, string>();
  const doCoach = meals.filter((m) => m.id !== undefined && m.origem !== "rapido");
  if (!doCoach.length) return links;
  const desde = Math.min(...doCoach.map((m) => m.createdAt));
  const ate = Math.max(...doCoach.map((m) => m.createdAt));
  // Uma resposta leva minutos; um dia de folga cobre o app suspenso no meio dela.
  const respostas = await db.messages
    .where("createdAt")
    .between(desde, ate + 86_400_000, true, true)
    .filter((r) => r.role === "assistant" && Boolean(r.toolEvents?.some((e) => e.name === "registrar_refeicao")))
    .toArray();
  const janelas = await Promise.all(
    respostas.map(async (r) => {
      const conversa = await db.messages.where("conversationId").equals(r.conversationId).sortBy("createdAt");
      const anterior = conversa[conversa.findIndex((m) => m.id === r.id) - 1];
      return { r, inicio: anterior?.createdAt ?? r.createdAt };
    }),
  );
  for (const m of doCoach) {
    const candidatas = janelas.filter((j) => j.inicio <= m.createdAt && m.createdAt <= j.r.createdAt).sort((a, b) => a.r.createdAt - b.r.createdAt);
    // Duas conversas ao mesmo tempo: prefere a que cita esta refeição.
    const cita = candidatas.find((j) => j.r.toolEvents!.some((e) => e.name === "registrar_refeicao" && e.summary.includes(`: ${m.refeicao} ·`)));
    const escolhida = cita ?? candidatas[0];
    if (escolhida) links.set(m.id!, `/chat/${escolhida.r.conversationId}?m=${escolhida.r.id}`);
  }
  return links;
}
