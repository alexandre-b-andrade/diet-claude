import { num } from "../../lib/format";
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, MessageCircle, Repeat, Star, Trash2, Zap } from "lucide-react";
import { Card } from "../../components/ui";
import { db, getCombinadosDoDia, isAgua, isCafe, type Meal } from "../../lib/db";
import { addDays, formatDateKey, todayKey } from "../../lib/dates";
import { conversasDasRefeicoes } from "../../lib/mealChat";
import { favoritar } from "../../lib/quick";
import { CLASSIFICACAO_LABEL, calcularSaldo, somarRefeicoes } from "../../lib/diary";

const CLASS_STYLE = {
  dentro: "bg-brand-100 text-brand-800",
  atencao: "bg-amber-100 text-amber-800",
  fora: "bg-red-100 text-red-700",
};

export default function Refeicoes() {
  const [params] = useSearchParams();
  const [date, setDate] = useState(() => {
    const d = params.get("date");
    return d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= todayKey() ? d : todayKey();
  });
  const [favMsg, setFavMsg] = useState<{ id: number; texto: string } | null>(null);
  const meals = useLiveQuery(() => db.meals.where("date").equals(date).sortBy("hora"), [date]);
  const conversas = useLiveQuery(async () => conversasDasRefeicoes(await db.meals.where("date").equals(date).toArray()), [date]);
  const water = useLiveQuery(() => db.water.where("date").equals(date).toArray(), [date]);
  const combinados = useLiveQuery(() => getCombinadosDoDia(date), [date]);
  const treinos = useLiveQuery(() => db.activities.where("date").equals(date).count(), [date]);
  const daily = useLiveQuery(() => db.daily.get(date), [date]);
  const [open, setOpen] = useState<number | null>(null);

  const totais = somarRefeicoes(meals ?? []);
  const saldo = combinados ? calcularSaldo(totais, combinados, (treinos ?? 0) > 0) : undefined;
  const aguaMl = (water ?? []).filter(isAgua).reduce((s, w) => s + w.ml, 0);
  const cafes = (water ?? []).filter(isCafe).length;

  async function remove(m: Meal) {
    if (confirm(`Remover "${m.refeicao}: ${m.descricao}"?`)) await db.meals.delete(m.id!);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <button onClick={() => setDate(addDays(date, -1))} className="rounded-full p-2 hover:bg-stone-100" aria-label="Dia anterior">
          <ChevronLeft size={20} />
        </button>
        <button onClick={() => setDate(todayKey())} className="text-sm font-medium capitalize">
          {date === todayKey() ? "Hoje" : formatDateKey(date, { weekday: "long", day: "2-digit", month: "long" })}
        </button>
        <button
          onClick={() => setDate(addDays(date, 1))}
          disabled={date >= todayKey()}
          className="rounded-full p-2 hover:bg-stone-100 disabled:opacity-30"
          aria-label="Próximo dia"
        >
          <ChevronRight size={20} />
        </button>
      </div>

      <Card>
        <div className="grid grid-cols-4 gap-2 text-center text-xs">
          <Tot label="kcal" v={totais.kcal} meta={saldo?.metaKcal} />
          <Tot label="Proteína" v={totais.proteinaG} meta={saldo?.metaProteinaG} unit="g" />
          <Tot label="Carbo" v={totais.carboG} unit="g" />
          <Tot label="Gordura" v={totais.gorduraG} unit="g" />
        </div>
        <p className="mt-2 text-center text-xs text-stone-500">
          Fibras {num(totais.fibraG)} g · Água {num(aguaMl)} ml · Café {cafes} {cafes === 1 ? "xícara" : "xícaras"}
        </p>
      </Card>

      {!!meals?.length && date < todayKey() && (
        <label className="flex items-start gap-2 px-1 text-sm text-stone-700">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-brand-700"
            checked={Boolean(daily?.diarioIncompleto)}
            onChange={async (e) => {
              const marcado = e.target.checked;
              await db.daily.put({ ...(await db.daily.get(date)), date, diarioIncompleto: marcado, updatedAt: Date.now() });
            }}
          />
          <span>
            Faltam refeições neste dia
            <span className="block text-xs text-stone-500">O dia fica fora do cálculo do seu gasto real.</span>
          </span>
        </label>
      )}

      <Link to={`/rapido?date=${date}`} className="flex items-center justify-center gap-2 rounded-xl bg-brand-50 px-4 py-3 text-sm font-medium text-brand-800">
        <Zap size={16} /> Registro rápido
      </Link>

      {!meals?.length ? (
        <Card>
          <p className="text-sm text-stone-500">Nenhuma refeição neste dia.</p>
          {date === todayKey() && (
            <Link to="/chat" className="mt-2 inline-block text-sm font-medium text-brand-700 underline">
              Registrar com o coach
            </Link>
          )}
        </Card>
      ) : (
        <ul className="space-y-2">
          {meals.map((m) => (
            <li key={m.id} className="rounded-2xl border border-stone-200 bg-white p-3 text-sm shadow-sm">
              <button className="flex w-full items-start justify-between gap-3 text-left" onClick={() => setOpen(open === m.id ? null : m.id!)}>
                <div className="min-w-0">
                  <p className="font-medium">
                    <span className="text-stone-500">{m.hora}</span> {m.refeicao}
                  </p>
                  <p className="text-stone-600">{m.descricao}</p>
                  <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs ${CLASS_STYLE[m.classificacao]}`}>
                    {CLASSIFICACAO_LABEL[m.classificacao]}
                  </span>
                  {m.motivo && <p className="mt-1 text-xs text-stone-500">{m.motivo}</p>}
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-medium">{num(m.kcal)} kcal</p>
                  <p className="text-xs text-stone-500">
                    P {num(m.proteinaG)} · C {num(m.carboG)} · G {num(m.gorduraG)}
                  </p>
                </div>
              </button>
              {open === m.id && (
                <div className="mt-3 border-t border-stone-100 pt-2">
                  <table className="w-full text-xs">
                    <thead className="text-stone-500">
                      <tr>
                        <th className="text-left font-normal">Item</th>
                        <th className="pl-2 text-right font-normal">Qtd</th>
                        <th className="pl-2 text-right font-normal">kcal</th>
                        <th className="pl-2 text-right font-normal">P</th>
                        <th className="pl-2 text-right font-normal">C</th>
                        <th className="pl-2 text-right font-normal">G</th>
                      </tr>
                    </thead>
                    <tbody>
                      {m.itens.map((i, k) => (
                        <tr key={k}>
                          <td className="py-0.5">
                            {i.nome}
                            {i.fonte && <span className="ml-1 text-stone-500">({i.fonte})</span>}
                          </td>
                          <td className="pl-2 text-right">
                            {num(i.quantidade)} {i.unidade}
                            {i.gramas ? ` (${num(i.gramas)} g)` : ""}
                          </td>
                          <td className="pl-2 text-right">{num(i.kcal)}</td>
                          <td className="pl-2 text-right">{num(i.proteinaG)}</td>
                          <td className="pl-2 text-right">{num(i.carboG)}</td>
                          <td className="pl-2 text-right">{num(i.gorduraG)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {conversas?.get(m.id!) && (
                    <Link to={conversas.get(m.id!)!} className="mt-3 flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-50 text-xs font-medium text-brand-800">
                      <MessageCircle size={14} /> Ver a resposta do coach
                    </Link>
                  )}
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Link to={`/rapido?repetir=${m.id}`} className="flex items-center justify-center gap-1.5 min-h-11 rounded-xl bg-stone-100 text-xs font-medium">
                      <Repeat size={14} /> Repetir hoje
                    </Link>
                    <button
                      onClick={async () => setFavMsg({ id: m.id!, texto: (await favoritar(m.descricao, m.refeicao, m.itens)) ? "Salva nas favoritas." : "Já está nas favoritas." })}
                      disabled={!m.itens.length}
                      className="flex items-center justify-center gap-1.5 min-h-11 rounded-xl bg-stone-100 text-xs font-medium disabled:opacity-50"
                    >
                      <Star size={14} /> Favoritar
                    </button>
                  </div>
                  {favMsg?.id === m.id && (
                    <p role="status" className="mt-2 text-xs text-brand-700">
                      {favMsg?.texto}
                    </p>
                  )}
                  <div className="mt-1 flex justify-between text-xs">
                    <Link to="/chat" className="flex min-h-11 items-center text-brand-700 underline">
                      Corrigir com o coach
                    </Link>
                    <button onClick={() => remove(m)} className="flex min-h-11 items-center gap-1 text-red-600">
                      <Trash2 size={12} /> Remover
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Tot({ label, v, meta, unit = "" }: { label: string; v: number; meta?: number; unit?: string }) {
  return (
    <div>
      <p className="text-stone-500">{label}</p>
      <p className="text-sm font-semibold">
        {num(Math.round(v))}
        {unit}
      </p>
      {meta !== undefined && (
        <p className="text-xs text-stone-500">
          de {num(Math.round(meta))}
          {unit}
        </p>
      )}
    </div>
  );
}
