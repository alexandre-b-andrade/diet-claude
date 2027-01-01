import { num } from "../lib/format";
import { Suspense, lazy, useCallback, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronDown, Coffee, Droplets, MessageCircle, Zap } from "lucide-react";
import DayPicker from "../components/DayPicker";
import GastoCard from "../components/GastoCard";
import IntakeCard from "../components/IntakeCard";
import InstallCard from "../components/InstallCard";
import Insights from "../components/Insights";
import RemindersCard from "../components/RemindersCard";
import Ring from "../components/Ring";
import SwipeDays from "../components/SwipeDays";
import WeeklyReviewCard from "../components/WeeklyReviewCard";
import { useReminders } from "../hooks/useReminders";
import { useSettings } from "../lib/settings";
import { formatUsd } from "../lib/pricing";
import { useT } from "../i18n";
import { isDemoActive } from "../lib/snapshot";
const Trends = lazy(() => import("../components/Trends"));
import { Card, PageHeader } from "../components/ui";
import { db, getCombinadosDoDia, getCombinadosPendentes, getProfile, isAgua, isCafe } from "../lib/db";
import { addDays, diaValido, fromDateKey, nowTime, todayKey } from "../lib/dates";
import { conversasDasRefeicoes } from "../lib/mealChat";
import { proximaRefeicao } from "../lib/nextMeal";
import { queueSend } from "../lib/pendingSend";
import { CLASSIFICACAO_LABEL, calcularSaldo, somarRefeicoes } from "../lib/diary";
import { idadeAnos } from "../lib/metas";

const OBJETIVO_LABEL: Record<string, string> = {
  emagrecer: "Emagrecer",
  manter: "Manter o peso",
  ganhar_massa: "Ganhar massa",
  saude: "Saúde",
};

const CLASS_STYLE = {
  dentro: "bg-brand-100 text-brand-800",
  atencao: "bg-amber-100 text-amber-800",
  fora: "bg-red-100 text-red-700",
};

function startOfMonth() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

export default function DashboardPage() {
  const hoje = todayKey();
  // O dia fica no endereço: voltar de uma conversa cai no mesmo dia, e a aba Hoje volta para hoje.
  const [params, setParams] = useSearchParams();
  const dia = diaValido(params.get("d"), hoje);
  const ehHoje = dia === hoje;
  const [calendario, setCalendario] = useState(false);
  const fecharCalendario = useCallback(() => setCalendario(false), []);
  const irPara = (d: string) => {
    setCalendario(false);
    setParams(d >= hoje ? {} : { d }, { replace: true });
  };
  const { settings } = useSettings();
  const { t, lang } = useT();
  const navigate = useNavigate();
  const { due, done, snooze } = useReminders();
  const monthUsage = useLiveQuery(() => db.usage.where("createdAt").aboveOrEqual(startOfMonth()).toArray(), []);
  const gastoMes = (monthUsage ?? []).reduce((s, u) => s + u.costUsd, 0);
  const budget = settings.monthlyBudgetUsd;
  const profile = useLiveQuery(getProfile, []);
  const combinados = useLiveQuery(() => getCombinadosDoDia(dia), [dia]);
  const pendente = useLiveQuery(getCombinadosPendentes, []);
  const meals = useLiveQuery(() => db.meals.where("date").equals(dia).sortBy("hora"), [dia]);
  const conversas = useLiveQuery(async () => conversasDasRefeicoes(await db.meals.where("date").equals(dia).toArray()), [dia]);
  const water = useLiveQuery(() => db.water.where("date").equals(dia).toArray(), [dia]);
  const treinos = useLiveQuery(() => db.activities.where("date").equals(dia).toArray(), [dia]);

  const totais = somarRefeicoes(meals ?? []);
  const saldo = combinados ? calcularSaldo(totais, combinados, (treinos?.length ?? 0) > 0) : undefined;
  const proxima = ehHoje && combinados && saldo && meals ? proximaRefeicao(combinados.refeicoes, meals, nowTime(), { kcal: saldo.restanteKcal, proteinaG: saldo.restanteProteinaG }) : undefined;
  const aguaEntries = (water ?? []).filter(isAgua);
  const cafeEntries = (water ?? []).filter(isCafe);
  const aguaMl = aguaEntries.reduce((s, w) => s + w.ml, 0);
  const aguaMeta = combinados?.aguaMl ?? 2500;
  const onboardingPending = !profile || profile.status !== "active";


  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={
            <button type="button" onClick={() => setCalendario((v) => !v)} aria-expanded={calendario} aria-haspopup="dialog" title={t("today.pickDay")} className="flex items-center gap-1">
              <span className="inline-block first-letter:uppercase">{ehHoje ? t("today.title") : fromDateKey(dia).toLocaleDateString(lang === "en" ? "en-US" : "pt-BR", { weekday: "short", day: "numeric", month: "short" })}</span>
              <ChevronDown size={18} className={`text-stone-500 transition-transform ${calendario ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>
        }
        action={!ehHoje ? (
          <button type="button" onClick={() => irPara(hoje)} className="rounded-full bg-brand-700 px-3 py-2 text-xs font-medium text-white">
            {t("today.backToToday")}
          </button>
        ) : (
          <div className="flex gap-2">
            <Link to="/rapido" className="flex items-center gap-1 rounded-full bg-brand-50 px-3 py-2 text-xs font-medium text-brand-800">
              <Zap size={14} /> {t("today.quick")}
            </Link>
            <Link to="/chat" className="flex items-center gap-1 rounded-full bg-brand-700 px-3 py-2 text-xs font-medium text-white">
              <MessageCircle size={14} /> {t("today.log")}
            </Link>
          </div>
        )}
      />
      {calendario && (
        <div className="relative">
          <DayPicker value={dia} onPick={irPara} onClose={fecharCalendario} />
        </div>
      )}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto max-w-2xl space-y-4">
          {isDemoActive() && (
            <Card className="border-amber-200 bg-amber-50">
              <p className="text-sm">
                <strong>Modo demonstração.</strong> Dados fictícios da Marina. Seus dados reais estão salvos.{" "}
                <Link to="/config" className="underline">
                  Restaurar meus dados
                </Link>
              </p>
            </Card>
          )}
          {ehHoje && <InstallCard dismissible />}
          {ehHoje && <RemindersCard due={due} onDone={done} onSnooze={snooze} />}
          {ehHoje && budget > 0 && gastoMes >= budget * 0.8 && (
            <Card className={gastoMes >= budget ? "border-red-200 bg-red-50" : "border-amber-200 bg-amber-50"}>
              <p className="text-sm">
                {t("today.budget", { spent: formatUsd(gastoMes), budget: formatUsd(budget) })}
                {gastoMes >= budget ? t("today.budgetReached") : "."}{" "}
                <Link to="/config" className="underline">
                  {t("today.adjust")}
                </Link>
              </p>
            </Card>
          )}
          {ehHoje && onboardingPending && (
            <Card className="border-brand-200 bg-brand-50">
              <p className="text-sm font-medium text-stone-800">
                {combinados ? t("today.agreementsReady") : t("today.startInterview")}
              </p>
              <p className="mt-1 text-sm text-stone-600">
                {combinados ? t("today.agreementsReadyHint") : t("today.startInterviewHint")}
              </p>
              <Link
                to={combinados ? "/combinados" : "/onboarding"}
                className="mt-3 inline-block rounded-xl bg-brand-700 px-4 py-2 text-sm font-medium text-white"
              >
                {combinados ? t("today.reviewAgreements") : profile?.status === "skipped" ? t("today.resumeInterview") : t("today.beginInterview")}
              </Link>
            </Card>
          )}

          {ehHoje && !onboardingPending && pendente && pendente.id !== combinados?.id && (
            <Card className="border-amber-200 bg-amber-50">
              <p className="text-sm font-medium text-stone-800">{t("today.pendingProposal", { v: pendente.versao })}</p>
              <p className="mt-1 text-sm text-stone-600">{t("today.pendingProposalHint", { kcal: pendente.metaKcal, prot: pendente.metaProteinaG, cur: combinados?.versao ?? "" })}</p>
              <Link to="/combinados" className="mt-3 inline-block rounded-xl bg-amber-700 px-4 py-2.5 text-sm font-medium text-white">
                {t("today.reviewProposal")}
              </Link>
            </Card>
          )}

          {combinados && saldo && (
            <SwipeDays onPrev={() => irPara(addDays(dia, -1))} onNext={ehHoje ? undefined : () => irPara(addDays(dia, 1))}>
            <Card title={`${t("today.balance")} · Combinados v${combinados.versao}${saldo.diaDeTreino ? ` · ${t("today.trainingDay")}` : ""}`}>
              <div className="flex justify-around">
                <Ring value={saldo.consumidoKcal} max={saldo.metaKcal} label={t("today.calories")} unit="kcal" ofLabel={t("today.of")} />
                <Ring value={saldo.consumidoProteinaG} max={saldo.metaProteinaG} label={t("today.protein")} unit="g" color="var(--color-sky-600)" ofLabel={t("today.of")} />
              </div>
              <p className="mt-3 text-center text-sm text-stone-700">
                {!ehHoje && !meals?.length ? (
                  t("today.noMealsDay")
                ) : !ehHoje && saldo.restanteKcal >= 0 ? (
                  <>
                    <strong>{t("today.closedUnder", { kcal: saldo.restanteKcal })}</strong>
                    {saldo.restanteProteinaG > 0 ? t("today.closedProtein", { prot: saldo.restanteProteinaG }) : t("today.closedProteinOk")}
                  </>
                ) : saldo.restanteKcal >= 0 ? (
                  <strong className="font-medium">{t("today.remaining", { kcal: saldo.restanteKcal, prot: saldo.restanteProteinaG })}</strong>
                ) : (
                  <>
                    <strong>{t("today.over", { kcal: -saldo.restanteKcal })}</strong>
                    {saldo.restanteProteinaG > 0 ? t(ehHoje ? "today.overProtein" : "today.closedProtein", { prot: saldo.restanteProteinaG }) : "."}
                  </>
                )}
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                <Macro label={t("today.carbs")} value={totais.carboG} min={combinados.carboMinG + (saldo.diaDeTreino ? combinados.treinoAjusteCarboG : 0)} max={combinados.carboMaxG + (saldo.diaDeTreino ? combinados.treinoAjusteCarboG : 0)} />
                <Macro label={t("today.fat")} value={totais.gorduraG} min={combinados.gorduraMinG} max={combinados.gorduraMaxG} />
                <Macro label={t("today.fiber")} value={totais.fibraG} min={combinados.fibraG ?? 25} />
              </div>
              {proxima && !onboardingPending && (
                <div className="mt-3 flex items-center justify-between gap-3 border-t border-stone-100 pt-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium">{t("today.next", { nome: proxima.nome, hora: proxima.horario })}</p>
                    {(proxima.kcal || proxima.proteinaG) && (
                      <p className="text-xs text-stone-600">
                        {t("today.nextSize", { alvo: [proxima.kcal && `${num(proxima.kcal)} kcal`, proxima.proteinaG && t("today.nextProtein", { prot: proxima.proteinaG })].filter(Boolean).join(t("today.and")) })}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const alvo = [proxima.kcal && `${proxima.kcal} kcal`, proxima.proteinaG && `${proxima.proteinaG} g de proteína`].filter(Boolean).join(" e ");
                      queueSend({ text: `O que posso comer na próxima refeição, ${proxima.nome} (${proxima.horario})?${alvo ? ` Pelo saldo de hoje, cerca de ${alvo}.` : ""}`, attachments: [] });
                      navigate("/chat");
                    }}
                    className="min-h-11 shrink-0 rounded-xl bg-brand-50 px-3 font-medium text-brand-800"
                  >
                    {t("today.askIdea")}
                  </button>
                </div>
              )}
            </Card>
            </SwipeDays>
          )}

          <Card title={t(ehHoje ? "today.meals" : "today.mealsOfDay")}>
            {!meals?.length ? (
              <p className="text-sm text-stone-500">
                {t(ehHoje ? "today.noMeals" : "today.noMealsDay")}
              </p>
            ) : (
              <ul className="divide-y divide-stone-100">
                {meals.map((m) => {
                  const conversa = conversas?.get(m.id!);
                  const linha = (
                    <>
                      <div className="min-w-0">
                        <p className="font-medium">
                          <span className="text-stone-500">{m.hora}</span> {m.refeicao}
                          {conversa && <MessageCircle size={14} className="ml-1.5 inline align-[-2px] text-brand-700" aria-hidden="true" />}
                        </p>
                        <p className="truncate text-stone-600">{m.descricao}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-medium">{num(m.kcal)} kcal</p>
                        <p className="text-xs text-stone-500">P {num(m.proteinaG)} g</p>
                        <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs ${CLASS_STYLE[m.classificacao]}`}>{CLASSIFICACAO_LABEL[m.classificacao]}</span>
                      </div>
                    </>
                  );
                  // Só abre a conversa quando a refeição foi registrada pelo coach.
                  return (
                    <li key={m.id} className="text-sm">
                      {conversa ? (
                        <Link to={conversa} title={t("today.openReply")} className="flex items-start justify-between gap-3 py-2 active:bg-stone-50">
                          {linha}
                        </Link>
                      ) : (
                        <div className="flex items-start justify-between gap-3 py-2">{linha}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {combinados && combinados.refeicoes.length > 0 && (
              <p className="mt-3 text-xs text-stone-500">
                {t("today.agreed")}: {combinados.refeicoes.map((r) => `${r.nome} ${r.horario}`).join(" · ")}
              </p>
            )}
            <Link to={ehHoje ? "/registros" : `/registros/refeicoes?date=${dia}`} className="mt-2 inline-block text-sm font-medium text-brand-700 underline">
              {t("today.fullDiary")}
            </Link>
          </Card>

          <IntakeCard
            title={t("today.water")}
            icon={<Droplets className="text-sky-600" size={20} />}
            entries={aguaEntries}
            value={aguaMl}
            goal={aguaMeta}
            unit="ml"
            quick={[200, 300, 500].map((ml) => ({ label: `+${ml}`, ml }))}
            tipo="agua"
            date={dia}
            readOnly={!ehHoje}
            color="bg-sky-500"
            accent="bg-sky-50 text-sky-700 hover:bg-sky-100"
            summary={`${num(aguaMl)} ml`}
          />

          <IntakeCard
            title={t("today.coffee")}
            icon={<Coffee className="text-amber-700" size={20} />}
            entries={cafeEntries}
            value={cafeEntries.length}
            goal={settings.coffeeMaxCups}
            unit={cafeEntries.length === 1 ? "" : ""}
            limit
            quick={[
              { label: "Espresso 50", ml: 50 },
              { label: "Xícara 150", ml: 150 },
              { label: "Caneca 250", ml: 250 },
            ]}
            tipo="cafe"
            date={dia}
            readOnly={!ehHoje}
            color="bg-amber-600"
            accent="bg-amber-50 text-amber-800 hover:bg-amber-100"
            summary={cafeEntries.length === 1 ? t("today.coffeeCup") : t("today.coffeeCups", { n: cafeEntries.length })}
          />

          {ehHoje && !onboardingPending && <Insights />}
          {ehHoje && !onboardingPending && <GastoCard />}
          {ehHoje && !onboardingPending && <WeeklyReviewCard />}

          {ehHoje && (
            <Suspense fallback={<Card title="Tendências"><p className="text-sm text-stone-500">Carregando…</p></Card>}>
              <Trends />
            </Suspense>
          )}

          {ehHoje && profile && (profile.pesoAtualKg || profile.objetivo) && (
            <Card title={t("today.profile")}>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                {profile.objetivo && (
                  <>
                    <dt className="text-stone-500">{t("today.goal")}</dt>
                    <dd>
                      {OBJETIVO_LABEL[profile.objetivo]}
                      {profile.metaPesoKg ? ` · meta ${num(profile.metaPesoKg)} kg` : ""}
                      {profile.prazo ? ` · ${profile.prazo}` : ""}
                    </dd>
                  </>
                )}
                {profile.pesoAtualKg && (
                  <>
                    <dt className="text-stone-500">{t("today.currentWeight")}</dt>
                    <dd>{num(profile.pesoAtualKg)} kg</dd>
                  </>
                )}
                {profile.alturaCm && profile.nascimento && (
                  <>
                    <dt className="text-stone-500">{t("today.heightAge")}</dt>
                    <dd>
                      {num(profile.alturaCm)} cm · {idadeAnos(profile.nascimento)} {t("today.years")}
                    </dd>
                  </>
                )}
              </dl>
              <Link to="/combinados" className="mt-2 inline-block text-sm font-medium text-brand-700 underline">
                {t("today.viewAgreements")}
              </Link>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function Macro({ label, value, min, max }: { label: string; value: number; min: number; max?: number }) {
  // Só alerta ao passar do teto: abaixo do mínimo é o normal enquanto o dia não acabou.
  const ok = max === undefined || value <= max * 1.1;
  return (
    <div className="rounded-xl bg-stone-50 p-2">
      <p className="text-stone-500">{label}</p>
      <p className={`text-sm font-semibold ${ok ? "text-stone-900" : "text-amber-700"}`}>{Math.round(value)} g</p>
      <p className="text-xs text-stone-500">{max === undefined ? `meta ${min}` : `${min}–${max}`}</p>
    </div>
  );
}
