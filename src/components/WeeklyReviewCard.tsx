import { Suspense, lazy, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useNavigate } from "react-router-dom";
import { CalendarCheck, ChevronDown, ChevronRight } from "lucide-react";
import { Button, Card } from "./ui";
import { db, getCombinadosAtivos } from "../lib/db";
import { formatDateKey, todayKey } from "../lib/dates";
import { queueSend } from "../lib/pendingSend";
import { metricasEmTexto, metricasSemana, semanaAnterior } from "../lib/weekly";

const Md = lazy(() => import("./Md"));

export default function WeeklyReviewCard() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const hoje = todayKey();
  const { inicio, fim } = semanaAnterior(hoje);
  const review = useLiveQuery(() => db.reviews.where("semanaInicio").equals(inicio).first(), [inicio]);
  const ultimo = useLiveQuery(async () => (await db.reviews.toArray()).sort((a, b) => b.semanaInicio.localeCompare(a.semanaInicio))[0], []);
  const temDados = useLiveQuery(() => db.meals.where("date").between(inicio, fim, true, true).count(), [inicio, fim]);

  async function fechar() {
    const [meals, water, acts, pesos, combinados] = await Promise.all([
      db.meals.where("date").between(inicio, fim, true, true).toArray(),
      db.water.where("date").between(inicio, fim, true, true).toArray(),
      db.activities.where("date").between(inicio, fim, true, true).toArray(),
      db.measurements.where("tipo").equals("peso").toArray(),
      getCombinadosAtivos(),
    ]);
    const m = metricasSemana(inicio, fim, meals, water, acts, pesos, combinados);
    queueSend({
      text: `Faça o fechamento da semana de ${inicio} a ${fim}. Métricas calculadas pelo app:\n\n${metricasEmTexto(m)}\n\nUse consultar_diario e consultar_historico se precisar de detalhes. Analise aderência, proteína, peso e treinos, destaque o que funcionou e o que ajustar na próxima semana, e salve com salvar_fechamento (inclua as métricas). Se as metas precisarem mudar, proponha com propor_combinados.`,
      attachments: [],
    });
    navigate("/chat");
  }

  const pendente = review === null || review === undefined ? (temDados ?? 0) > 0 && review === undefined : false;
  const mostrar = ultimo ?? review;

  const fmt = (d: string) => formatDateKey(d, { day: "2-digit", month: "short" });
  // Intervalo curto para caber numa linha: "07–13 dez." ou "30 nov.–06 dez."
  const curto = (a: string, b: string) => {
    const [da, db] = [formatDateKey(a, { day: "2-digit" }), formatDateKey(b, { day: "2-digit" })];
    const [ma, mb] = [formatDateKey(a, { month: "short" }), formatDateKey(b, { month: "short" })];
    return ma === mb ? `${da}–${db} ${mb}` : `${da} ${ma}–${db} ${mb}`;
  };
  const resumoLinha = pendente ? `${curto(inicio, fim)} pendente` : mostrar ? curto(mostrar.semanaInicio, mostrar.semanaFim) : "nenhum ainda";

  return (
    <Card>
      {/* Recolhido por padrão na tela Hoje; o conteúdo abre ao tocar no cabeçalho. */}
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-2 text-left">
        {open ? <ChevronDown size={16} className="shrink-0 text-stone-500" /> : <ChevronRight size={16} className="shrink-0 text-stone-500" />}
        <span className="shrink-0 whitespace-nowrap text-sm font-semibold text-stone-700">Fechamento semanal</span>
        <span className="ml-auto truncate text-xs text-stone-500">{resumoLinha}</span>
        {pendente && <span className="h-2 w-2 shrink-0 rounded-full bg-brand-600" aria-label="pendente" />}
      </button>
      {open && (
        <div className="mt-3">
          {pendente && !review && (
            <div className="mb-3 flex items-start gap-3 rounded-xl bg-brand-50 p-3">
              <CalendarCheck className="mt-0.5 shrink-0 text-brand-700" size={18} />
              <div className="flex-1 text-sm">
                <p className="font-medium text-stone-800">
                  Semana de {fmt(inicio)} a {fmt(fim)} ainda sem fechamento.
                </p>
                <Button className="mt-2" onClick={fechar}>
                  Fazer fechamento com o coach
                </Button>
              </div>
            </div>
          )}
          {mostrar ? (
            <Suspense fallback={null}>
            <div className="md text-sm">
              {pendente && <p className="font-medium">Último fechamento: semana de {fmt(mostrar.semanaInicio)} a {fmt(mostrar.semanaFim)}</p>}
              <Md>{mostrar.resumo}</Md>
              {mostrar.ajustes && (
                <>
                  <h3>Ajustes para a próxima semana</h3>
                  <Md>{mostrar.ajustes}</Md>
                </>
              )}
            </div>
            </Suspense>
          ) : (
            !pendente && <p className="text-sm text-stone-500">O primeiro fechamento aparece na segunda-feira seguinte à primeira semana com registros.</p>
          )}
        </div>
      )}
    </Card>
  );
}
