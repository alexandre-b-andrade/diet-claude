import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { loadCoachContext } from "../coach/context";
import { COACH_TOOLS } from "../coach/toolsets";
import { importBackup } from "./backup";
import { addDays, todayKey } from "./dates";
import { ALL_TABLES, db, getCombinadosPendentes, type Combinados, type Meal, type Measurement } from "./db";
import { buildDemoBackup } from "./demo";
import { analisarGasto, estimarGasto, proporMetaSugerida, sugerirMeta, type EntradaGasto, type GastoReal } from "./gasto";

const HOJE = "2026-12-22";

function sorteio(seed: number) {
  let s = seed;
  const u = () => (s = (s * 48271) % 2147483647) / 2147483647;
  return { u, normal: () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()) };
}

interface Pessoa {
  gasto: number;
  comeu: number;
  seed?: number;
  ruidoPeso?: number;
  ruidoKcal?: number;
  dias?: number;
  /** Chance de o dia não ter registro e de faltar metade dele. */
  semRegistro?: number;
  parcial?: number;
  /** Fração do que comeu que vai para o diário. */
  anotado?: number;
  pesaACada?: number;
}

function simular({ gasto, comeu, seed = 7, ruidoPeso = 0, ruidoKcal = 0, dias = 28, semRegistro = 0, parcial = 0, anotado = 1, pesaACada = 2 }: Pessoa): Pick<EntradaGasto, "hoje" | "meals" | "pesos" | "primeiroRegistro"> {
  const r = sorteio(seed);
  const meals: Meal[] = [];
  const pesos: Measurement[] = [];
  let peso = 80;
  for (let i = 0; i <= dias; i++) {
    const date = addDays(HOJE, i - dias);
    if (i % pesaACada === 0) pesos.push({ date, tipo: "peso", valor: Math.round((peso + r.normal() * ruidoPeso) * 10) / 10, createdAt: i });
    if (i === dias) break;
    const kcal = comeu + r.normal() * ruidoKcal;
    peso += (kcal - gasto) / 7700;
    if (r.u() < semRegistro) continue;
    const reg = kcal * anotado * (r.u() < parcial ? 0.45 : 1);
    meals.push({ date, hora: "12:00", refeicao: "Almoço", descricao: "x", itens: [], kcal: Math.round(reg), proteinaG: 0, carboG: 0, gorduraG: 0, fibraG: 0, classificacao: "dentro", createdAt: i });
  }
  return { hoje: HOJE, meals, pesos, primeiroRegistro: "2026-01-01" };
}
const pronto = (g: GastoReal) => {
  if (g.status !== "pronto") throw new Error(`status ${g.status} ${JSON.stringify(g.coleta)}`);
  return g;
};

describe("estimativa do gasto real", () => {
  it("sem ruído, encontra o gasto verdadeiro", () => {
    for (const [gasto, comeu] of [[2400, 1900], [2000, 2000], [2600, 2900]]) expect(Math.abs(pronto(estimarGasto(simular({ gasto, comeu }))).brutoKcal - gasto)).toBeLessThan(40);
  });

  it("com ruído realista: sem viés, melhor que a fórmula e margem de 90% honesta", () => {
    const N = 400;
    const r = sorteio(99);
    let dentro = 0;
    let erro = 0;
    let erroFormula = 0;
    let vies = 0;
    let feitos = 0;
    for (let i = 1; i <= N; i++) {
      const gasto = 2300;
      const formulaKcal = gasto + r.normal() * 250;
      const g = estimarGasto({ ...simular({ gasto, comeu: 1850, seed: i * 7919, ruidoPeso: 0.5, ruidoKcal: 250, semRegistro: 0.08, parcial: 0.08 }), tmbKcal: 1550, formulaKcal });
      if (g.status !== "pronto") continue;
      feitos++;
      const d = g.gastoKcal - gasto;
      vies += d;
      erro += d * d;
      erroFormula += (formulaKcal - gasto) ** 2;
      if (Math.abs(d) <= g.margemKcal) dentro++;
    }
    expect(feitos).toBeGreaterThan(N * 0.95);
    expect(Math.abs(vies / feitos)).toBeLessThan(40);
    expect(Math.sqrt(erro / erroFormula)).toBeLessThan(0.65);
    expect(dentro / feitos).toBeGreaterThan(0.85);
    expect(dentro / feitos).toBeLessThan(0.97);
  });

  it("espera dados suficientes", () => {
    expect(estimarGasto({ hoje: HOJE, meals: [], pesos: [] })).toMatchObject({ status: "coletando", coleta: { periodo: 0, diasCompletos: 0 } });
    expect(estimarGasto({ ...simular({ gasto: 2300, comeu: 1900, dias: 14 }), primeiroRegistro: addDays(HOJE, -14) }).status).toBe("coletando");
    expect(estimarGasto(simular({ gasto: 2300, comeu: 1900, pesaACada: 10 })).status).toBe("coletando");
    const s = simular({ gasto: 2300, comeu: 1900 });
    expect(estimarGasto({ ...s, pesos: s.pesos.filter((p) => p.date > addDays(HOJE, -14)) }).status).toBe("coletando");
  });

  it("ignora hoje, dias pela metade e dias marcados pelo usuário", () => {
    const s = simular({ gasto: 2300, comeu: 1900 });
    s.meals[5].kcal = 500;
    s.meals[9].kcal = 1500; // passaria no corte, mas o usuário marcou
    s.meals.push({ ...s.meals[0], date: HOJE, kcal: 100 });
    const g = pronto(estimarGasto({ ...s, incompletos: [s.meals[9].date] }));
    expect(g.mediaKcal).toBe(1900);
    expect(g.coleta).toMatchObject({ diasCompletos: 26, diasIgnorados: 2 });
  });

  it("não aceita um gasto implausível: aponta registro incompleto em vez de baixar a meta", () => {
    const g = estimarGasto({ ...simular({ gasto: 2300, comeu: 2300, anotado: 0.55 }), tmbKcal: 1600, formulaKcal: 2300 });
    expect(g.status).toBe("inconsistente");
  });

  it("nas primeiras semanas de uso não declara confiança alta", () => {
    const s = simular({ gasto: 2300, comeu: 1900, pesaACada: 1 });
    expect(pronto(estimarGasto(s)).confianca).toBe("alta");
    expect(pronto(estimarGasto({ ...s, primeiroRegistro: s.meals[0].date })).confianca).toBe("media");
  });
});

describe("meta sugerida", () => {
  const g = (gastoKcal: number, extra = {}) => ({ status: "pronto", gastoKcal, confianca: "alta", ...extra }) as GastoReal;
  const c = (metaKcal: number, extra: Partial<Combinados> = {}) => ({ status: "aprovado", metaKcal, createdAt: 0, aprovadoEm: 0, ...extra }) as Combinados;

  it("mantém o déficit combinado sobre o gasto real e não deriva nas revisões seguintes", () => {
    const s = sugerirMeta(g(2200), c(2000), "emagrecer", 2400, 0)!;
    expect(s).toEqual({ metaKcal: 1800, deltaKcal: -200, ajusteKcal: -400 });
    expect(sugerirMeta(g(2200), c(1800, { gastoBaseKcal: 2200 }), "emagrecer", 2400, 0)).toBeUndefined();
  });

  it("respeita os limites: 300 kcal por vez, 25% de déficit, 1200 kcal e sinal do objetivo", () => {
    expect(sugerirMeta(g(1800), c(2300), "emagrecer", 2800, 0)!.deltaKcal).toBe(-300);
    expect(sugerirMeta(g(2000), c(1300), "emagrecer", 2300, 0)!.metaKcal).toBe(1500);
    expect(sugerirMeta(g(1400), c(1300), "emagrecer", 1800, 0)!.metaKcal).toBe(1200);
    expect(sugerirMeta(g(2500), c(2200), "manter", 2200, 0)!.metaKcal).toBe(2500);
    expect(sugerirMeta(g(2500), c(2300), "ganhar_massa", 2300, 0)!.ajusteKcal).toBeGreaterThan(0);
  });

  it("desconta as kcal extras dos dias de treino", () => {
    expect(sugerirMeta(g(2200), c(1900, { gastoBaseKcal: 2400 }), "emagrecer", 2400, 100)).toEqual({ metaKcal: 1700, deltaKcal: -200, ajusteKcal: -400 });
  });

  it("não sugere com confiança baixa, mudança pequena, meta recente ou não aprovada", () => {
    expect(sugerirMeta(g(2200, { confianca: "baixa" }), c(2000), "emagrecer", 2400, 0)).toBeUndefined();
    expect(sugerirMeta(g(2350), c(2000), "emagrecer", 2400, 0)).toBeUndefined();
    expect(sugerirMeta(g(2200), c(2000, { aprovadoEm: Date.now() - 5 * 86400000 }), "emagrecer", 2400, 0)).toBeUndefined();
    expect(sugerirMeta(g(2200), c(2000, { status: "proposto" }), "emagrecer", 2400, 0)).toBeUndefined();
  });
});

describe("integração", () => {
  beforeEach(async () => {
    for (const t of ALL_TABLES) await db.table(t).clear();
    await importBackup(buildDemoBackup(new Date()), "substituir");
  });

  it("o coach recebe o gasto medido e calcular_metas passa a usá-lo", async () => {
    const a = await analisarGasto();
    expect(a.usaReal).toBe(true);
    expect((await loadCoachContext()).gasto).toContain("margem de");
    const t = COACH_TOOLS.find((x) => x.name === "calcular_metas")!;
    const r = JSON.parse((await t.run({})).result);
    expect(r.gastoTotalKcal).toBe(a.gastoParaMetasKcal);
    expect(r.origemDoGasto).toContain("medido");
  });

  it("a proposta espera aprovação, guarda o gasto usado e não se repete", async () => {
    const [ap] = await db.combinados.where("status").equals("aprovado").toArray();
    await db.combinados.update(ap.id!, { metaKcal: 1400, gastoBaseKcal: 1650, aprovadoEm: 0 });
    const a = await analisarGasto();
    expect(a.sugestao).toBeDefined();
    expect(await proporMetaSugerida()).toBe(true);
    expect(await proporMetaSugerida()).toBe(false);
    const p = (await getCombinadosPendentes())!;
    expect(p).toMatchObject({ metaKcal: a.sugestao!.metaKcal, metaProteinaG: ap.metaProteinaG, status: "proposto", versao: 3 });
    expect(p.gastoBaseKcal).toBe(a.gastoParaMetasKcal);
    expect((await db.combinados.get(ap.id!))?.status).toBe("aprovado");
  });

  it("registrar o sono não apaga a marca de dia incompleto", async () => {
    const date = todayKey();
    await db.daily.put({ date, diarioIncompleto: true, updatedAt: 1 });
    await COACH_TOOLS.find((x) => x.name === "registrar_dia")!.run({ date, sonoHoras: 7 });
    expect(await db.daily.get(date)).toMatchObject({ diarioIncompleto: true, sonoHoras: 7 });
  });
});
