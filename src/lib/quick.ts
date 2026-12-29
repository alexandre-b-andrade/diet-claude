import { db, type Classificacao, type Combinados, type FavoriteMeal, type Meal, type MealItem, type PortionPref, type Recipe } from "./db";
import { addDays, todayKey } from "./dates";
import { somarItens, type Totais } from "./diary";
import { scoreName, tokens, type FoodHit } from "./foods";

/** Registro rápido, sem API: repetir refeições, favoritas, receitas e porções habituais. */

const r1 = (v: number) => Math.round(v * 10) / 10;

// ---------- Itens com quantidade ajustável ----------

/** Item na tela: valores de referência e a quantidade digitada (em gramas, quando conhecidas). */
export interface ItemEdit {
  base: MealItem;
  valor: number | undefined;
  /** O usuário mudou a quantidade. */
  editado: boolean;
  /** De onde veio a quantidade sugerida, para mostrar na tela. */
  dica?: string;
}

export const unidadeDe = (i: MealItem) => (i.gramas ? "g" : i.unidade);
const medidaDe = (i: MealItem) => i.gramas || i.quantidade || 1;

export const editar = (base: MealItem, valor = medidaDe(base), dica?: string): ItemEdit => ({ base, valor, editado: false, dica });

/** Item final com os macros na proporção da quantidade; undefined se ela estiver vazia ou zerada. */
export function paraItem({ base, valor, editado }: ItemEdit): MealItem | undefined {
  if (!valor || !Number.isFinite(valor) || valor < 0) return undefined;
  const k = valor / medidaDe(base);
  return {
    ...base,
    quantidade: r1((base.quantidade || 1) * k) || (base.quantidade || 1) * k,
    ...(base.gramas ? { gramas: r1(base.gramas * k) } : {}),
    kcal: Math.round(base.kcal * k),
    proteinaG: r1(base.proteinaG * k),
    carboG: r1(base.carboG * k),
    gorduraG: r1(base.gorduraG * k),
    ...(base.fibraG !== undefined ? { fibraG: r1(base.fibraG * k) } : {}),
    ...(editado ? { porcaoConfirmada: true } : {}),
  };
}

/** Alimento da busca, na porção habitual do usuário. */
export function itemDeAlimento(h: FoodHit, p: PorcaoSugerida): ItemEdit {
  const base: MealItem = {
    nome: h.nome,
    quantidade: 100,
    unidade: "g",
    gramas: 100,
    kcal: h.kcal,
    proteinaG: h.proteinaG,
    carboG: h.carboG,
    gorduraG: h.gorduraG,
    fibraG: h.fibraG,
    fonte: h.fonte,
    ...(p.habitual ? { porcaoConfirmada: true } : {}),
  };
  return editar(base, p.gramas, p.dica);
}

/** Alimentos que o usuário já registrou vêm antes; o resto mantém a ordem da busca. */
export function priorizarUsados(hits: FoodHit[], meals: Meal[]): FoodHit[] {
  const usados = new Set(meals.flatMap((m) => m.itens.map((i) => chaveAlimento(i.nome))));
  const usado = (h: FoodHit) => (usados.has(chaveAlimento(h.nome)) ? 0 : 1);
  return [...hits].sort((a, b) => usado(a) - usado(b));
}

/** Uma porção da receita, como item de refeição. */
export function porcaoDaReceita(r: Recipe): MealItem {
  const t = somarItens(r.itens);
  const n = r.porcoes > 0 ? r.porcoes : 1;
  return {
    nome: r.nome,
    quantidade: 1,
    unidade: "porção",
    kcal: Math.round(t.kcal / n),
    proteinaG: r1(t.proteinaG / n),
    carboG: r1(t.carboG / n),
    gorduraG: r1(t.gorduraG / n),
    fibraG: r1(t.fibraG / n),
    fonte: "receita",
  };
}

export function buscarReceitas(receitas: Recipe[], termo: string): Recipe[] {
  const q = tokens(termo);
  return receitas
    .map((r) => ({ r, score: scoreName(r.nome, q) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.r);
}

// ---------- Memória de porções ----------

export const chaveAlimento = (nome: string) => [...new Set(tokens(nome))].sort().join(" ");

export interface PorcaoHabitual {
  nome: string;
  gramas: number;
  medida?: string;
  origem: "definida" | "aprendida";
  /** Registros que embasam uma porção aprendida. */
  n?: number;
}

const JANELA_DIAS = 120;
const MIN_REGISTROS = 2;
const ULTIMOS = 8;

/**
 * Porções aprendidas do diário. Só valem quantidades que o usuário informou ou conferiu:
 * aprender com as estimativas do coach faria um chute errado virar "a porção de sempre".
 */
export function porcoesAprendidas(meals: Meal[], hoje = todayKey()): PorcaoHabitual[] {
  const inicio = addDays(hoje, -JANELA_DIAS);
  const grupos = new Map<string, { nome: string; gramas: number[] }>();
  const recentes = meals.filter((m) => m.date >= inicio).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  for (const m of recentes)
    for (const i of m.itens) {
      if (!i.porcaoConfirmada || !i.gramas) continue;
      const k = chaveAlimento(i.nome);
      const g = grupos.get(k) ?? { nome: i.nome, gramas: [] };
      if (g.gramas.length < ULTIMOS) g.gramas.push(i.gramas);
      grupos.set(k, g);
    }
  return [...grupos.values()]
    .filter((g) => g.gramas.length >= MIN_REGISTROS)
    .map((g) => ({ nome: g.nome, gramas: Math.round(mediana(g.gramas)), origem: "aprendida" as const, n: g.gramas.length }))
    .sort((a, b) => b.n - a.n);
}

function mediana(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Definidas pelo usuário primeiro; as aprendidas completam. */
export function juntarPorcoes(definidas: PortionPref[], meals: Meal[], hoje = todayKey()): PorcaoHabitual[] {
  const chaves = new Set(definidas.map((d) => d.chave));
  return [
    ...[...definidas].sort((a, b) => b.updatedAt - a.updatedAt).map((d) => ({ nome: d.nome, gramas: d.gramas, medida: d.medida, origem: "definida" as const })),
    ...porcoesAprendidas(meals, hoje).filter((p) => !chaves.has(chaveAlimento(p.nome))),
  ];
}

/** Porção que se aplica a um alimento: "arroz" vale para "Arroz, integral, cozido"; a mais específica ganha. */
export function acharPorcao(nome: string, porcoes: PorcaoHabitual[]): PorcaoHabitual | undefined {
  const alvo = tokens(nome);
  let melhor: PorcaoHabitual | undefined;
  let tam = 0;
  for (const p of porcoes) {
    const t = tokens(p.nome);
    if (t.length <= tam || t[0] !== alvo[0] || !t.every((x) => alvo.includes(x))) continue;
    // Porção aprendida vem de um alimento específico: não se estende a outros.
    if (p.origem === "aprendida" && chaveAlimento(p.nome) !== chaveAlimento(nome)) continue;
    melhor = p;
    tam = t.length;
  }
  return melhor;
}

export interface PorcaoSugerida {
  gramas: number;
  dica?: string;
  /** Veio da memória de porções. */
  habitual?: boolean;
}

/** Quantidade inicial de um alimento: porção habitual, última usada, rótulo ou 100 g. */
export function sugerirPorcao(h: Pick<FoodHit, "nome" | "porcaoG">, porcoes: PorcaoHabitual[], meals: Meal[]): PorcaoSugerida {
  const p = acharPorcao(h.nome, porcoes);
  if (p) return { gramas: p.gramas, dica: "sua porção", habitual: true };
  const k = chaveAlimento(h.nome);
  let ultima: { date: string; createdAt: number; gramas: number } | undefined;
  for (const m of meals)
    for (const i of m.itens)
      if (i.gramas && chaveAlimento(i.nome) === k && (!ultima || m.date > ultima.date || (m.date === ultima.date && m.createdAt > ultima.createdAt)))
        ultima = { date: m.date, createdAt: m.createdAt, gramas: i.gramas };
  if (ultima) return { gramas: ultima.gramas, dica: "última vez" };
  if (h.porcaoG) return { gramas: h.porcaoG, dica: "porção do rótulo" };
  return { gramas: 100 };
}

export async function definirPorcao(nome: string, gramas: number, medida?: string) {
  const chave = chaveAlimento(nome);
  if (!chave) throw new Error("Informe o nome do alimento");
  await db.portions.put({ chave, nome: nome.trim(), gramas, ...(medida ? { medida } : {}), updatedAt: Date.now() });
}

export async function lerPorcoes(): Promise<PorcaoHabitual[]> {
  const hoje = todayKey();
  const [definidas, meals] = await Promise.all([db.portions.toArray(), db.meals.where("date").aboveOrEqual(addDays(hoje, -JANELA_DIAS)).toArray()]);
  return juntarPorcoes(definidas, meals, hoje);
}

// ---------- Refeições recentes e favoritas ----------

/** Mesmos alimentos, em qualquer ordem e quantidade. */
const assinatura = (itens: MealItem[]) => itens.map((i) => chaveAlimento(i.nome)).sort().join("|");
/** Mesmos alimentos nas mesmas quantidades. */
const assinaturaExata = (itens: MealItem[]) => itens.map((i) => `${chaveAlimento(i.nome)}:${i.gramas ?? i.quantidade}`).sort().join("|");

export interface RefeicaoRecente {
  meal: Meal;
  vezes: number;
}

/** Refeições distintas do diário, da versão mais recente; as do mesmo tipo (ex.: Almoço) vêm antes. */
export function refeicoesRecentes(meals: Meal[], refeicao: string, limite = 12): RefeicaoRecente[] {
  const vistos = new Map<string, RefeicaoRecente>();
  for (const m of [...meals].sort((a, b) => b.date.localeCompare(a.date) || b.hora.localeCompare(a.hora))) {
    if (!m.itens.length) continue;
    const k = assinatura(m.itens);
    const v = vistos.get(k);
    if (v) v.vezes++;
    else vistos.set(k, { meal: m, vezes: 1 });
  }
  const mesmo = (r: RefeicaoRecente) => (r.meal.refeicao === refeicao ? 0 : 1);
  return [...vistos.values()].sort((a, b) => mesmo(a) - mesmo(b)).slice(0, limite); // sort estável: mantém a recência
}

/** Salva nas favoritas; não duplica a mesma refeição. Devolve false se já existia. */
export async function favoritar(nome: string, refeicao: string | undefined, itens: MealItem[]): Promise<boolean> {
  const k = assinaturaExata(itens);
  if ((await db.favorites.toArray()).some((f) => assinaturaExata(f.itens) === k)) return false;
  const agora = Date.now();
  await db.favorites.add({ nome: nome.trim().slice(0, 80), refeicao, itens, createdAt: agora, updatedAt: agora } satisfies FavoriteMeal);
  return true;
}

// ---------- Gravação ----------

const PADRAO = [
  { nome: "Café da manhã", horario: "07:30" },
  { nome: "Lanche da manhã", horario: "10:00" },
  { nome: "Almoço", horario: "12:30" },
  { nome: "Lanche da tarde", horario: "16:00" },
  { nome: "Jantar", horario: "19:30" },
];

export const opcoesRefeicao = (c?: Pick<Combinados, "refeicoes">) => (c?.refeicoes.length ? c.refeicoes : PADRAO);

const minutos = (h: string) => {
  const [a, b] = h.split(":").map(Number);
  return a * 60 + (b || 0);
};

/** Refeição combinada de horário mais próximo. */
export function refeicaoDaHora(hora: string, opcoes: { nome: string; horario: string }[]): string {
  const dist = (o: { horario: string }) => {
    const d = Math.abs(minutos(o.horario) - minutos(hora));
    return Number.isFinite(d) ? d : Infinity;
  };
  return [...opcoes].sort((a, b) => dist(a) - dist(b))[0]?.nome ?? "Extra";
}

export function descreverItens(itens: MealItem[]): string {
  return itens.map((i) => i.nome).join(" + ").slice(0, 160);
}

const PESO: Record<Classificacao, number> = { dentro: 0, atencao: 1, fora: 2 };

/**
 * Classificação sem o coach: pelo saldo do dia depois da refeição. Ao repetir uma refeição que o
 * coach já tinha marcado como pior, mantém a marca (ele avaliou também a qualidade dos alimentos).
 */
export function classificar(refeicaoKcal: number, consumidoKcal: number, metaKcal: number | undefined, anterior?: Classificacao): { classificacao: Classificacao; motivo?: string } {
  let classificacao: Classificacao = "dentro";
  let motivo: string | undefined;
  const excesso = metaKcal ? consumidoKcal + refeicaoKcal - metaKcal : 0;
  if (metaKcal && excesso > 0) {
    classificacao = excesso > metaKcal * 0.1 ? "fora" : "atencao";
    motivo = `Passa da meta do dia em ${excesso} kcal`;
  }
  if (anterior && PESO[anterior] > PESO[classificacao]) classificacao = anterior;
  return { classificacao, motivo };
}

export async function gravarRefeicao(m: Pick<Meal, "date" | "hora" | "refeicao" | "descricao" | "itens" | "classificacao" | "motivo">): Promise<Totais> {
  const t = somarItens(m.itens);
  await db.meals.add({ ...m, ...t, createdAt: Date.now(), origem: "rapido" });
  return t;
}
