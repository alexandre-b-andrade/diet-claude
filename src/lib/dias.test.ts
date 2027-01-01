import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { addDays, diaValido, diasDoMes, somarMeses, todayKey } from "./dates";
import { db, getCombinadosDoDia, type Combinados } from "./db";

describe("dias e meses", () => {
  it("atravessa a virada do ano e anos bissextos", () => {
    expect(somarMeses("2027-01", -1)).toBe("2026-12");
    expect(somarMeses("2026-12", 1)).toBe("2027-01");
    expect(diasDoMes("2028-02")).toHaveLength(29);
    expect(diasDoMes("2026-12").at(-1)).toBe("2026-12-31");
  });
  it("só aceita data real e passada no endereço", () => {
    expect(diaValido("2026-12-31", "2027-01-01")).toBe("2026-12-31");
    for (const d of [null, "", "abc", "2026-02-31", "2027-01-01", "2030-01-01"]) expect(diaValido(d, "2027-01-01")).toBe("2027-01-01");
  });
});

describe("Combinados que valiam no dia", () => {
  const c = (versao: number, status: Combinados["status"], aprovado?: Date) => ({ versao, status, createdAt: 1, aprovadoEm: aprovado?.getTime(), metaKcal: versao * 1000 }) as Combinados;
  beforeEach(() => db.combinados.clear());
  it("usa a versão da época, a partir do dia da aprovação", async () => {
    await db.combinados.bulkAdd([c(1, "substituido", new Date(2026, 9, 1, 9)), c(2, "substituido"), c(3, "aprovado", new Date(2026, 10, 1, 23, 30)), c(4, "proposto")]);
    const v = async (d: string) => (await getCombinadosDoDia(d))?.versao;
    expect(await v("2026-10-31")).toBe(1);
    expect(await v("2026-11-01")).toBe(3);
    expect(await v("2026-09-01")).toBe(1);
    expect(await v(todayKey())).toBe(3);
  });
  it("sem nenhuma aprovação, usa a proposta", async () => {
    await db.combinados.add(c(1, "proposto"));
    expect((await getCombinadosDoDia(addDays(todayKey(), -3)))?.versao).toBe(1);
  });
});
