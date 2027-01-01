import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useT } from "../i18n";
import { db } from "../lib/db";
import { diasDoMes, fromDateKey, somarMeses, todayKey } from "../lib/dates";

interface Props {
  value: string;
  onPick: (date: string) => void;
  onClose: () => void;
}

/** Calendário do mês que abre sob o título de Hoje; o ponto marca os dias com refeições. */
export default function DayPicker({ value, onPick, onClose }: Props) {
  const { t, lang } = useT();
  const hoje = todayKey();
  const [mes, setMes] = useState(value.slice(0, 7));
  const dias = diasDoMes(mes);
  const comRegistro = useLiveQuery(async () => new Set((await db.meals.where("date").startsWith(mes).uniqueKeys()) as string[]), [mes]);
  const locale = lang === "en" ? "en-US" : "pt-BR";

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", tecla);
    return () => removeEventListener("keydown", tecla);
  }, [onClose]);

  return (
    <>
      <div className="fixed inset-0 z-20 bg-black/20" onClick={onClose} aria-hidden="true" />
      <div role="dialog" aria-label={t("today.pickDay")} className="absolute top-full left-2 z-30 mt-1 w-[min(21rem,calc(100vw-1rem))] rounded-2xl border border-stone-200 bg-white p-2 shadow-lg">
        <div className="flex items-center justify-between">
          <button type="button" onClick={() => setMes(somarMeses(mes, -1))} className="btn-icone rounded-full" aria-label={t("today.prevMonth")}>
            <ChevronLeft size={20} />
          </button>
          <p className="text-sm font-medium first-letter:uppercase" aria-live="polite">
            {fromDateKey(`${mes}-01`).toLocaleDateString(locale, { month: "long", year: "numeric" })}
          </p>
          <button type="button" onClick={() => setMes(somarMeses(mes, 1))} disabled={mes >= hoje.slice(0, 7)} className="btn-icone rounded-full disabled:opacity-30" aria-label={t("today.nextMonth")}>
            <ChevronRight size={20} />
          </button>
        </div>
        <div className="grid grid-cols-7 text-center">
          {/* 2023-01-01 foi um domingo. */}
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i} className="py-1 text-xs text-stone-500" aria-hidden="true">
              {new Date(2023, 0, 1 + i).toLocaleDateString(locale, { weekday: "narrow" })}
            </span>
          ))}
          {dias.map((d, i) => {
            const marcado = d === value;
            const registro = comRegistro?.has(d);
            return (
              <button
                key={d}
                type="button"
                style={i === 0 ? { gridColumnStart: fromDateKey(d).getDay() + 1 } : undefined}
                disabled={d > hoje}
                onClick={() => onPick(d)}
                aria-pressed={marcado}
                aria-current={d === hoje ? "date" : undefined}
                aria-label={`${fromDateKey(d).toLocaleDateString(locale, { day: "numeric", month: "long" })}${registro ? `, ${t("today.hasMeals")}` : ""}`}
                className={`flex h-11 flex-col items-center justify-center rounded-xl text-sm disabled:opacity-30 ${marcado ? "bg-brand-700 font-semibold text-white" : d === hoje ? "font-semibold text-brand-700" : "text-stone-800"}`}
              >
                {Number(d.slice(8))}
                <span className={`h-1 w-1 rounded-full ${registro ? (marcado ? "bg-white" : "bg-brand-600") : ""}`} />
              </button>
            );
          })}
        </div>
        {value !== hoje && (
          <button type="button" onClick={() => onPick(hoje)} className="mt-1 min-h-11 w-full rounded-xl bg-brand-50 text-sm font-medium text-brand-800">
            {t("today.backToToday")}
          </button>
        )}
      </div>
    </>
  );
}
