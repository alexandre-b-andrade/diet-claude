import { ALL_TABLES, db, type Combinados, type TableName } from "./db";
import { todayKey } from "./dates";

export interface Backup {
  app: "diet-coach";
  version: number;
  exportedAt: string;
  tables: Partial<Record<TableName, unknown[]>>;
}

export const BACKUP_VERSION = 1;

export async function exportBackup(): Promise<Backup> {
  const tables: Backup["tables"] = {};
  await db.transaction("r", ALL_TABLES.map((n) => db.table(n)), async () => {
    for (const name of ALL_TABLES) tables[name] = await db.table(name).toArray();
  });
  return { app: "diet-coach", version: BACKUP_VERSION, exportedAt: new Date().toISOString(), tables };
}

export function validateBackup(x: unknown): x is Backup {
  if (!x || typeof x !== "object") return false;
  const b = x as Partial<Backup>;
  if (b.app !== "diet-coach" || typeof b.version !== "number" || !b.tables || typeof b.tables !== "object") return false;
  return Object.entries(b.tables).every(([k, v]) => (ALL_TABLES as readonly string[]).includes(k) && Array.isArray(v));
}

type Row = Record<string, unknown> & { id?: number; createdAt?: number; updatedAt?: number };

/** Conteúdo de um registro sem o id, para reconhecer o mesmo registro com outra numeração. */
function conteudo(r: Row): string {
  return JSON.stringify(
    Object.entries(r)
      .filter(([k, v]) => k !== "id" && v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}

/**
 * Mescla uma tabela com id automático. Os ids são sequenciais em cada aparelho, então o mesmo id
 * em dois aparelhos costuma ser outro registro: só sobrescreve quando a criação também coincide.
 * Devolve o mapa id no arquivo → id neste aparelho.
 */
async function mesclarTabela(name: TableName, rows: Row[]): Promise<Map<number, number>> {
  const t = db.table<Row, number>(name);
  const locais = await t.toArray();
  const porId = new Map(locais.map((r) => [r.id!, r]));
  const porConteudo = new Map(locais.map((r) => [conteudo(r), r.id!]));
  const ids = new Map<number, number>();
  for (const row of rows) {
    const { id: antigo, ...resto } = row;
    const igual = porConteudo.get(conteudo(row));
    const local = antigo !== undefined ? porId.get(antigo) : undefined;
    let id: number;
    if (igual !== undefined) id = igual;
    else if (local && local.createdAt === row.createdAt) {
      id = antigo!;
      if ((row.updatedAt ?? 0) >= (local.updatedAt ?? 0)) await t.put(row);
    } else {
      id = (await t.add(antigo !== undefined && !local ? row : resto)) as number;
      porId.set(id, { ...row, id });
      porConteudo.set(conteudo(row), id);
    }
    if (antigo !== undefined) ids.set(antigo, id);
  }
  return ids;
}

/** Conversas são reconhecidas pela criação; as mensagens seguem a conversa para o novo id. */
async function mesclarConversas(convs: Row[], msgs: Row[]) {
  const locais = await db.conversations.toArray();
  const mapa = new Map<number, number>();
  const comResumo: { id: number; ate: number }[] = [];
  for (const c of convs) {
    const { id: antigo, summarizedUntilId, summary, ...resto } = c;
    const local = locais.find((l) => l.createdAt === c.createdAt && l.kind === c.kind);
    let id: number;
    if (local) {
      id = local.id!;
      if ((c.updatedAt ?? 0) > local.updatedAt) await db.conversations.update(id, { title: String(c.title), updatedAt: c.updatedAt });
    } else {
      const livre = antigo !== undefined && !(await db.conversations.get(antigo));
      id = (await db.conversations.add({ ...resto, summary, ...(livre ? { id: antigo } : {}) } as never)) as number;
      if (typeof summarizedUntilId === "number") comResumo.push({ id, ate: summarizedUntilId });
    }
    if (antigo !== undefined) mapa.set(antigo, id);
  }
  const ids = await mesclarTabela(
    "messages",
    msgs.filter((m) => mapa.has(m.conversationId as number)).map((m) => ({ ...m, conversationId: mapa.get(m.conversationId as number)! })),
  );
  for (const { id, ate } of comResumo) await db.conversations.update(id, { summarizedUntilId: ids.get(ate) });
}

/** Depois de mesclar, vale um único combinado aprovado e uma única proposta (os mais recentes). */
async function unificarCombinados() {
  const todos = await db.combinados.toArray();
  const recente = (l: Combinados[], f: (c: Combinados) => number) => l.sort((a, b) => f(b) - f(a));
  const aprovados = recente(todos.filter((c) => c.status === "aprovado"), (c) => c.aprovadoEm ?? c.createdAt);
  const propostos = recente(todos.filter((c) => c.status === "proposto"), (c) => c.createdAt);
  for (const c of [...aprovados.slice(1), ...propostos.slice(1)]) await db.combinados.update(c.id!, { status: "substituido" });
}

/**
 * Importa um backup. "substituir" apaga tudo antes; "mesclar" acrescenta o que falta sem apagar
 * registros deste aparelho (perfil, registro diário e porções: fica o mais recente).
 */
export async function importBackup(b: Backup, modo: "substituir" | "mesclar"): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const linhas = (n: TableName) => (b.tables[n] ?? []) as Row[];
  await db.transaction("rw", ALL_TABLES.map((n) => db.table(n)), async () => {
    for (const name of ALL_TABLES) {
      const rows = linhas(name);
      if (rows.length) counts[name] = rows.length;
      if (modo === "substituir") {
        await db.table(name).clear();
        if (rows.length) await db.table(name).bulkPut(rows);
      } else if (name === "profile" || name === "daily" || name === "portions") {
        for (const r of rows) {
          const local = (await db.table(name).get((name === "daily" ? r.date : name === "portions" ? r.chave : r.id) as never)) as Row | undefined;
          if (!local || (r.updatedAt ?? 0) >= (local.updatedAt ?? 0)) await db.table(name).put(r);
        }
      } else if (name !== "conversations" && name !== "messages") {
        await mesclarTabela(name, rows);
      }
    }
    if (modo === "mesclar") {
      await mesclarConversas(linhas("conversations"), linhas("messages"));
      await unificarCombinados();
    }
  });
  return counts;
}

export function backupFileName(): string {
  return `diet-coach-backup-${todayKey()}.json`;
}
