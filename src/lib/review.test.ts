import "fake-indexeddb/auto";
import Anthropic from "@anthropic-ai/sdk";
import { beforeEach, describe, expect, it } from "vitest";
import { COACH_TOOLS } from "../coach/toolsets";
import { importBackup, exportBackup, type Backup } from "./backup";
import { bioNoPerfil, medidaNoPerfil, medidaRemovida } from "./bodySync";
import { ABORTED, describeError } from "./claude";
import { ALL_TABLES, db, getProfile, upsertProfile, type ChatMessage, type Meal } from "./db";
import { todayKey } from "./dates";
import { searchTaco } from "./foods";
import { avisoDeParada, buildHistory } from "./history";
import { calcularMetas, idadeAnos } from "./metas";
import { metricasSemana } from "./weekly";

const meal = (date: string, descricao: string, createdAt: number, extra: Partial<Meal> = {}) =>
  ({ date, hora: "12:00", refeicao: "Almoço", descricao, itens: [], kcal: 500, proteinaG: 30, carboG: 50, gorduraG: 15, fibraG: 5, classificacao: "fora", createdAt, ...extra }) as unknown as Meal;
const backup = (tables: Record<string, unknown[]>) => ({ app: "diet-coach", version: 1, exportedAt: "", tables }) as Backup;

beforeEach(async () => {
  for (const t of ALL_TABLES) await db.table(t).clear();
});

describe("mesclar backup", () => {
  it("não apaga um registro local com o mesmo id de outro aparelho, e reimportar não duplica", async () => {
    const id = await db.meals.add(meal("2026-12-01", "minha", 1));
    const outro = backup({ meals: [{ ...meal("2026-11-01", "outro aparelho", 2), id }] });
    await importBackup(outro, "mesclar");
    await importBackup(outro, "mesclar");
    expect((await db.meals.toArray()).map((m) => m.descricao).sort()).toEqual(["minha", "outro aparelho"]);
  });

  it("leva as mensagens para a conversa certa e não duplica ao reimportar o próprio backup", async () => {
    const mine = await db.conversations.add({ title: "Minha", kind: "coach", createdAt: 1, updatedAt: 1 });
    await db.messages.add({ conversationId: mine, role: "user", content: "oi", createdAt: 1 });
    const outro = backup({
      conversations: [{ id: mine, title: "Outra", kind: "coach", createdAt: 5, updatedAt: 5, summary: "r", summarizedUntilId: 1 }],
      messages: [{ id: 1, conversationId: mine, role: "user", content: "de lá", createdAt: 6 }],
    });
    await importBackup(outro, "mesclar");
    await importBackup(outro, "mesclar");
    await importBackup(await exportBackup(), "mesclar");
    const convs = await db.conversations.toArray();
    expect(convs.map((c) => c.title).sort()).toEqual(["Minha", "Outra"]);
    const outra = convs.find((c) => c.title === "Outra")!;
    const msgs = await db.messages.where("conversationId").equals(outra.id!).toArray();
    expect(msgs.map((m) => m.content)).toEqual(["de lá"]);
    expect(outra.summarizedUntilId).toBe(msgs[0].id);
    expect(await db.messages.count()).toBe(2);
  });

  it("mantém um único combinado aprovado", async () => {
    const c = (versao: number, aprovadoEm: number) => ({ versao, status: "aprovado", aprovadoEm, createdAt: aprovadoEm, metaKcal: 1800 });
    await db.combinados.add(c(1, 10) as never);
    await importBackup(backup({ combinados: [{ ...c(4, 20), id: 1 }] }), "mesclar");
    const ap = await db.combinados.where("status").equals("aprovado").toArray();
    expect(ap.map((x) => x.versao)).toEqual([4]);
  });
});

describe("histórico enviado à API", () => {
  const m = (role: "user" | "assistant", content: string, extra: Partial<ChatMessage> = {}) => ({ conversationId: 1, role, content, createdAt: 1, ...extra }) as ChatMessage;

  it("nunca contém conteúdo vazio nem termina em assistant após uma resposta em branco", () => {
    const h = buildHistory([m("user", "oi"), m("assistant", ""), m("user", "e agora?")]);
    expect(h).toEqual([{ role: "user", content: "oi\n\ne agora?" }]);
  });

  it("avisa o que já foi gravado por uma resposta que falhou, sem repetir consultas", () => {
    const ev = [
      { name: "buscar_alimento", summary: "Busca: ovo" },
      { name: "registrar_refeicao", summary: "Refeição registrada: Almoço" },
    ];
    const h = buildHistory([m("user", "almocei"), m("assistant", "parcial", { error: "x", toolEvents: ev as never })]);
    expect(h).toHaveLength(1);
    expect(h[0].content).toContain("Refeição registrada: Almoço");
    expect(h[0].content).toContain("Não grave de novo");
    expect(h[0].content).not.toContain("Busca");
  });

  it("explica respostas incompletas", () => {
    expect(avisoDeParada("end_turn")).toBeNull();
    for (const r of ["refusal", "max_tokens", "tool_use"]) expect(avisoDeParada(r)).toBeTruthy();
  });

  it("trata a interrupção pelo usuário como interrupção, não como erro da API", () => {
    expect(describeError(new Anthropic.APIUserAbortError())).toBe(ABORTED);
  });
});

describe("cálculos", () => {
  it("idade só muda no dia do aniversário, em qualquer fuso", () => {
    expect(idadeAnos("1990-05-10", new Date(2026, 4, 9, 12))).toBe(35);
    expect(idadeAnos("1990-05-10", new Date(2026, 4, 10, 0, 5))).toBe(36);
    expect(idadeAnos("10/05/1990", new Date(2026, 4, 10))).toBe(36);
    expect(idadeAnos("sem data", new Date())).toBeNaN();
  });

  it("conta só as refeições da semana", () => {
    const ms = [meal("2026-12-01", "a", 1), meal("2026-12-08", "b", 2), meal("2026-12-09", "c", 3)];
    const r = metricasSemana("2026-11-30", "2026-12-06", ms, [], [], []);
    expect([r.refeicoesFora, r.totalRefeicoes]).toEqual([1, 1]);
  });

  it("informa o déficit efetivo quando o piso de 1200 kcal é aplicado", () => {
    const r = calcularMetas({ sexo: "feminino", idade: 60, alturaCm: 150, pesoKg: 45, nivelAtividade: "sedentario", objetivo: "emagrecer", ajusteKcal: -900 });
    expect(r.metaKcal).toBe(1200);
    expect(r.ajusteKcal).toBe(1200 - r.gastoTotalKcal);
  });

  it("encontra alimentos no plural", () => {
    for (const q of ["ovos", "bananas", "ovos cozidos", "maçãs", "feijões", "arroz", "lentilhas"]) expect(searchTaco(q, 3).length, q).toBeGreaterThan(0);
    expect(searchTaco("ovos cozidos", 1)[0].nome).toMatch(/^Ovo/);
  });
});

describe("perfil e medidas", () => {
  it("um peso antigo não substitui o atual; apagar o último volta ao anterior", async () => {
    await upsertProfile({ pesoAtualKg: 80 });
    const add = async (date: string, valor: number) => {
      const id = await db.measurements.add({ date, tipo: "peso", valor, createdAt: Date.now() });
      await medidaNoPerfil("peso", date, valor);
      return (await db.measurements.get(id))!;
    };
    await add("2020-01-01", 95);
    expect((await getProfile())?.pesoAtualKg).toBe(80);
    await add("2020-02-01", 90);
    expect((await getProfile())?.pesoAtualKg).toBe(90);
    const errado = await add(todayKey(), 780);
    expect((await getProfile())?.pesoAtualKg).toBe(780);
    await db.measurements.delete(errado.id!);
    await medidaRemovida(errado);
    expect((await getProfile())?.pesoAtualKg).toBe(90);
  });

  it("um laudo antigo de bioimpedância não substitui o mais recente", async () => {
    await bioNoPerfil("2026-06-01", { tmbKcal: 1500 } as never);
    await bioNoPerfil("2025-06-01", { tmbKcal: 1300 } as never);
    expect((await getProfile())?.bioimpedancia).toMatchObject({ data: "2026-06-01", tmbKcal: 1500 });
  });
});

describe("validação das ferramentas", () => {
  const ok = (nome: string, input: unknown) => COACH_TOOLS.find((t) => t.name === nome)!.schema.safeParse(input).success;
  it("recusa datas e valores que gerariam registros invisíveis ou absurdos", () => {
    expect(ok("registrar_peso", { pesoKg: 80, date: "2026-12-01" })).toBe(true);
    for (const date of ["ontem", "2026-12-1", "01/12/2026"]) expect(ok("registrar_peso", { pesoKg: 80, date }), date).toBe(false);
    expect(ok("registrar_peso", { pesoKg: 7850 })).toBe(false);
  });
});
