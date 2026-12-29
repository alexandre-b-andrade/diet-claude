import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { importBackup } from "./backup";
import { registrarRefeicao } from "../coach/diaryTools";
import { db, type Meal } from "./db";
import { buildDemoBackup } from "./demo";
import { conversasDasRefeicoes } from "./mealChat";
import { gravarRefeicao } from "./quick";

const refeicao = (createdAt: number, refeicao = "Almoço"): Meal => ({ date: "2026-12-29", hora: "12:30", refeicao, descricao: "x", itens: [], kcal: 1, proteinaG: 1, carboG: 1, gorduraG: 1, fibraG: 0, classificacao: "dentro", createdAt });
const ev = (nome = "Almoço") => [{ name: "registrar_refeicao", summary: `Refeição registrada: ${nome} · 500 kcal, 30 g proteína` }];

async function conversa(conversationId: number, pergunta: number, resposta: number, toolEvents?: { name: string; summary: string }[]) {
  await db.messages.add({ conversationId, role: "user", content: "comi", createdAt: pergunta });
  return db.messages.add({ conversationId, role: "assistant", content: "ok", createdAt: resposta, toolEvents });
}
const links = async () => conversasDasRefeicoes(await db.meals.toArray());

beforeEach(() => Promise.all([db.meals.clear(), db.messages.clear(), db.conversations.clear()]));

describe("refeição → resposta do coach", () => {
  it("aponta para a resposta que a registrou, e não para outra da mesma conversa", async () => {
    await conversa(7, 1000, 2000, ev("Café da manhã"));
    const certa = await conversa(7, 3000, 4000, ev());
    await conversa(7, 5000, 6000);
    const id = await db.meals.add(refeicao(3500));
    expect((await links()).get(id!)).toBe(`/chat/7?m=${certa}`);
  });
  it("não cria link para o registro rápido nem fora de uma resposta", async () => {
    await conversa(7, 1000, 2000, ev());
    await conversa(7, 3000, 4000);
    await db.meals.bulkAdd([{ ...refeicao(1500), origem: "rapido" }, refeicao(2500), refeicao(3500), refeicao(9000)]);
    expect((await links()).size).toBe(0);
  });
  it("com duas conversas ao mesmo tempo, escolhe a que cita a refeição", async () => {
    await conversa(1, 1000, 2000, ev("Jantar"));
    const certa = await conversa(2, 1100, 2100, ev("Almoço"));
    const id = await db.meals.add(refeicao(1500));
    expect((await links()).get(id!)).toBe(`/chat/2?m=${certa}`);
  });
  it("funciona com a ferramenta do coach e com o registro rápido de verdade", async () => {
    await db.messages.add({ conversationId: 3, role: "user", content: "almocei", createdAt: Date.now() - 5 });
    const item = { nome: "Arroz", quantidade: 100, unidade: "g", kcal: 130, proteinaG: 2, carboG: 28, gorduraG: 0 };
    const out = await registrarRefeicao.run({ refeicao: "Almoço", descricao: "arroz", itens: [item], classificacao: "dentro" });
    await gravarRefeicao({ date: "2026-12-29", hora: "13:00", refeicao: "Almoço", descricao: "rápida", itens: [item], classificacao: "dentro" });
    const r = await db.messages.add({ conversationId: 3, role: "assistant", content: "ok", createdAt: Date.now() + 5, toolEvents: [{ name: "registrar_refeicao", summary: out.summary }] });
    const l = await links();
    const ms = await db.meals.toArray();
    expect(l.get(ms.find((m) => m.descricao === "arroz")!.id!)).toBe(`/chat/3?m=${r}`);
    expect(l.size).toBe(1);
  });
  it("na demonstração, parte das refeições de hoje tem conversa", async () => {
    await importBackup(buildDemoBackup(), "substituir");
    const l = await links();
    expect(l.size).toBe(2);
    expect((await db.conversations.toArray()).every((c) => c.updatedAt <= Date.now())).toBe(true);
  });
});
