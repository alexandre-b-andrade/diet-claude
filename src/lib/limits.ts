/** Faixas plausíveis para valores corporais; barram erros de digitação e de unidade (ex.: altura 1,75). */
export type Faixa = readonly [min: number, max: number];

export const LIMITES = {
  peso: [20, 400],
  medidaCm: [10, 300],
  alturaCm: [80, 250],
  pct: [1, 90],
  massaKg: [1, 300],
  gorduraVisceral: [0, 60],
  tmbKcal: [500, 5000],
  idadeMetabolica: [5, 120],
} as const satisfies Record<string, Faixa>;

export const dentroDe = (v: number, [min, max]: Faixa) => Number.isFinite(v) && v >= min && v <= max;

/** Meta calórica mínima que o app propõe. */
export const KCAL_MIN = 1200;
