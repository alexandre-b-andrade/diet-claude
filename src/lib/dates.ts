/** Datas no fuso do aparelho, formato YYYY-MM-DD. */
export function toDateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function fromDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(key: string, n: number): string {
  const d = fromDateKey(key);
  d.setDate(d.getDate() + n);
  return toDateKey(d);
}

export function todayKey(): string {
  return toDateKey(new Date());
}

export function nowTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function formatDateKey(key: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "2-digit", month: "short" }): string {
  return fromDateKey(key).toLocaleDateString("pt-BR", opts);
}

/** Chaves dos últimos n dias terminando em `end` (inclusive), em ordem crescente. */
export function lastDays(n: number, end = todayKey()): string[] {
  return Array.from({ length: n }, (_, i) => addDays(end, i - (n - 1)));
}

/** Mês (YYYY-MM) deslocado em n meses. */
export function somarMeses(mes: string, n: number): string {
  const [y, m] = mes.split("-").map(Number);
  return toDateKey(new Date(y, m - 1 + n, 1)).slice(0, 7);
}

/** Todos os dias de um mês (YYYY-MM), em ordem. */
export function diasDoMes(mes: string): string[] {
  const [y, m] = mes.split("-").map(Number);
  return Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${mes}-${String(i + 1).padStart(2, "0")}`);
}

/** Dia vindo do endereço: só aceita uma data real no passado; qualquer outra coisa vira hoje. */
export function diaValido(d: string | null, hoje = todayKey()): string {
  return d && /^\d{4}-\d{2}-\d{2}$/.test(d) && toDateKey(fromDateKey(d)) === d && d < hoje ? d : hoje;
}
