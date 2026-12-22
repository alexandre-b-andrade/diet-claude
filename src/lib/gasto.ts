import { db, getCombinadosAtivos, getCombinadosPendentes, getProfile, type Activity, type Combinados, type DailyLog, type Meal, type Measurement, type Objetivo, type Profile } from "./db";
import { umPorDia } from "./body";
import { addDays, fromDateKey, todayKey } from "./dates";
import { somarRefeicoes } from "./diary";
import { KCAL_MIN } from "./limits";
import { FATOR_ATIVIDADE, idadeAnos, macrosDaMeta, tmbMifflin } from "./metas";

/**
 * Gasto calórico real, pelo balanço de energia:
 *   gasto = média de kcal registradas − variação diária do peso × 7700 kcal/kg
 *
 * O peso oscila com água e o diário tem falhas, então o resultado vem com margem de erro e é
 * combinado com a fórmula: com poucos dados a fórmula pesa mais; com muitos, o que foi medido.
 */

const KCAL_POR_KG = 7700;
const JANELA_DIAS = 28;
export const MIN_PERIODO = 21;
export const MIN_DIAS = 14;
export const MIN_PESAGENS = 6;
/** Período mínimo entre a primeira e a última pesagem. */
export const MIN_DIAS_PESO = 17;
const MIN_COBERTURA = 0.6;
/** Um dia com menos que isso da mediana provavelmente tem refeições faltando. */
const FRACAO_DIA_COMPLETO = 0.6;
/** Erro típico (desvio padrão) da fórmula com fator de atividade, em kcal/dia. */
const ERRO_FORMULA = 250;
/** Oscilação mínima do peso de um dia para o outro (kg), mesmo que a amostra pareça mais estável. */
const RUIDO_PESO = 0.4;
const Z90 = 1.64;

export type Confianca = "alta" | "media" | "baixa";

export interface Coleta {
  inicio: string;
  fim: string;
  periodo: number;
  diasCompletos: number;
  diasNecessarios: number;
  /** Dias com refeições, mas deixados de fora por parecerem ou estarem marcados como incompletos. */
  diasIgnorados: number;
  pesagens: number;
  /** Dias entre a primeira e a última pesagem. */
  diasPeso: number;
}

export type GastoReal =
  | { status: "coletando"; coleta: Coleta }
  /** Os números não fecham com o corpo: quase sempre comida não registrada. */
  | { status: "inconsistente"; coleta: Coleta; brutoKcal: number }
  | {
      status: "pronto";
      coleta: Coleta;
      /** Melhor estimativa: medição combinada com a fórmula. */
      gastoKcal: number;
      /** Margem de 90%. */
      margemKcal: number;
      confianca: Confianca;
      /** Só a medição, sem a fórmula. */
      brutoKcal: number;
      mediaKcal: number;
      pesoPorSemanaKg: number;
    };

export interface EntradaGasto {
  hoje: string;
  meals: Meal[];
  pesos: Measurement[];
  incompletos?: string[];
  /** Data da primeira refeição já registrada, inclusive fora da janela. */
  primeiroRegistro?: string;
  tmbKcal?: number;
  formulaKcal?: number;
}

export function estimarGasto(e: EntradaGasto): GastoReal {
  const fim = addDays(e.hoje, -1); // hoje ainda não acabou
  const porDia = new Map<string, Meal[]>();
  const janela = addDays(e.hoje, -JANELA_DIAS);
  for (const m of e.meals) if (m.date >= janela && m.date <= fim) porDia.set(m.date, [...(porDia.get(m.date) ?? []), m]);
  const primeiroDia = [...porDia.keys()].sort()[0];
  // Quem já usa o app há mais tempo: buracos no começo da janela contam como dias sem registro.
  const inicio = e.primeiroRegistro && e.primeiroRegistro < janela ? janela : (primeiroDia ?? fim);
  const periodo = primeiroDia ? diasEntre(inicio, fim) + 1 : 0;

  const marcados = new Set(e.incompletos ?? []);
  const dias = [...porDia].map(([date, ms]) => ({ date, kcal: somarRefeicoes(ms).kcal }));
  const validos = dias.filter((d) => !marcados.has(d.date));
  const corte = mediana(validos.map((d) => d.kcal)) * FRACAO_DIA_COMPLETO;
  const kcal = validos.filter((d) => d.kcal > 0 && d.kcal >= corte).map((d) => d.kcal);

  // A pesagem da manhã seguinte já reflete o último dia da janela.
  const pesos = umPorDia(e.pesos).filter((p) => p.date >= inicio && p.date <= e.hoje);
  const coleta: Coleta = {
    inicio,
    fim,
    periodo,
    diasCompletos: kcal.length,
    diasNecessarios: Math.max(MIN_DIAS, Math.ceil(Math.max(periodo, MIN_PERIODO) * MIN_COBERTURA)),
    diasIgnorados: dias.length - kcal.length,
    pesagens: pesos.length,
    diasPeso: pesos.length ? diasEntre(pesos[0].date, pesos.at(-1)!.date) : 0,
  };
  if (periodo < MIN_PERIODO || kcal.length < coleta.diasNecessarios || pesos.length < MIN_PESAGENS || coleta.diasPeso < MIN_DIAS_PESO) return { status: "coletando", coleta };

  const media = kcal.reduce((a, b) => a + b, 0) / kcal.length;
  const varKcal = kcal.reduce((s, k) => s + (k - media) ** 2, 0) / (kcal.length - 1);
  const reta = regressao(pesos.map((p) => ({ x: diasEntre(inicio, p.date), y: p.valor })));
  const bruto = media - reta.porDia * KCAL_POR_KG;

  const min = e.tmbKcal ?? 1000;
  const max = e.tmbKcal ? e.tmbKcal * 2.5 : 6000;
  if (bruto < min || bruto > max) return { status: "inconsistente", coleta, brutoKcal: Math.round(bruto) };

  // Média ponderada pela precisão de cada fonte.
  const varBruto = (reta.erro * KCAL_POR_KG) ** 2 + varKcal / kcal.length;
  const pesoMedicao = e.formulaKcal ? ERRO_FORMULA ** 2 / (ERRO_FORMULA ** 2 + varBruto) : 1;
  const gasto = e.formulaKcal ? pesoMedicao * bruto + (1 - pesoMedicao) * e.formulaKcal : bruto;
  const margem = Z90 * Math.sqrt(varBruto * pesoMedicao);
  // Na primeira semana de dieta sai muita água, o que infla o gasto aparente.
  const comecoRecente = !e.primeiroRegistro || inicio < addDays(e.primeiroRegistro, 7);
  const confianca: Confianca = margem > 260 ? "baixa" : margem > 170 || comecoRecente ? "media" : "alta";
  return {
    status: "pronto",
    coleta,
    gastoKcal: arred(gasto, 10),
    margemKcal: arred(margem, 10),
    confianca,
    brutoKcal: Math.round(bruto),
    mediaKcal: Math.round(media),
    pesoPorSemanaKg: Math.round(reta.porDia * 7 * 100) / 100,
  };
}

const arred = (v: number, passo: number) => Math.round(v / passo) * passo;
const diasEntre = (a: string, b: string) => Math.round((fromDateKey(b).getTime() - fromDateKey(a).getTime()) / 86400000);

function mediana(v: number[]): number {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Inclinação por mínimos quadrados e o erro padrão dela. */
function regressao(p: { x: number; y: number }[]): { porDia: number; erro: number } {
  const n = p.length;
  const mx = p.reduce((s, q) => s + q.x, 0) / n;
  const my = p.reduce((s, q) => s + q.y, 0) / n;
  const sxx = p.reduce((s, q) => s + (q.x - mx) ** 2, 0);
  const porDia = p.reduce((s, q) => s + (q.x - mx) * (q.y - my), 0) / sxx;
  const residuo = Math.sqrt(p.reduce((s, q) => s + (q.y - my - porDia * (q.x - mx)) ** 2, 0) / (n - 2));
  return { porDia, erro: Math.max(residuo, RUIDO_PESO) / Math.sqrt(sxx) };
}

/** TMB e gasto pela fórmula, se o perfil tiver os dados. */
export function gastoFormula(p?: Profile): { tmbKcal: number; gastoKcal: number } | undefined {
  if (!p?.nivelAtividade || !p.pesoAtualKg) return undefined;
  const idade = p.nascimento ? idadeAnos(p.nascimento) : NaN;
  const tmbKcal = p.bioimpedancia?.tmbKcal ?? (p.sexo && p.alturaCm && Number.isFinite(idade) ? tmbMifflin(p.sexo, p.pesoAtualKg, p.alturaCm, idade) : undefined);
  return tmbKcal ? { tmbKcal, gastoKcal: Math.round(tmbKcal * FATOR_ATIVIDADE[p.nivelAtividade]) } : undefined;
}

// ---------- Meta sugerida ----------

/** Déficit ou superávit aceito, como fração do gasto. */
const FAIXA_AJUSTE: Record<Objetivo, [min: number, max: number]> = {
  emagrecer: [-0.25, -0.1],
  saude: [-0.2, 0],
  manter: [0, 0],
  ganhar_massa: [0.05, 0.15],
};
const MUDANCA_MINIMA = 100;
const MUDANCA_MAXIMA = 300;
const DIAS_ENTRE_REVISOES = 14;

export interface SugestaoMeta {
  metaKcal: number;
  /** Mudança em relação à meta vigente. */
  deltaKcal: number;
  /** Ajuste médio sobre o gasto que a meta sugerida produz. */
  ajusteKcal: number;
}

/**
 * Nova meta que mantém o ritmo combinado, agora sobre o gasto real. Muda no máximo 300 kcal por vez
 * e só quando a diferença é relevante, a estimativa é confiável e a meta atual já teve tempo de agir.
 */
export function sugerirMeta(g: GastoReal, c: Combinados | undefined, objetivo: Objetivo | undefined, formulaKcal: number | undefined, extraTreinoKcal: number, agora = Date.now()): SugestaoMeta | undefined {
  if (g.status !== "pronto" || g.confianca === "baixa" || !c || c.status !== "aprovado" || !objetivo) return undefined;
  if (agora - (c.aprovadoEm ?? c.createdAt) < DIAS_ENTRE_REVISOES * 86400000) return undefined;
  // O gasto usado quando a meta foi definida: comparar com a fórmula de novo descontaria duas vezes.
  const base = c.gastoBaseKcal ?? formulaKcal ?? g.gastoKcal;
  const [min, max] = FAIXA_AJUSTE[objetivo];
  const planejado = Math.min(max * g.gastoKcal, Math.max(min * g.gastoKcal, c.metaKcal + extraTreinoKcal - base));
  const ideal = g.gastoKcal + planejado - extraTreinoKcal;
  const delta = Math.min(MUDANCA_MAXIMA, Math.max(-MUDANCA_MAXIMA, ideal - c.metaKcal));
  const metaKcal = Math.max(KCAL_MIN, arred(c.metaKcal + delta, 50));
  if (Math.abs(metaKcal - c.metaKcal) < MUDANCA_MINIMA) return undefined;
  return { metaKcal, deltaKcal: metaKcal - c.metaKcal, ajusteKcal: Math.round(metaKcal + extraTreinoKcal - g.gastoKcal) };
}

/** Média diária das kcal extras de treino no período: a meta dos Combinados é a dos dias sem treino. */
export function extraMedioTreino(activities: Activity[], c: Combinados | undefined, coleta: Coleta): number {
  if (!c?.treinoAjusteKcal || !coleta.periodo) return 0;
  const dias = new Set(activities.filter((a) => a.date >= coleta.inicio && a.date <= coleta.fim).map((a) => a.date)).size;
  return Math.round((dias / coleta.periodo) * c.treinoAjusteKcal);
}

export interface AnaliseGasto {
  gasto: GastoReal;
  formulaKcal?: number;
  extraTreinoKcal: number;
  sugestao?: SugestaoMeta;
  /** Gasto a usar em metas novas: o real quando confiável; senão, a fórmula. */
  gastoParaMetasKcal?: number;
  usaReal: boolean;
}

export async function analisarGasto(hoje = todayKey()): Promise<AnaliseGasto> {
  const inicio = addDays(hoje, -JANELA_DIAS);
  const [profile, combinados, meals, primeira, pesos, activities, daily] = await Promise.all([
    getProfile(),
    getCombinadosAtivos(),
    db.meals.where("date").between(inicio, hoje, true, true).toArray(),
    db.meals.orderBy("date").first(),
    db.measurements.where("tipo").equals("peso").toArray(),
    db.activities.where("date").between(inicio, hoje, true, true).toArray(),
    db.daily.where("date").between(inicio, hoje, true, true).toArray(),
  ]);
  const f = gastoFormula(profile);
  const gasto = estimarGasto({
    hoje,
    meals,
    pesos,
    incompletos: daily.filter((d: DailyLog) => d.diarioIncompleto).map((d) => d.date),
    primeiroRegistro: primeira?.date,
    tmbKcal: f?.tmbKcal,
    formulaKcal: f?.gastoKcal,
  });
  const extraTreinoKcal = extraMedioTreino(activities, combinados, gasto.coleta);
  const usaReal = gasto.status === "pronto" && gasto.confianca !== "baixa";
  return {
    gasto,
    formulaKcal: f?.gastoKcal,
    extraTreinoKcal,
    sugestao: sugerirMeta(gasto, combinados, profile?.objetivo, f?.gastoKcal, extraTreinoKcal),
    gastoParaMetasKcal: usaReal ? gasto.gastoKcal : f?.gastoKcal,
    usaReal,
  };
}

/** Cria a proposta de Combinados com a meta sugerida; nada muda até o usuário aprovar. */
export async function proporMetaSugerida(): Promise<boolean> {
  const { gasto, sugestao, formulaKcal } = await analisarGasto();
  const atual = await getCombinadosAtivos();
  if (gasto.status !== "pronto" || !sugestao || !atual || (await getCombinadosPendentes())) return false;
  const { id: _i, aprovadoEm: _a, ...resto } = atual;
  await db.combinados.add({
    ...resto,
    ...macrosDaMeta(sugestao.metaKcal, atual.metaProteinaG),
    metaKcal: sugestao.metaKcal,
    gastoBaseKcal: gasto.gastoKcal,
    versao: (await db.combinados.count()) + 1,
    status: "proposto",
    createdAt: Date.now(),
    racional: `Meta calculada pelo app a partir do seu gasto real: ${gasto.gastoKcal} kcal/dia (margem de ${gasto.margemKcal})${formulaKcal ? `, contra ${formulaKcal} da fórmula` : ""}. Base: ${gasto.coleta.diasCompletos} dias completos com média de ${gasto.mediaKcal} kcal e peso variando ${gasto.pesoPorSemanaKg} kg por semana. A nova meta mantém o ritmo combinado, com ajuste médio de ${sugestao.ajusteKcal} kcal/dia. Proteína mantida em ${atual.metaProteinaG} g.`,
  });
  return true;
}

/** Texto para o contexto do coach. */
export function gastoEmTexto({ gasto: g, formulaKcal, sugestao }: AnaliseGasto): string {
  const c = g.coleta;
  const formula = formulaKcal ? ` Pela fórmula: ${formulaKcal} kcal/dia.` : "";
  if (g.status === "coletando") return `Ainda sem dados suficientes: ${c.diasCompletos} de ${c.diasNecessarios} dias completos, ${c.pesagens} de ${MIN_PESAGENS} pesagens (${c.diasPeso} de ${MIN_DIAS_PESO} dias entre a primeira e a última), ${c.periodo} de ${MIN_PERIODO} dias de período.${formula}`;
  if (g.status === "inconsistente") return `Inconsistente: diário e peso dariam ${g.brutoKcal} kcal/dia, implausível para o corpo do usuário. Provável comida não registrada ou porções subestimadas. Não reduza metas com base nisso; ajude a melhorar o registro.${formula}`;
  return (
    `${g.gastoKcal} kcal/dia, margem de ${g.margemKcal}, confiança ${g.confianca} (${c.diasCompletos} dias completos com média de ${g.mediaKcal} kcal, ${c.pesagens} pesagens, peso ${g.pesoPorSemanaKg} kg/semana).${formula}` +
    (sugestao ? ` O app sugere mudar a meta para ${sugestao.metaKcal} kcal (${sugestao.deltaKcal > 0 ? "+" : ""}${sugestao.deltaKcal}).` : "")
  );
}
