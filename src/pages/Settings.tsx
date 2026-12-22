import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Link } from "react-router-dom";
import { Button, Card, Input, PageHeader } from "../components/ui";
import { db, getCombinadosAtivos, wipeAllData } from "../lib/db";
import { backupFileName, exportBackup, importBackup, validateBackup } from "../lib/backup";
import { gerarIcs } from "../lib/ics";
import { buildDemoBackup } from "../lib/demo";
import { backupSize, deleteSnapshot, getSnapshot, isDemoActive, PRE_DEMO, saveSnapshot, setDemoActive } from "../lib/snapshot";
import { useRef } from "react";
import { MODELS, cacheSavingsUsd, formatBrl, formatUsd, type ModelId } from "../lib/pricing";
import { COACH_TONES, isAdvanced, setAdvanced, useSettings } from "../lib/settings";
import { num } from "../lib/format";
import { useT } from "../i18n";
import InstallCard from "../components/InstallCard";
import Diagnostics from "../components/Diagnostics";
import { APP_VERSION } from "../lib/diag";

function startOfMonth() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

export default function SettingsPage() {
  const { settings, apiKey, update, updateApiKey } = useSettings();
  const [newKey, setNewKey] = useState("");
  const { t } = useT();
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [advanced, setAdv] = useState(isAdvanced);
  const [taps, setTaps] = useState(0);
  function tapVersion() {
    const n = taps + 1;
    setTaps(n);
    if (n >= 7) {
      const next = !advanced;
      setAdvanced(next);
      setAdv(next);
      setTaps(0);
      setBackupMsg(next ? "Modo avançado ativado: idioma, modelo, USDA, uso e diagnóstico visíveis." : "Modo avançado desativado.");
    }
  }
  const importRef = useRef<HTMLInputElement>(null);
  const rem = settings.reminders;
  const notifPerm = typeof Notification !== "undefined" ? Notification.permission : "unsupported";

  function downloadJson(obj: unknown, name: string) {
    const blob = new Blob([JSON.stringify(obj)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function doExport() {
    const b = await exportBackup();
    downloadJson(b, backupFileName());
    setBackupMsg(`Backup exportado com ${backupSize(b)} registros.`);
  }

  /** Antes de substituir os dados, baixa um backup e guarda uma cópia interna. */
  async function preserveCurrent(prefix: string): Promise<number> {
    // Em demonstração, os dados atuais são fictícios e a cópia interna guarda os reais: não sobrescrever.
    if (isDemoActive()) return 0;
    const cur = await exportBackup();
    const n = backupSize(cur);
    if (n > 0) {
      downloadJson(cur, `${prefix}-${new Date().toISOString().slice(0, 10)}.json`);
      await saveSnapshot(PRE_DEMO, cur);
    }
    return n;
  }

  const [demoActive, setDemo] = useState(isDemoActive);
  // Cópia feita antes da última substituição (demonstração ou importação).
  const [copia, setCopia] = useState<{ em: number; n: number } | null>(null);
  const lerCopia = () => getSnapshot(PRE_DEMO).then((s) => setCopia(s ? { em: s.createdAt, n: backupSize(s.backup) } : null));
  useEffect(() => void lerCopia(), []);
  useEffect(() => {
    const l = () => setDemo(isDemoActive());
    window.addEventListener("dietcoach:demo", l);
    return () => window.removeEventListener("dietcoach:demo", l);
  }, []);

  async function restoreMine() {
    const snap = await getSnapshot(PRE_DEMO);
    const emDemo = isDemoActive();
    if (!snap && !emDemo) return;
    if (!confirm(snap ? (emDemo ? "Restaurar seus dados salvos antes da demonstração? Os dados de demonstração serão apagados." : "Voltar para a cópia anterior? Os dados atuais serão substituídos; um arquivo com eles será baixado antes.") : "Não há cópia interna dos seus dados. Apagar os dados de demonstração e começar do zero?")) return;
    if (snap) {
      if (!emDemo) await doExport();
      await importBackup(snap.backup, "substituir");
      await deleteSnapshot(PRE_DEMO);
      setBackupMsg(`Seus dados foram restaurados (${backupSize(snap.backup)} registros).`);
    } else {
      await wipeAllData();
      setBackupMsg("Dados de demonstração apagados.");
    }
    setDemoActive(false);
    void lerCopia();
  }

  async function doImport(file: File | undefined, modo: "substituir" | "mesclar") {
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      if (!validateBackup(json)) throw new Error("Arquivo não é um backup do Diet Coach.");
      if (modo === "mesclar" && isDemoActive()) throw new Error("você está na demonstração. Restaure seus dados antes de mesclar um backup.");
      if (modo === "substituir") {
        if (!confirm(isDemoActive() ? "Substituir a demonstração pelo backup? Seus dados de antes da demonstração continuam guardados neste aparelho." : "Substituir TODOS os dados deste aparelho pelo backup? Um arquivo com os dados atuais será baixado antes, por segurança.")) return;
        await preserveCurrent("diet-coach-antes-de-importar");
      }
      const counts = await importBackup(json, modo);
      if (isDemoActive()) setDemoActive(false);
      void lerCopia();
      setBackupMsg(`Importado (${modo}): ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ")}.`);
    } catch (e) {
      setBackupMsg(`Erro ao importar: ${(e as Error).message}`);
    } finally {
      if (importRef.current) importRef.current.value = "";
    }
  }

  const DIAS = ["D", "S", "T", "Q", "Q", "S", "S"];

  async function loadDemo() {
    if (!confirm(isDemoActive() ? "Recarregar a demonstração? Seus dados reais continuam guardados." : "Carregar a demonstração substitui os dados deste aparelho. Antes disso, o app baixa um backup dos seus dados e guarda uma cópia interna para você restaurar depois. Continuar?")) return;
    const jaEmDemo = isDemoActive();
    const n = await preserveCurrent("diet-coach-meus-dados-antes-demo");
    const b = buildDemoBackup();
    await importBackup(b, "substituir");
    setDemoActive(true);
    setBackupMsg(
      n > 0
        ? `Demonstração carregada. Seus ${n} registros foram salvos em um arquivo baixado e em uma cópia interna: use "Restaurar meus dados" para voltar.`
        : jaEmDemo
          ? "Demonstração recarregada. Seus dados reais continuam guardados."
          : "Demonstração carregada. Não havia dados anteriores neste aparelho.",
    );
    location.hash = "#/hoje";
  }

  function downloadDemo() {
    const b = buildDemoBackup();
    const blob = new Blob([JSON.stringify(b)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "diet-coach-demo.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportIcs() {
    const appUrl = `${location.origin}${location.pathname}`;
    const blob = new Blob([gerarIcs(settings.reminders, appUrl)], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "diet-coach-lembretes.ics";
    a.click();
    URL.revokeObjectURL(url);
  }

  const monthUsage = useLiveQuery(() => db.usage.where("createdAt").aboveOrEqual(startOfMonth()).toArray(), []);
  const allUsage = useLiveQuery(() => db.usage.toArray(), []);
  const combinados = useLiveQuery(getCombinadosAtivos, []);

  const sum = (rows: { costUsd: number }[] | undefined) => (rows ?? []).reduce((s, r) => s + r.costUsd, 0);
  const tokens = (rows: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number }[] | undefined) =>
    (rows ?? []).reduce((s, r) => s + r.inputTokens + r.outputTokens + r.cacheReadTokens + r.cacheWriteTokens, 0);

  const masked = apiKey ? `${apiKey.slice(0, 10)}…${apiKey.slice(-4)}` : "—";
  const cacheStats = (() => {
    const rows = monthUsage ?? [];
    const read = rows.reduce((s, r) => s + r.cacheReadTokens, 0);
    const write = rows.reduce((s, r) => s + r.cacheWriteTokens, 0);
    const fresh = rows.reduce((s, r) => s + r.inputTokens, 0);
    const total = read + write + fresh;
    const savings = rows.reduce((s, r) => s + cacheSavingsUsd(r.model, r), 0);
    return { read, write, fresh, total, pct: total ? Math.round((read / total) * 100) : 0, savings };
  })();

  return (
    <div className="flex h-full flex-col">
      <PageHeader title={t("settings.title")} />
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto max-w-2xl space-y-4">
          <InstallCard showWhenInstalled />

          {advanced && (
          <Card title={t("settings.language")}>
            <div className="flex gap-1 text-sm">
              {(["pt-BR", "en"] as const).map((l) => (
                <button key={l} onClick={() => update({ language: l })} className={`rounded-full px-3 py-1 ${settings.language === l ? "bg-brand-700 text-white" : "bg-stone-100 text-stone-600"}`}>
                  {l === "pt-BR" ? "Português (Brasil)" : "English"}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-stone-500">{t("settings.languageHint")}</p>
          </Card>
          )}

          <Card title={t("settings.coach")}>
            <p className="text-sm text-stone-600">
              {combinados
                ? `Combinados v${combinados.versao} ${combinados.status === "aprovado" ? "aprovados" : "aguardando aprovação"}.`
                : "Entrevista inicial ainda não concluída."}
            </p>
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={settings.notifyReplies}
                onChange={(e) => {
                  update({ notifyReplies: e.target.checked });
                  if (e.target.checked && typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
                }}
              />
              <span>
                Avisar quando a resposta do coach ficar pronta
                <span className="block text-xs text-stone-500">
                  {notifPerm === "denied"
                    ? "Notificações bloqueadas no navegador: o aviso aparece só dentro do app."
                    : notifPerm === "unsupported"
                      ? "Este navegador não tem notificações: o aviso aparece só dentro do app."
                      : "Banner no app e, com o app em segundo plano, notificação no celular."}
                </span>
              </span>
            </label>
            <div className="mt-3 flex items-center gap-2 text-sm">
              <label htmlFor="coffee" className="text-stone-500">
                Limite de cafés por dia
              </label>
              <Input id="coffee" type="number" min="0" max="20" className="w-20" value={settings.coffeeMaxCups} onChange={(e) => update({ coffeeMaxCups: Math.max(0, Number(e.target.value) || 0) })} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <Link to="/combinados" className="rounded-xl bg-stone-100 px-4 py-2 font-medium text-stone-800">
                Ver Combinados
              </Link>
              <Link to="/onboarding" className="rounded-xl bg-stone-100 px-4 py-2 font-medium text-stone-800">
                {combinados ? "Continuar entrevista" : "Fazer entrevista"}
              </Link>
            </div>
          </Card>

          <Card title="Aparência">
            <div className="flex gap-2 text-sm" role="group" aria-label="Tema">
              {(
                [
                  ["auto", "Automático"],
                  ["claro", "Claro"],
                  ["escuro", "Escuro"],
                ] as const
              ).map(([id, nome]) => (
                <button key={id} type="button" aria-pressed={settings.theme === id} onClick={() => update({ theme: id })} className={`min-h-11 flex-1 rounded-xl px-3 ${settings.theme === id ? "bg-brand-700 font-medium text-white" : "bg-stone-100 text-stone-700"}`}>
                  {nome}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-stone-500">Automático segue o tema do celular.</p>
          </Card>

          <Card title="Tom do coach">
            <div className="space-y-2">
              {COACH_TONES.map((tone) => (
                <label key={tone.id} className="flex cursor-pointer items-start gap-3 rounded-xl border border-stone-200 p-3 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50">
                  <input type="radio" name="tone" className="mt-1" checked={settings.coachTone === tone.id} onChange={() => update({ coachTone: tone.id })} />
                  <span className="text-sm">
                    <span className="font-medium">{tone.label}</span>
                    <span className="block text-stone-600">{tone.description}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-stone-500">Vale a partir da próxima mensagem. Em qualquer tom o coach mantém os números e a precisão.</p>
          </Card>

          <Card title={t("settings.report")}>
            <p className="text-sm text-stone-600">{t("settings.reportHint")}</p>
            <Link to="/relatorio" className="mt-3 inline-block rounded-xl bg-stone-100 px-4 py-2 text-sm font-medium text-stone-800">
              {t("settings.openReport")}
            </Link>
          </Card>

          {advanced && (
          <Card title={t("settings.usda")}>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={settings.usdaEnabled} onChange={(e) => update({ usdaEnabled: e.target.checked })} />
              {t("settings.usdaEnable")}
            </label>
            {settings.usdaEnabled && (
              <label className="mt-2 block text-xs text-stone-500">
                {t("settings.usdaKey")}
                <Input type="password" placeholder="DEMO_KEY" value={settings.usdaApiKey} onChange={(e) => update({ usdaApiKey: e.target.value.trim() })} />
              </label>
            )}
            <p className="mt-2 text-xs text-stone-500">
              {t("settings.usdaHint")}{" "}
              <a className="underline" href="https://fdc.nal.usda.gov/api-key-signup" target="_blank" rel="noreferrer">
                fdc.nal.usda.gov
              </a>
            </p>
          </Card>

          )}

          {advanced && (
          <Card title={t("settings.model")}>
            <div className="space-y-2">
              {MODELS.map((m) => (
                <label key={m.id} className="flex cursor-pointer items-start gap-3 rounded-xl border border-stone-200 p-3 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50">
                  <input
                    type="radio"
                    name="model"
                    className="mt-1"
                    checked={settings.model === m.id}
                    onChange={() => update({ model: m.id as ModelId })}
                  />
                  <span className="text-sm">
                    <span className="font-medium">{m.label}</span>
                    <span className="block text-stone-600">{m.description}</span>
                    <span className="block text-xs text-stone-500">
                      US$ {num(m.input)} entrada / US$ {num(m.output)} saída por milhão de tokens
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </Card>

          )}

          {advanced && (
          <Card title={t("settings.usage")}>
            <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
              <dt className="text-stone-500">Este mês</dt>
              <dd className="text-right font-medium">
                {formatUsd(sum(monthUsage))} <span className="text-stone-500">≈ {formatBrl(sum(monthUsage) * settings.brlRate)}</span>
              </dd>
              <dt className="text-stone-500">Total</dt>
              <dd className="text-right">{formatUsd(sum(allUsage))}</dd>
              <dt className="text-stone-500">Tokens (total)</dt>
              <dd className="text-right">{num(tokens(allUsage))}</dd>
            </dl>
            {cacheStats.total > 0 && (
              <div className="mt-3 rounded-xl bg-stone-50 p-3 text-xs text-stone-600">
                <p>
                  <strong className="text-stone-800">Cache de prompt este mês:</strong> {cacheStats.pct}% dos tokens de entrada vieram do cache ({num(cacheStats.read)} lidos,{" "}
                  {num(cacheStats.write)} gravados, {num(cacheStats.fresh)} novos).
                </p>
                <p className="mt-1">Economia estimada: {formatUsd(cacheStats.savings)} em relação a reprocessar tudo.</p>
              </div>
            )}
            <div className="mt-3 flex items-center gap-2 text-sm">
              <label htmlFor="brl" className="text-stone-500">
                Cotação US$ → R$
              </label>
              <Input
                id="brl"
                type="number"
                step="0.01"
                min="0"
                className="w-24"
                value={settings.brlRate}
                onChange={(e) => update({ brlRate: Number(e.target.value) || 0 })}
              />
            </div>
            <div className="mt-3 flex items-center gap-2 text-sm">
              <label htmlFor="budget" className="text-stone-500">
                Orçamento mensal (US$)
              </label>
              <Input
                id="budget"
                type="number"
                step="1"
                min="0"
                className="w-24"
                value={settings.monthlyBudgetUsd || ""}
                placeholder="0"
                onChange={(e) => update({ monthlyBudgetUsd: Number(e.target.value) || 0 })}
              />
            </div>
            <p className="mt-2 text-xs text-stone-500">
              Estimativa calculada no aparelho a partir dos tokens informados pela API. O valor exato está no console da
              Anthropic. Com orçamento definido, o app avisa ao passar de 80%.
            </p>
          </Card>

          )}

          <Card title={t("settings.apiKey")}>
            <p className="text-sm">
              Chave atual: <code className="rounded bg-stone-100 px-1">{masked}</code>
            </p>
            <p className="text-xs text-stone-500">
              {settings.rememberKey ? "Salva neste aparelho." : "Guardada só nesta sessão do navegador."}
            </p>
            <div className="mt-3 flex gap-2">
              <Input
                type="password"
                placeholder="Nova chave sk-ant-..."
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
              />
              <Button
                variant="ghost"
                disabled={!newKey.trim()}
                onClick={() => {
                  updateApiKey(newKey.trim(), settings.rememberKey);
                  setNewKey("");
                }}
              >
                Trocar
              </Button>
            </div>
            <label className="mt-1 flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={settings.rememberKey}
                onChange={(e) => apiKey && updateApiKey(apiKey, e.target.checked)}
              />
              Lembrar neste aparelho
            </label>
            <Button variant="danger" className="mt-3" onClick={() => updateApiKey(null, settings.rememberKey)}>
              Remover chave e sair
            </Button>
          </Card>

          <Card title={t("settings.reminders")}>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={rem.enabled} onChange={(e) => update({ reminders: { ...rem, enabled: e.target.checked } })} />
              Ativar lembretes
            </label>
            {rem.enabled && (
              <div className="mt-3 space-y-3 text-sm">
                <div>
                  <p className="mb-1 text-xs text-stone-500">Pesagem</p>
                  <div className="flex flex-wrap items-center gap-1">
                    {DIAS.map((d, i) => (
                      <button
                        key={i}
                        onClick={() => update({ reminders: { ...rem, pesagemDias: rem.pesagemDias.includes(i) ? rem.pesagemDias.filter((x) => x !== i) : [...rem.pesagemDias, i].sort() } })}
                        className={`h-10 w-10 rounded-full text-xs ${rem.pesagemDias.includes(i) ? "bg-brand-700 text-white" : "bg-stone-100 text-stone-600"}`}
                      >
                        {d}
                      </button>
                    ))}
                    <Input type="time" className="w-28" value={rem.pesagemHora} onChange={(e) => update({ reminders: { ...rem, pesagemHora: e.target.value } })} />
                  </div>
                </div>
                <div>
                  <p className="mb-1 text-xs text-stone-500">Cintura (um dia por semana)</p>
                  <div className="flex items-center gap-1">
                    <select
                      className="min-h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm"
                      value={rem.cinturaDia ?? ""}
                      onChange={(e) => update({ reminders: { ...rem, cinturaDia: e.target.value === "" ? null : Number(e.target.value) } })}
                    >
                      <option value="">desligado</option>
                      {["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"].map((d, i) => (
                        <option key={i} value={i}>
                          {d}
                        </option>
                      ))}
                    </select>
                    <Input type="time" className="w-28" value={rem.cinturaHora} onChange={(e) => update({ reminders: { ...rem, cinturaHora: e.target.value } })} />
                  </div>
                </div>
                <div>
                  <p className="mb-1 text-xs text-stone-500">Registrar refeições (horários)</p>
                  <div className="flex flex-wrap gap-1">
                    {rem.refeicoesHoras.map((h, i) => (
                      <span key={i} className="flex items-center gap-1">
                        <Input type="time" className="w-28" value={h} onChange={(e) => update({ reminders: { ...rem, refeicoesHoras: rem.refeicoesHoras.map((x, j) => (j === i ? e.target.value : x)) } })} />
                        <button className="btn-icone text-stone-500" onClick={() => update({ reminders: { ...rem, refeicoesHoras: rem.refeicoesHoras.filter((_, j) => j !== i) } })} aria-label="Remover">
                          ×
                        </button>
                      </span>
                    ))}
                    <Button variant="ghost" onClick={() => update({ reminders: { ...rem, refeicoesHoras: [...rem.refeicoesHoras, "18:00"] } })}>
                      +
                    </Button>
                  </div>
                </div>
                <div className="rounded-xl bg-brand-50 p-3 text-xs text-stone-700">
                  <p className="font-medium text-stone-800">Lembretes com o app fechado: use o calendário do celular.</p>
                  <p className="mt-1">
                    Exporte os lembretes acima como eventos recorrentes com alarme e importe no Google Calendar ou no Calendário do iPhone. O calendário notifica mesmo com o app fechado. Se mudar os horários aqui, exporte de novo: os eventos têm o mesmo identificador e são atualizados.
                  </p>
                  <Button variant="ghost" className="mt-2" onClick={exportIcs}>
                    Exportar para o calendário (.ics)
                  </Button>
                  <p className="mt-2 text-stone-500">
                    Android: abra o arquivo baixado e escolha o Google Agenda, ou importe em calendar.google.com › Configurações › Importar. iPhone: toque no arquivo em Arquivos e em "Adicionar tudo".
                  </p>
                </div>
                <div className="rounded-xl bg-stone-50 p-3 text-xs text-stone-600">
                  {notifPerm === "granted" && "Notificações do app permitidas. Elas só são enviadas enquanto o app estiver aberto ou em segundo plano recente; o lembrete também aparece no topo da tela Hoje, com os botões Feito e Adiar, e o ícone do app mostra a quantidade pendente onde o sistema suportar."}
                  {notifPerm === "default" && (
                    <>
                      <p>Para receber notificação no aparelho, permita as notificações.</p>
                      <Button variant="ghost" className="mt-2" onClick={() => Notification.requestPermission().then(() => update({}))}>
                        Permitir notificações
                      </Button>
                    </>
                  )}
                  {notifPerm === "denied" && "Notificações bloqueadas no navegador. Os lembretes aparecem só dentro do app."}
                  {notifPerm === "unsupported" && "Este navegador não suporta notificações. Os lembretes aparecem só dentro do app."}
                </div>
              </div>
            )}
          </Card>

          <Card title={t("settings.backup")}>
            <p className="text-sm text-stone-600">Exporte um arquivo JSON com tudo (conversas, diário, medidas, documentos). Use para trocar de aparelho ou guardar uma cópia.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={doExport}>Exportar backup</Button>
              <Button variant="ghost" onClick={() => { importRef.current!.dataset.modo = "mesclar"; importRef.current?.click(); }}>
                Importar (mesclar)
              </Button>
              <Button variant="danger" onClick={() => { importRef.current!.dataset.modo = "substituir"; importRef.current?.click(); }}>
                Importar (substituir)
              </Button>
              <input ref={importRef} type="file" accept="application/json" className="hidden" onChange={(e) => doImport(e.target.files?.[0], (e.target.dataset.modo as "substituir" | "mesclar") ?? "mesclar")} />
            </div>
            {backupMsg && <p className="mt-2 text-xs text-stone-600">{backupMsg}</p>}
          </Card>

          {demoActive && (
            <Card className="border-amber-200 bg-amber-50">
              <p className="text-sm font-medium text-stone-800">Modo demonstração ativo</p>
              <p className="mt-1 text-sm text-stone-600">Você está vendo os dados fictícios da Marina. Seus dados reais estão guardados em uma cópia interna e no arquivo baixado.</p>
              <Button className="mt-3" onClick={restoreMine}>
                Restaurar meus dados
              </Button>
            </Card>
          )}

          {!demoActive && copia && (
            <Card>
              <p className="text-sm font-medium text-stone-800">Cópia anterior neste aparelho</p>
              <p className="mt-1 text-sm text-stone-600">
                {copia.n} registros, guardados em {new Date(copia.em).toLocaleDateString("pt-BR")} antes de uma importação ou demonstração.
              </p>
              <Button variant="ghost" className="mt-3" onClick={restoreMine}>
                Voltar para esta cópia
              </Button>
            </Card>
          )}

          <Card title="Demonstração">
            <p className="text-sm text-stone-600">
              Dados fictícios de uma usuária (Marina) com 8 semanas de refeições, peso, cintura, bioimpedância, treinos, exames, documentos, fechamentos semanais e conversas, com datas relativas a hoje. Útil para mostrar o app a outras pessoas.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="ghost" onClick={loadDemo}>
                Carregar demonstração
              </Button>
              <Button variant="ghost" onClick={downloadDemo}>
                Baixar arquivo (.json)
              </Button>
            </div>
            <p className="mt-2 text-xs text-stone-500">Carregar substitui os dados atuais; exporte um backup antes. O arquivo baixado pode ser importado em outro aparelho pela opção Importar (substituir).</p>
          </Card>

          <Card title={t("settings.data")}>
            <p className="text-sm text-stone-600">Tudo fica neste aparelho.</p>
            <Button
              variant="danger"
              className="mt-3"
              onClick={async () => {
                if (confirm("Apagar todas as conversas e registros deste aparelho? Esta ação não pode ser desfeita.")) {
                  await wipeAllData();
                  // Na demonstração, a cópia interna são os dados reais: só sai pelo botão de restaurar.
                  if (!isDemoActive()) await deleteSnapshot(PRE_DEMO);
                  void lerCopia();
                }
              }}
            >
              Apagar todos os dados
            </Button>
          </Card>

          {advanced && <Diagnostics />}

          <p className="px-1 text-xs text-stone-500 select-none" onClick={tapVersion}>
            Diet Coach {APP_VERSION} · Este app não substitui nutricionista ou médico.
          </p>
        </div>
      </div>
    </div>
  );
}
