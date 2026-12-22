import { num } from "../lib/format";
import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus, Search, X } from "lucide-react";
import { DecimalInput, Input } from "./ui";
import { db } from "../lib/db";
import { searchFoods, type FoodHit } from "../lib/foods";
import { buscarReceitas, editar, itemDeAlimento, lerPorcoes, paraItem, porcaoDaReceita, priorizarUsados, sugerirPorcao, unidadeDe, type ItemEdit } from "../lib/quick";

/** Itens escolhidos, com quantidade ajustável e macros recalculados na hora. */
export function ListaItens({ itens, onChange }: { itens: ItemEdit[]; onChange: (itens: ItemEdit[]) => void }) {
  return (
    <ul className="divide-y divide-stone-100">
      {itens.map((e, i) => {
        const item = paraItem(e);
        const unidade = unidadeDe(e.base);
        return (
          <li key={i} className="flex items-center gap-2 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2">{e.base.nome}</p>
              <p className="text-xs text-stone-500">
                {item ? `${num(item.kcal)} kcal · P ${num(item.proteinaG)} g` : "Informe a quantidade"}
                {e.dica && !e.editado ? ` · ${e.dica}` : ""}
              </p>
            </div>
            <DecimalInput
              className="w-20 shrink-0 text-right"
              aria-label={`Quantidade de ${e.base.nome} em ${unidade}`}
              value={e.valor}
              onValue={(valor) => onChange(itens.map((x, j) => (j === i ? { ...x, valor, editado: true } : x)))}
            />
            <span className="max-w-14 min-w-3 shrink-0 truncate text-xs text-stone-500">{unidade}</span>
            <button type="button" onClick={() => onChange(itens.filter((_, j) => j !== i))} className="btn-icone -mr-3 text-stone-500 hover:text-red-600" aria-label={`Tirar ${e.base.nome}`}>
              <X size={16} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Busca na TACO, nos alimentos próprios e, opcionalmente, nas receitas. Não usa a API. */
export function BuscaAlimento({ onAdd, comReceitas = false, autoFocus = false }: { onAdd: (item: ItemEdit) => void; comReceitas?: boolean; autoFocus?: boolean }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<FoodHit[] | null>(null);
  const receitas = useLiveQuery(() => db.recipes.toArray(), []);

  useEffect(() => {
    let cancelled = false;
    if (!q.trim()) {
      setHits(null);
      return;
    }
    Promise.all([searchFoods(q, 30), db.meals.toArray()]).then(([h, meals]) => !cancelled && setHits(priorizarUsados(h, meals).slice(0, 15)));
    return () => {
      cancelled = true;
    };
  }, [q]);

  const achadas = comReceitas && q.trim() ? buscarReceitas(receitas ?? [], q) : [];

  async function add(h: FoodHit) {
    const [porcoes, meals] = await Promise.all([lerPorcoes(), db.meals.toArray()]);
    onAdd(itemDeAlimento(h, sugerirPorcao(h, porcoes, meals)));
    setQ("");
  }

  return (
    <div>
      <div className="relative">
        <Search size={16} className="absolute top-3 left-3 text-stone-500" />
        <Input className="pl-9" type="search" placeholder="Ex.: arroz cozido, ovo, banana" aria-label="Buscar alimento" value={q} onChange={(e) => setQ(e.target.value)} autoFocus={autoFocus} />
      </div>
      {hits && (
        <ul className="mt-2 divide-y divide-stone-100">
          {achadas.map((r) => {
            const p = porcaoDaReceita(r);
            return (
              <Linha
                key={`r${r.id}`}
                titulo={r.nome}
                detalhe={`Receita · ${num(p.kcal)} kcal por porção`}
                onClick={() => {
                  onAdd(editar(p));
                  setQ("");
                }}
              />
            );
          })}
          {hits.map((h) => (
            <Linha key={h.ref} titulo={h.nome} detalhe={`${h.marca ? `${h.marca} · ` : ""}${Math.round(h.kcal)} kcal por 100 g`} onClick={() => void add(h)} />
          ))}
          {!hits.length && !achadas.length && <li className="py-3 text-sm text-stone-500">Nada encontrado. Tente um nome mais simples, ou cadastre em Registros › Alimentos.</li>}
        </ul>
      )}
    </div>
  );
}

/** Linha tocável que acrescenta algo à refeição. */
export function Linha({ titulo, detalhe, onClick }: { titulo: string; detalhe: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex min-h-12 w-full items-center gap-3 py-2 text-left text-sm hover:bg-stone-50">
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2">{titulo}</span>
          <span className="block text-xs text-stone-500">{detalhe}</span>
        </span>
        <span className="shrink-0 rounded-full bg-brand-50 p-2 text-brand-700">
          <Plus size={16} />
        </span>
      </button>
    </li>
  );
}
