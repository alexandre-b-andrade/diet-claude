import { describe, expect, it } from "vitest";
import { comSinal, num } from "./format";
import { proximaRefeicao } from "./nextMeal";

describe("números na tela", () => {
  it("usa vírgula decimal e ponto de milhar", () => {
    expect(num(28.1)).toBe("28,1");
    expect(num(1766)).toBe("1.766");
    expect(num(2.345)).toBe("2,345");
    expect(num(72.46, 1)).toBe("72,5");
    expect(comSinal(0.3)).toBe("+0,3");
    expect(comSinal(-0.47)).toBe("-0,47");
  });
});

describe("próxima refeição", () => {
  const plano = [
    { nome: "Jantar", horario: "19:30" },
    { nome: "Café da manhã", horario: "07:00" },
    { nome: "Almoço", horario: "12:30" },
    { nome: "Lanche da tarde", horario: "16:00" },
    { nome: "Ceia", horario: "a combinar" },
  ];
  const resta = { kcal: 1400, proteinaG: 70 };

  it("segue o horário e divide o que falta entre as refeições que restam", () => {
    const p = proximaRefeicao(plano, [{ refeicao: "cafe da manha", hora: "07:10" }], "10:00", resta);
    expect(p).toEqual({ nome: "Almoço", horario: "12:30", kcal: 600, proteinaG: 30 });
  });
  it("aceita atraso de até 90 minutos e depois considera pulada", () => {
    expect(proximaRefeicao(plano, [], "14:00", resta)?.nome).toBe("Almoço");
    expect(proximaRefeicao(plano, [], "14:01", resta)?.nome).toBe("Lanche da tarde");
  });
  it("registro com outro nome conta para a refeição mais próxima", () => {
    expect(proximaRefeicao(plano, [{ refeicao: "Refeição", hora: "12:50" }], "13:00", resta)?.nome).toBe("Lanche da tarde");
  });
  it("não volta para uma refeição anterior à última registrada", () => {
    expect(proximaRefeicao(plano, [{ refeicao: "Almoço", hora: "08:00" }], "12:40", resta)?.nome).toBe("Lanche da tarde");
  });
  it("sem saldo não sugere calorias; no fim do dia não há próxima", () => {
    expect(proximaRefeicao(plano, [], "19:00", { kcal: -50, proteinaG: 20 })).toEqual({ nome: "Jantar", horario: "19:30", proteinaG: 20 });
    expect(proximaRefeicao(plano, [], "22:00", resta)).toBeUndefined();
    expect(proximaRefeicao([], [], "12:00", resta)).toBeUndefined();
  });
});
