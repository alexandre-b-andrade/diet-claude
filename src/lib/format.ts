const FORMATOS = new Map<string, Intl.NumberFormat>();

/** Número para a tela, com vírgula decimal e ponto de milhar: 1766.5 → "1.766,5". */
export function num(v: number, casas = 3, lang = "pt-BR"): string {
  const k = `${lang}${casas}`;
  let f = FORMATOS.get(k);
  if (!f) FORMATOS.set(k, (f = new Intl.NumberFormat(lang, { maximumFractionDigits: casas })));
  return f.format(v);
}

/** Igual a `num`, com "+" nos valores positivos. */
export const comSinal = (v: number): string => `${v > 0 ? "+" : ""}${num(v)}`;
