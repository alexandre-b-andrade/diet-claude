import { db, getProfile, upsertProfile, type Bioimpedancia, type Measurement } from "./db";
import { todayKey } from "./dates";

const CAMPO = { peso: "pesoAtualKg", cintura: "cinturaCm" } as const;

async function porData(tipo: "peso" | "cintura"): Promise<Measurement[]> {
  return (await db.measurements.where("tipo").equals(tipo).toArray()).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
}

/**
 * Leva um peso ou cintura recém-gravado ao perfil só se ele for mesmo o valor atual.
 * Um laudo antigo não pode virar o "peso atual": as metas são calculadas a partir dele.
 */
export async function medidaNoPerfil(tipo: "peso" | "cintura", date: string, valor: number) {
  const serie = await porData(tipo);
  if (serie.some((m) => m.date > date)) return;
  // Primeira medida do histórico, com data passada, e o perfil já tem o valor informado na entrevista.
  const temAnterior = serie.length > 1;
  const atual = (await getProfile())?.[CAMPO[tipo]];
  if (date !== todayKey() && !temAnterior && atual !== undefined) return;
  await upsertProfile({ [CAMPO[tipo]]: valor });
}

/** Ao apagar uma medida que estava no perfil, volta para a mais recente que restou. */
export async function medidaRemovida(m: Measurement) {
  if (m.tipo !== "peso" && m.tipo !== "cintura") return;
  const p = await getProfile();
  if (!p || p[CAMPO[m.tipo]] !== m.valor) return;
  const ultima = (await porData(m.tipo)).at(-1);
  if (ultima) await upsertProfile({ [CAMPO[m.tipo]]: ultima.valor });
}

/** Bioimpedância no perfil: ignora medições mais antigas que a que já está lá. */
export async function bioNoPerfil(date: string, bio: Bioimpedancia) {
  const atual = (await getProfile())?.bioimpedancia?.data;
  if (atual && atual > date) return;
  await upsertProfile({ bioimpedancia: { ...bio, data: date } });
}
