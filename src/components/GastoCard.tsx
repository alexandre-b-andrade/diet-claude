import { useState, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Link, useNavigate } from "react-router-dom";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Button, Card } from "./ui";
import { todayKey } from "../lib/dates";
import { getCombinadosAtivos, getCombinadosPendentes } from "../lib/db";
import { analisarGasto, MIN_DIAS_PESO, MIN_PERIODO, MIN_PESAGENS, proporMetaSugerida, type Coleta } from "../lib/gasto";

const n = (v: number) => v.toLocaleString("pt-BR");
const sinal = (v: number) => `${v > 0 ? "+" : ""}${n(v)}`;
const CONFIANCA = { alta: "Confiança alta", media: "Confiança média", baixa: "Confiança baixa" };

/** Gasto calórico real, recolhido por padrão como os outros blocos da tela Hoje. */
export default function GastoCard() {
  const navigate = useNavigate();
  const hoje = todayKey();
  const [open, setOpen] = useState(false);
  const a = useLiveQuery(() => analisarGasto(hoje), [hoje]);
  const vigente = useLiveQuery(getCombinadosAtivos, []);
  const pendente = useLiveQuery(getCombinadosPendentes, []);
  if (!a) return null;
  const { gasto: g, sugestao: s } = a;
  const c = g.coleta;
  const resumo = g.status === "pronto" ? `${n(g.gastoKcal)} kcal/dia` : g.status === "inconsistente" ? "registros não fecham" : "reunindo dados";

  return (
    <Card>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-2 text-left">
        {open ? <ChevronDown size={16} className="shrink-0 text-stone-500" /> : <ChevronRight size={16} className="shrink-0 text-stone-500" />}
        <span className="shrink-0 whitespace-nowrap text-sm font-semibold text-stone-700">Gasto calórico real</span>
        <span className="ml-auto truncate text-xs text-stone-500">{resumo}</span>
        {(s || g.status === "inconsistente") && <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-label="atenção" />}
      </button>
      {open && (
        <div className="mt-3 space-y-3 text-sm">
          {g.status === "coletando" && (
            <>
              <p className="text-stone-600">O app compara o que você come com a variação do seu peso para descobrir quanto você gasta de verdade. Faltam dados:</p>
              <Barra nome="Dias com diário completo" v={c.diasCompletos} meta={c.diasNecessarios} />
              <Barra nome="Pesagens" v={c.pesagens} meta={MIN_PESAGENS} />
              <Barra nome="Dias entre a primeira e a última pesagem" v={c.diasPeso} meta={MIN_DIAS_PESO} />
              <Barra nome="Dias desde o começo" v={c.periodo} meta={MIN_PERIODO} />
              <p className="text-xs text-stone-500">Contam os últimos 28 dias. Pese-se cerca de 3 vezes por semana, em jejum, ao longo de todo o período.</p>
            </>
          )}

          {g.status === "inconsistente" && (
            <p className="rounded-xl bg-amber-50 p-3 text-stone-800">
              Pelo diário e pelo peso, seu gasto seria de {n(g.brutoKcal)} kcal por dia, o que não é plausível para o seu corpo. O motivo mais comum é comida não registrada ou porção maior que a anotada: óleo, molhos, bebidas e beliscos. Sua meta não foi alterada.
            </p>
          )}

          {g.status === "pronto" && (
            <>
              <div>
                <p className="text-2xl font-semibold">
                  {n(g.gastoKcal)} <span className="text-sm font-normal text-stone-500">kcal por dia</span>
                </p>
                <p className="text-xs text-stone-600">
                  Entre {n(g.gastoKcal - g.margemKcal)} e {n(g.gastoKcal + g.margemKcal)} · {CONFIANCA[g.confianca]}
                </p>
              </div>
              <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
                <Linha k="Você comeu, em média" v={`${n(g.mediaKcal)} kcal`} />
                <Linha k="Seu peso variou" v={`${String(g.pesoPorSemanaKg).replace(".", ",")} kg/semana`} />
                <Linha k={g.mediaKcal <= g.gastoKcal ? "Déficit real" : "Superávit real"} v={`${n(Math.abs(g.gastoKcal - g.mediaKcal))} kcal/dia`} />
                {a.formulaKcal && <Linha k="A fórmula estimava" v={`${n(a.formulaKcal)} kcal`} />}
              </dl>
              {g.confianca === "baixa" && <p className="text-xs text-stone-600">Margem ainda grande: por enquanto, as metas continuam pela fórmula. Mais pesagens reduzem a margem.</p>}
              {pendente && pendente.id !== vigente?.id ? (
                <Link to="/combinados" className="inline-block font-medium text-brand-700 underline">
                  Há uma proposta de Combinados para revisar
                </Link>
              ) : (
                s &&
                vigente && (
                  <div className="rounded-xl bg-brand-50 p-3">
                    <p>
                      Para manter o ritmo combinado, a meta passaria de {n(vigente.metaKcal)} para <strong>{n(s.metaKcal)} kcal</strong> ({sinal(s.deltaKcal)}).
                    </p>
                    <Button
                      className="mt-2"
                      onClick={async () => {
                        await proporMetaSugerida();
                        navigate("/combinados");
                      }}
                    >
                      Revisar nova meta
                    </Button>
                  </div>
                )
              )}
            </>
          )}

          <Periodo c={c} />
        </div>
      )}
    </Card>
  );
}

function Periodo({ c }: { c: Coleta }) {
  if (!c.diasIgnorados) return null;
  return (
    <p className="text-xs text-stone-500">
      {c.diasIgnorados === 1 ? "1 dia ficou de fora" : `${c.diasIgnorados} dias ficaram de fora`} por ter diário incompleto.
    </p>
  );
}

const Linha = ({ k, v }: { k: string; v: ReactNode }) => (
  <>
    <dt className="text-stone-600">{k}</dt>
    <dd className="text-right font-medium">{v}</dd>
  </>
);

function Barra({ nome, v, meta }: { nome: string; v: number; meta: number }) {
  return (
    <div>
      <p className="flex justify-between text-xs text-stone-600">
        <span>{nome}</span>
        <span>
          {Math.min(v, meta)} de {meta}
        </span>
      </p>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-stone-100">
        <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, (v / meta) * 100)}%` }} />
      </div>
    </div>
  );
}
