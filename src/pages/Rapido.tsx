import { num } from "../lib/format";
import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { BuscaAlimento, Linha, ListaItens } from "../components/ItensEditor";
import { Button, Card, Input } from "../components/ui";
import { addDays, formatDateKey, nowTime, todayKey } from "../lib/dates";
import { db, getCombinadosAtivos, type Classificacao, type MealItem } from "../lib/db";
import { CLASSIFICACAO_LABEL, calcularSaldo, somarItens, somarRefeicoes } from "../lib/diary";
import { classificar, descreverItens, editar, favoritar, gravarRefeicao, opcoesRefeicao, paraItem, porcaoDaReceita, refeicaoDaHora, refeicoesRecentes, type ItemEdit } from "../lib/quick";

type Aba = "recentes" | "favoritas" | "receitas" | "buscar";
const ABAS: [Aba, string][] = [
  ["recentes", "Recentes"],
  ["favoritas", "Favoritas"],
  ["receitas", "Receitas"],
  ["buscar", "Buscar"],
];
const CLASSES: Classificacao[] = ["dentro", "atencao", "fora"];
const PIOR = (a: Classificacao | undefined, b: Classificacao) => (a && CLASSES.indexOf(a) > CLASSES.indexOf(b) ? a : b);

/** Registro de refeição sem API: repetir, favoritas, receitas ou busca, com a quantidade à vista. */
export default function RapidoPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const hoje = todayKey();
  const [date, setDate] = useState(() => {
    const d = params.get("date");
    return d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= hoje ? d : hoje;
  });
  const [hora, setHora] = useState(nowTime);
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba>("recentes");
  const [itens, setItens] = useState<ItemEdit[]>([]);
  // Refeição de origem: mantém a descrição quando nada mudou e a avaliação feita pelo coach.
  const [origem, setOrigem] = useState<{ descricao: string; classificacao?: Classificacao } | null>(null);
  const [mudou, setMudou] = useState(false);
  const [classe, setClasse] = useState<Classificacao | null>(null);
  const [favorita, setFavorita] = useState(false);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const combinados = useLiveQuery(getCombinadosAtivos, []);
  const doDia = useLiveQuery(() => db.meals.where("date").equals(date).toArray(), [date]);
  const treinos = useLiveQuery(() => db.activities.where("date").equals(date).count(), [date]);
  const recentes = useLiveQuery(() => db.meals.where("date").aboveOrEqual(addDays(hoje, -60)).toArray(), [hoje]);
  const favoritas = useLiveQuery(async () => (await db.favorites.toArray()).sort((a, b) => a.nome.localeCompare(b.nome)), []);
  const receitas = useLiveQuery(async () => (await db.recipes.toArray()).sort((a, b) => a.nome.localeCompare(b.nome)), []);

  const opcoes = opcoesRefeicao(combinados);
  const refeicao = escolhida ?? refeicaoDaHora(hora, opcoes);
  const nomes = [...new Set([...opcoes.map((o) => o.nome), "Extra", refeicao])];

  function acrescentar(novos: MealItem[], de?: { descricao: string; classificacao?: Classificacao }) {
    if (!itens.length && de) {
      setOrigem(de);
      setMudou(false);
    } else {
      setMudou(true);
      const pior = de?.classificacao;
      if (pior) setOrigem((o) => ({ descricao: o?.descricao ?? "", classificacao: PIOR(o?.classificacao, pior) }));
    }
    setItens((l) => [...l, ...novos.map((i) => editar(i))]);
    setErro(null);
  }

  function alterar(l: ItemEdit[]) {
    setItens(l);
    setMudou(true);
    setErro(null);
    if (!l.length) {
      setOrigem(null);
      setClasse(null);
      setFavorita(false);
    }
  }

  // Atalho "Repetir" do diário e "Registrar" das receitas e favoritas.
  const carregado = useRef(false);
  useEffect(() => {
    if (carregado.current) return;
    carregado.current = true;
    const id = (k: string) => Number(params.get(k)) || 0;
    (async () => {
      if (id("repetir")) {
        const m = await db.meals.get(id("repetir"));
        if (m) {
          setEscolhida(m.refeicao);
          acrescentar(m.itens, m);
        }
      } else if (id("favorita")) {
        const f = await db.favorites.get(id("favorita"));
        if (f) acrescentar(f.itens, { descricao: f.nome });
      } else if (id("receita")) {
        const r = await db.recipes.get(id("receita"));
        if (r) acrescentar([porcaoDaReceita(r)]);
      }
    })();
    // Só na abertura da tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finais = itens.map(paraItem).filter((i) => i !== undefined);
  const total = somarItens(finais);
  const dia = somarRefeicoes(doDia ?? []);
  const saldo = combinados ? calcularSaldo(dia, combinados, (treinos ?? 0) > 0) : undefined;
  const auto = classificar(total.kcal, dia.kcal, saldo?.metaKcal, origem?.classificacao);
  const classificacao = classe ?? auto.classificacao;

  async function salvar() {
    if (busy) return;
    if (finais.length !== itens.length) return setErro("Informe a quantidade de todos os itens, ou tire os que não comeu.");
    if (!/^\d{2}:\d{2}$/.test(hora) || !date || date > hoje) return setErro("Confira a data e a hora.");
    setBusy(true);
    try {
      const descricao = origem?.descricao && !mudou ? origem.descricao : descreverItens(finais);
      await gravarRefeicao({ date, hora, refeicao, descricao, itens: finais, classificacao, motivo: auto.motivo && classificacao !== "dentro" ? auto.motivo : undefined });
      if (favorita) await favoritar(descricao, refeicao, finais);
      navigate(date === hoje ? "/hoje" : `/registros/refeicoes?date=${date}`, { replace: true });
    } catch (e) {
      setErro(`Não foi possível salvar: ${(e as Error).message}`);
      setBusy(false);
    }
  }

  const ontem = addDays(hoje, -1);
  const quando = (d: string) => (d === hoje ? "hoje" : d === ontem ? "ontem" : formatDateKey(d, { day: "2-digit", month: "short" }));
  const vazio = (texto: string) => <p className="py-3 text-sm text-stone-500">{texto}</p>;
  const lista = refeicoesRecentes(recentes ?? [], refeicao);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-stone-200 bg-white px-2 py-2">
        <button onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/hoje", { replace: true }))} className="rounded-full p-2 hover:bg-stone-100" aria-label="Voltar">
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-lg font-semibold">Registro rápido</h1>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto max-w-2xl space-y-4">
          <Card>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Refeição">
              {nomes.map((n) => (
                <button key={n} type="button" aria-pressed={n === refeicao} onClick={() => setEscolhida(n)} className={`min-h-11 rounded-full px-3 text-xs ${n === refeicao ? "bg-brand-700 font-medium text-white" : "bg-stone-100 text-stone-700"}`}>
                  {n}
                </button>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Input type="date" aria-label="Data" value={date} max={hoje} onChange={(e) => setDate(e.target.value)} />
              <Input type="time" aria-label="Hora" value={hora} onChange={(e) => setHora(e.target.value)} />
            </div>
          </Card>

          {itens.length > 0 && (
            <Card title="Nesta refeição">
              <ListaItens itens={itens} onChange={alterar} />
              <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Classificação">
                {CLASSES.map((c) => (
                  <button key={c} type="button" aria-pressed={c === classificacao} onClick={() => setClasse(c)} className={`min-h-11 rounded-full px-3 text-xs ${c === classificacao ? { dentro: "bg-brand-100 font-medium text-brand-800", atencao: "bg-amber-100 font-medium text-amber-800", fora: "bg-red-100 font-medium text-red-700" }[c] : "bg-stone-100 text-stone-600"}`}>
                    {CLASSIFICACAO_LABEL[c]}
                  </button>
                ))}
              </div>
              {auto.motivo && <p className="mt-2 text-xs text-stone-600">{auto.motivo}.</p>}
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-brand-700" checked={favorita} onChange={(e) => setFavorita(e.target.checked)} />
                Salvar também nas favoritas
              </label>
            </Card>
          )}

          <Card>
            <div className="mb-2 grid grid-cols-4 gap-1 rounded-xl bg-stone-100 p-1" role="tablist">
              {ABAS.map(([a, nome]) => (
                <button key={a} type="button" role="tab" aria-selected={a === aba} onClick={() => setAba(a)} className={`rounded-lg py-2 text-xs ${a === aba ? "bg-white font-medium shadow-sm" : "text-stone-600"}`}>
                  {nome}
                </button>
              ))}
            </div>
            {aba === "recentes" &&
              (lista.length ? (
                <ul className="divide-y divide-stone-100">
                  {lista.map(({ meal, vezes }) => (
                    <Linha key={meal.id} titulo={meal.descricao} detalhe={`${meal.refeicao} · ${quando(meal.date)}${vezes > 1 ? ` · ${vezes} vezes` : ""} · ${num(meal.kcal)} kcal`} onClick={() => acrescentar(meal.itens, meal)} />
                  ))}
                </ul>
              ) : (
                vazio("Suas refeições registradas aparecem aqui para repetir. Use Buscar para começar.")
              ))}
            {aba === "favoritas" &&
              (favoritas?.length ? (
                <ul className="divide-y divide-stone-100">
                  {favoritas.map((f) => (
                    <Linha key={f.id} titulo={f.nome} detalhe={`${f.refeicao ? `${f.refeicao} · ` : ""}${num(somarItens(f.itens).kcal)} kcal`} onClick={() => acrescentar(f.itens, { descricao: f.nome })} />
                  ))}
                </ul>
              ) : (
                vazio("Nenhuma favorita ainda. Marque \"Salvar também nas favoritas\" ao registrar, ou toque na estrela de uma refeição no diário.")
              ))}
            {aba === "receitas" && (
              <>
                {receitas?.length ? (
                  <ul className="divide-y divide-stone-100">
                    {receitas.map((r) => (
                      <Linha key={r.id} titulo={r.nome} detalhe={`${num(porcaoDaReceita(r).kcal)} kcal por porção`} onClick={() => acrescentar([porcaoDaReceita(r)])} />
                    ))}
                  </ul>
                ) : (
                  vazio("Nenhuma receita ainda.")
                )}
                <Link to="/registros/alimentos" className="mt-2 inline-block text-sm font-medium text-brand-700 underline">
                  Criar ou editar receitas
                </Link>
              </>
            )}
            {aba === "buscar" && (
              <BuscaAlimento
                comReceitas
                autoFocus
                onAdd={(i) => {
                  setItens((l) => [...l, i]);
                  setMudou(true);
                  setErro(null);
                }}
              />
            )}
          </Card>
        </div>
      </div>

      {itens.length > 0 && (
        <footer className="border-t border-stone-200 bg-white px-4 py-3">
          <div className="mx-auto max-w-2xl">
            {erro && (
              <p role="alert" className="mb-2 text-sm text-red-700">
                {erro}
              </p>
            )}
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold">
                  {num(total.kcal)} kcal · P {num(total.proteinaG)} g
                </p>
                {saldo && <p className="text-xs text-stone-600">{saldo.restanteKcal - total.kcal >= 0 ? `Depois faltam ${num(saldo.restanteKcal - total.kcal)} kcal` : `Depois passa ${num(total.kcal - saldo.restanteKcal)} kcal da meta`}</p>}
              </div>
              <Button onClick={salvar} disabled={busy}>
                Salvar refeição
              </Button>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
