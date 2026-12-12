/** Plugin rehype: marca colunas numéricas das tabelas com a classe "num" (alinhadas à direita). */

interface HNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HNode[];
}

const NUM = /^[-+−~≈]?\s*\d[\d.,\s]*(?:\s*(?:g|kg|mg|mcg|kcal|cal|ml|l|%|cm|h|min|x|un|kcal\/dia|g\/dia))?$/i;
const EMPTY = /^[-–—]?$/;

function text(n: HNode): string {
  if (n.type === "text") return n.value ?? "";
  return (n.children ?? []).map(text).join("");
}

export function isNumericCell(s: string): boolean {
  return NUM.test(s.trim());
}

function rows(table: HNode): HNode[] {
  const out: HNode[] = [];
  for (const sec of table.children ?? []) {
    if (sec.tagName === "tr") out.push(sec);
    else if (sec.tagName === "thead" || sec.tagName === "tbody") for (const r of sec.children ?? []) if (r.tagName === "tr") out.push(r);
  }
  return out;
}

const cells = (tr: HNode) => (tr.children ?? []).filter((c) => c.tagName === "td" || c.tagName === "th");

function addClass(n: HNode, cls: string) {
  n.properties ??= {};
  const cur = n.properties.className;
  const list = Array.isArray(cur) ? (cur as string[]) : typeof cur === "string" ? cur.split(" ") : [];
  if (!list.includes(cls)) list.push(cls);
  n.properties.className = list;
  delete n.properties.align; // a decisão é nossa, não do Markdown
}

function processTable(table: HNode) {
  const all = rows(table);
  const body = all.filter((r) => cells(r).some((c) => c.tagName === "td"));
  if (!body.length) return;
  const nCols = Math.max(...all.map((r) => cells(r).length));
  for (let col = 1; col < nCols; col++) {
    const vals = body.map((r) => text(cells(r)[col] ?? { type: "text", value: "" }).trim()).filter((v) => !EMPTY.test(v));
    if (!vals.length) continue;
    const numeric = vals.filter(isNumericCell).length / vals.length >= 0.6;
    if (!numeric) continue;
    for (const r of all) {
      const c = cells(r)[col];
      if (c) addClass(c, "num");
    }
  }
}

function walk(n: HNode) {
  if (n.tagName === "table") processTable(n);
  for (const c of n.children ?? []) walk(c);
}

export default function rehypeNumericColumns() {
  return (tree: HNode) => walk(tree);
}
