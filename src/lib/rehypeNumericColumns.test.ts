import { describe, expect, it } from "vitest";
import rehypeNumericColumns, { isNumericCell } from "./rehypeNumericColumns";

const t = (v: string) => ({ type: "text", value: v });
const cell = (tag: string, v: string) => ({ type: "element", tagName: tag, properties: {}, children: [t(v)] });
const row = (tag: string, vs: string[]) => ({ type: "element", tagName: "tr", properties: {}, children: vs.map((v) => cell(tag, v)) });

describe("numeric table columns", () => {
  it("recognizes numbers with units and pt-BR separators", () => {
    for (const v of ["120", "3,0", "1.007", "893 kcal", "36 g", "~250 g", "12%", "−300"]) expect(isNumericCell(v)).toBe(true);
    for (const v of ["Arroz branco", "Calorias", "3 colheres", "Total"]) expect(isNumericCell(v)).toBe(false);
  });

  it("marks numeric columns (header included), never the first column", () => {
    const table = {
      type: "element",
      tagName: "table",
      children: [
        { type: "element", tagName: "thead", children: [row("th", ["", "Consumido", "Meta", "Nota"])] },
        { type: "element", tagName: "tbody", children: [row("td", ["Calorias", "1.007", "1.900", "ok"]), row("td", ["Proteína", "36 g", "150 g", "baixa"])] },
      ],
    };
    rehypeNumericColumns()(table as never);
    const head = table.children[0].children[0].children as { properties: { className?: string[] } }[];
    const body = table.children[1].children[0].children as { properties: { className?: string[] } }[];
    expect(head.map((c) => c.properties.className?.includes("num") ?? false)).toEqual([false, true, true, false]);
    expect(body.map((c) => c.properties.className?.includes("num") ?? false)).toEqual([false, true, true, false]);
  });
});
