import type { Meal, Refeicao } from "./db";
import { normalize } from "./text";

/** Depois disso, a refeição planejada é considerada pulada. */
const TOLERANCIA_MIN = 90;
/** Um registro com outro nome conta para a refeição planejada mais próxima, até esta distância. */
const PROXIMIDADE_MIN = 60;

const minutos = (hora: string): number | undefined => {
  const m = /^(\d{1,2}):(\d{2})/.exec(hora.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
};

/** Peso de cada refeição na divisão do que falta no dia. */
function peso(nome: string): number {
  const n = normalize(nome);
  if (/almoco|jantar/.test(n)) return 3;
  if (/lanche|ceia|colacao|pre treino|pos treino/.test(n)) return 1;
  return 2;
}

export interface ProximaRefeicao {
  nome: string;
  horario: string;
  /** Parte do que falta no dia que cabe a esta refeição; ausente quando a meta já foi atingida. */
  kcal?: number;
  proteinaG?: number;
}

/** Próxima refeição combinada ainda não registrada, com uma sugestão de tamanho. */
export function proximaRefeicao(plano: Refeicao[], feitas: Pick<Meal, "refeicao" | "hora">[], agora: string, restante: { kcal: number; proteinaG: number }): ProximaRefeicao | undefined {
  const t = minutos(agora) ?? 0;
  const itens = plano
    .map((r) => ({ nome: r.nome.trim(), horario: r.horario.trim(), min: minutos(r.horario), feita: false }))
    .filter((r): r is typeof r & { min: number } => Boolean(r.nome) && r.min !== undefined)
    .sort((a, b) => a.min - b.min);

  const semNome = feitas.filter((m) => {
    const igual = itens.find((r) => !r.feita && normalize(r.nome) === normalize(m.refeicao));
    if (igual) igual.feita = true;
    return !igual;
  });
  for (const m of semNome) {
    const min = minutos(m.hora);
    if (min === undefined) continue;
    const perto = itens.filter((r) => !r.feita && Math.abs(r.min - min) <= PROXIMIDADE_MIN).sort((a, b) => Math.abs(a.min - min) - Math.abs(b.min - min))[0];
    if (perto) perto.feita = true;
  }

  // O que vem antes da última refeição já feita foi pulado.
  const ultimaFeita = Math.max(-1, ...itens.filter((r) => r.feita && r.min <= t).map((r) => r.min));
  const pendentes = itens.filter((r) => !r.feita && r.min > ultimaFeita && r.min >= t - TOLERANCIA_MIN);
  const prox = pendentes[0];
  if (!prox) return undefined;
  const parte = peso(prox.nome) / pendentes.reduce((s, r) => s + peso(r.nome), 0);
  return {
    nome: prox.nome,
    horario: prox.horario,
    ...(restante.kcal > 0 ? { kcal: Math.round((restante.kcal * parte) / 10) * 10 } : {}),
    ...(restante.proteinaG > 0 ? { proteinaG: Math.round(restante.proteinaG * parte) } : {}),
  };
}
