import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Info } from "lucide-react";
import { Card } from "./ui";
import { db, getCombinadosAtivos, getProfile } from "../lib/db";
import { addDays, todayKey } from "../lib/dates";
import { gerarInsights } from "../lib/insights";
import { useSettings } from "../lib/settings";

const ICON = {
  positivo: <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-brand-700" />,
  atencao: <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />,
  info: <Info size={16} className="mt-0.5 shrink-0 text-sky-600" />,
};

export default function Insights() {
  const hoje = todayKey();
  const inicio = addDays(hoje, -6);
  const { settings } = useSettings();
  const [open, setOpen] = useState(false);
  const profile = useLiveQuery(getProfile, []);
  const combinados = useLiveQuery(getCombinadosAtivos, []);
  const meals7 = useLiveQuery(() => db.meals.where("date").between(inicio, hoje, true, true).toArray(), [hoje]);
  const water7 = useLiveQuery(() => db.water.where("date").between(inicio, hoje, true, true).toArray(), [hoje]);
  const activities7 = useLiveQuery(() => db.activities.where("date").between(inicio, hoje, true, true).toArray(), [hoje]);
  const pesos = useLiveQuery(() => db.measurements.where("tipo").equals("peso").toArray(), []);
  const cinturas = useLiveQuery(() => db.measurements.where("tipo").equals("cintura").toArray(), []);

  if (!meals7 || !water7 || !activities7 || !pesos || !cinturas) return null;
  const list = gerarInsights({ hoje, horaAgora: new Date().getHours(), profile, combinados, meals7, water7, activities7, pesos, cinturas, cafeMaxXicaras: settings.coffeeMaxCups });
  if (!list.length) return null;

  const atencao = list.filter((i) => i.nivel === "atencao").length;
  const resumo = `${list.length} ${list.length === 1 ? "insight" : "insights"}${atencao ? ` · ${atencao} de atenção` : ""}`;

  return (
    <Card>
      {/* Recolhido por padrão na tela Hoje; abre ao tocar no cabeçalho. */}
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-2 text-left">
        {open ? <ChevronDown size={16} className="shrink-0 text-stone-500" /> : <ChevronRight size={16} className="shrink-0 text-stone-500" />}
        <span className="shrink-0 whitespace-nowrap text-sm font-semibold text-stone-700">Insights</span>
        <span className="ml-auto truncate text-xs text-stone-500">{resumo}</span>
        {atencao > 0 && <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-label="atenção" />}
      </button>
      {open && (
        <ul className="mt-3 space-y-2 text-sm">
          {list.map((i, k) => (
            <li key={k} className="flex gap-2">
              {ICON[i.nivel]}
              <span>{i.texto}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
