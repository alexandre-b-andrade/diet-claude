import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { loadCoachContext, resumoAtalhos } from "../coach/context";
import { COACH_TOOLS } from "../coach/toolsets";
import { exportBackup, importBackup } from "./backup";
import { todayKey } from "./dates";
import { ALL_TABLES, db, type Meal, type MealItem } from "./db";
import { searchTaco } from "./foods";
import { acharPorcao, classificar, definirPorcao, editar, favoritar, gravarRefeicao, itemDeAlimento, juntarPorcoes, lerPorcoes, paraItem, porcaoDaReceita, porcoesAprendidas, priorizarUsados, refeicaoDaHora, refeicoesRecentes, sugerirPorcao, opcoesRefeicao } from "./quick";

const it100 = (nome: string, gramas: number, extra: Partial<MealItem> = {}): MealItem => ({ nome, quantidade: gramas, unidade: "g", gramas, kcal: gramas, proteinaG: gramas / 10, carboG: 0, gorduraG: 0, ...extra });
const meal = (date: string, itens: MealItem[], extra: Partial<Meal> = {}): Meal => ({ date, hora: "12:00", refeicao: "Almoço", descricao: itens.map((i) => i.nome).join(), itens, kcal: 0, proteinaG: 0, carboG: 0, gorduraG: 0, fibraG: 0, classificacao: "dentro", createdAt: 1, ...extra });
const tool = (nome: string, input: unknown) => {
  const t = COACH_TOOLS.find((x) => x.name === nome)!;
  return t.run(t.schema.parse(input));
};

beforeEach(async () => {
  for (const t of ALL_TABLES) await db.table(t).clear();
});

describe("quantidade", () => {
  it("recalcula macros na proporção e recusa quantidade vazia ou zero", () => {
    const e = editar({ ...it100("Ovo", 100), quantidade: 2, unidade: "unidade", kcal: 143, proteinaG: 13 });
    expect(paraItem({ ...e, valor: 150, editado: true })).toMatchObject({ gramas: 150, quantidade: 3, kcal: 215, proteinaG: 19.5, porcaoConfirmada: true });
    expect(paraItem(e)?.porcaoConfirmada).toBeUndefined();
    for (const valor of [undefined, 0, NaN]) expect(paraItem({ ...e, valor })).toBeUndefined();
  });

  it("divide a receita pelo rendimento e aceita meia porção", () => {
    const p = porcaoDaReceita({ nome: "Panqueca", porcoes: 4, itens: [it100("Aveia", 200), it100("Ovo", 200)], createdAt: 1, updatedAt: 1 });
    expect(p).toMatchObject({ kcal: 100, proteinaG: 10, unidade: "porção", fonte: "receita" });
    expect(paraItem({ ...editar(p), valor: 0.5, editado: true })).toMatchObject({ quantidade: 0.5, kcal: 50 });
  });
});

describe("memória de porções", () => {
  it("aprende só com quantidades do usuário, nunca com estimativas do coach", () => {
    const ok = { porcaoConfirmada: true };
    const meals = [
      meal("2026-12-01", [it100("Arroz branco", 120, ok), it100("Feijão", 300)]),
      meal("2026-12-02", [it100("arroz branco", 130, ok), it100("Feijão", 300)]),
      meal("2026-12-03", [it100("Banana", 90, ok)]),
      meal("2020-01-01", [it100("Banana", 90, ok)]),
    ];
    expect(porcoesAprendidas(meals, "2026-12-20")).toEqual([expect.objectContaining({ gramas: 125, n: 2, origem: "aprendida" })]);
  });

  it("a porção definida vale para variações, a mais específica ganha e a primeira palavra precisa bater", () => {
    const p = juntarPorcoes([{ chave: "arroz", nome: "Arroz", gramas: 120, updatedAt: 1 }, { chave: "arroz integral", nome: "arroz integral", gramas: 90, updatedAt: 2 }, { chave: "leite", nome: "Leite", gramas: 200, updatedAt: 3 }], []);
    expect(acharPorcao("Arroz, tipo 1, cozido", p)?.gramas).toBe(120);
    expect(acharPorcao("Arroz, integral, cozido", p)?.gramas).toBe(90);
    expect(acharPorcao("Café com leite", p)).toBeUndefined();
  });

  it("sugere porção habitual, última usada, rótulo e 100 g, nessa ordem", () => {
    const h = searchTaco("arroz cozido", 1)[0];
    const meals = [meal("2026-12-01", [it100(h.nome, 80)]), meal("2026-12-02", [it100(h.nome, 95)])];
    expect(sugerirPorcao(h, juntarPorcoes([{ chave: "arroz", nome: "arroz", gramas: 120, updatedAt: 1 }], []), meals)).toMatchObject({ gramas: 120, habitual: true });
    expect(sugerirPorcao(h, [], meals)).toMatchObject({ gramas: 95, dica: "última vez" });
    expect(sugerirPorcao({ ...h, porcaoG: 30 }, [], []).gramas).toBe(30);
    expect(sugerirPorcao(h, [], []).gramas).toBe(100);
    expect(paraItem(itemDeAlimento(h, { gramas: 200 }))?.kcal).toBe(Math.round(h.kcal * 2));
  });
});

describe("recentes, favoritas e classificação", () => {
  it("agrupa repetidas, usa a mais recente e prioriza o mesmo tipo de refeição", () => {
    const r = refeicoesRecentes([meal("2026-12-01", [it100("Arroz", 100)]), meal("2026-12-03", [it100("Arroz", 150)]), meal("2026-12-04", [it100("Pão", 50)], { refeicao: "Jantar" })], "Almoço");
    expect(r.map((x) => [x.meal.date, x.vezes])).toEqual([["2026-12-03", 2], ["2026-12-04", 1]]);
  });

  it("mostra primeiro na busca o que o usuário já registrou", () => {
    const hits = searchTaco("ovo", 10);
    const alvo = hits[2];
    const r = priorizarUsados(hits, [meal("2026-12-01", [it100(alvo.nome, 50)])]);
    expect([r[0].ref, r.length]).toEqual([alvo.ref, hits.length]);
  });

  it("não duplica favoritas iguais", async () => {
    expect(await favoritar("A", "Almoço", [it100("Arroz", 100), it100("Ovo", 50)])).toBe(true);
    expect(await favoritar("B", "Almoço", [it100("Ovo", 50), it100("Arroz", 100)])).toBe(false);
    expect(await favoritar("C", "Almoço", [it100("Arroz", 200), it100("Ovo", 50)])).toBe(true);
  });

  it("classifica pelo saldo e mantém a pior avaliação do coach", () => {
    expect(classificar(500, 1000, 1800)).toEqual({ classificacao: "dentro", motivo: undefined });
    expect(classificar(500, 1400, 1800)).toEqual({ classificacao: "atencao", motivo: "Passa da meta do dia em 100 kcal" });
    expect(classificar(800, 1400, 1800).classificacao).toBe("fora");
    expect(classificar(300, 0, 1800, "fora").classificacao).toBe("fora");
    expect(classificar(300, 0, undefined).classificacao).toBe("dentro");
  });

  it("escolhe a refeição pelo horário", () => {
    expect(refeicaoDaHora("12:50", opcoesRefeicao())).toBe("Almoço");
    expect(refeicaoDaHora("22:00", [{ nome: "Jantar", horario: "20:00" }, { nome: "Livre", horario: "quando der" }])).toBe("Jantar");
  });
});

describe("coach e backup", () => {
  it("o que o coach salva aparece no contexto e na busca", async () => {
    await tool("salvar_porcao", { alimento: "arroz", gramas: 120, medida: "1 concha" });
    await tool("salvar_receita", { nome: "Panqueca", porcoes: 2, itens: [{ nome: "Aveia", quantidade: 100, unidade: "g", gramas: 100, kcal: 400, proteinaG: 14, carboG: 67, gorduraG: 8 }] });
    await tool("salvar_receita", { nome: "panqueca", porcoes: 4, itens: [{ nome: "Aveia", quantidade: 100, unidade: "g", gramas: 100, kcal: 400, proteinaG: 14, carboG: 67, gorduraG: 8 }] });
    expect(await db.recipes.count()).toBe(1);
    await tool("registrar_refeicao", { refeicao: "Almoço", descricao: "Arroz", classificacao: "dentro", itens: [{ nome: "Arroz", quantidade: 1, unidade: "concha", gramas: 120, kcal: 150, proteinaG: 3, carboG: 30, gorduraG: 0, porcaoInformada: true }] });
    const m = (await db.meals.toArray())[0];
    expect(m.itens[0].porcaoConfirmada).toBe(true);
    await tool("salvar_favorita", { id: m.id });
    const txt = resumoAtalhos(await loadCoachContext());
    for (const s of ["arroz 120 g (1 concha)", "panqueca 100 kcal", "Arroz (150 kcal)"]) expect(txt).toContain(s);
    expect((await tool("buscar_alimento", { termo: "panqueca" })).result).toContain("receitasDoUsuario");
  });

  it("vai e volta no backup sem duplicar; a porção mais nova ganha", async () => {
    await definirPorcao("arroz", 120);
    await favoritar("A", undefined, [it100("Arroz", 100)]);
    const b = await exportBackup();
    await db.portions.update("arroz", { gramas: 150, updatedAt: Date.now() + 1000 });
    await importBackup(b, "mesclar");
    expect([await db.favorites.count(), (await lerPorcoes())[0].gramas]).toEqual([1, 150]);
    await importBackup(b, "substituir");
    expect((await lerPorcoes())[0].gramas).toBe(120);
  });

  it("grava com os totais somados", async () => {
    await gravarRefeicao({ date: todayKey(), hora: "12:00", refeicao: "Almoço", descricao: "x", itens: [it100("A", 100), it100("B", 50)], classificacao: "dentro" });
    expect((await db.meals.toArray())[0]).toMatchObject({ kcal: 150, proteinaG: 15 });
  });
});
