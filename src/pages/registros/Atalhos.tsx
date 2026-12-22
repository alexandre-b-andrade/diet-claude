import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Link } from "react-router-dom";
import { Pencil, Trash2 } from "lucide-react";
import { BuscaAlimento, ListaItens } from "../../components/ItensEditor";
import { Button, Card, DecimalInput, Input } from "../../components/ui";
import { db, type Recipe } from "../../lib/db";
import { somarItens } from "../../lib/diary";
import { chaveAlimento, definirPorcao, editar, lerPorcoes, paraItem, porcaoDaReceita, type ItemEdit } from "../../lib/quick";

/** Receitas, refeições favoritas e porções: o que alimenta o registro rápido e o coach. */
export default function Atalhos() {
  return (
    <>
      <Receitas />
      <Favoritas />
      <Porcoes />
    </>
  );
}

const Icone = ({ rotulo, onClick, children }: { rotulo: string; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" onClick={onClick} className="shrink-0 p-2 text-stone-400 hover:text-stone-700" aria-label={rotulo}>
    {children}
  </button>
);

function Receitas() {
  const receitas = useLiveQuery(async () => (await db.recipes.toArray()).sort((a, b) => a.nome.localeCompare(b.nome)), []);
  const [form, setForm] = useState<Recipe | "nova" | null>(null);
  return (
    <Card title="Minhas receitas">
      {receitas?.length ? (
        <ul className="divide-y divide-stone-100 text-sm">
          {receitas.map((r) => {
            const p = porcaoDaReceita(r);
            return (
              <li key={r.id} className="flex items-center gap-1 py-1">
                <Link to={`/rapido?receita=${r.id}`} className="min-w-0 flex-1 py-1">
                  <p>{r.nome}</p>
                  <p className="text-xs text-stone-500">
                    {p.kcal} kcal e {String(p.proteinaG).replace(".", ",")} g de proteína por porção · rende {String(r.porcoes).replace(".", ",")}
                  </p>
                </Link>
                <Icone rotulo={`Editar ${r.nome}`} onClick={() => setForm(r)}>
                  <Pencil size={16} />
                </Icone>
                <Icone rotulo={`Apagar ${r.nome}`} onClick={() => confirm(`Apagar a receita "${r.nome}"? As refeições já registradas não mudam.`) && void db.recipes.delete(r.id!)}>
                  <Trash2 size={16} />
                </Icone>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-stone-500">Cadastre os ingredientes e o rendimento uma vez; depois é só registrar "1 porção". O coach também pode salvar receitas para você.</p>
      )}
      {form ? (
        <ReceitaForm key={form === "nova" ? "nova" : form.id} receita={form === "nova" ? undefined : form} onClose={() => setForm(null)} />
      ) : (
        <Button variant="ghost" className="mt-3" onClick={() => setForm("nova")}>
          Nova receita
        </Button>
      )}
    </Card>
  );
}

function ReceitaForm({ receita, onClose }: { receita?: Recipe; onClose: () => void }) {
  const [nome, setNome] = useState(receita?.nome ?? "");
  const [porcoes, setPorcoes] = useState<number | undefined>(receita?.porcoes);
  const [itens, setItens] = useState<ItemEdit[]>(() => receita?.itens.map((i) => editar(i)) ?? []);
  const [erro, setErro] = useState<string | null>(null);
  const finais = itens.map(paraItem).filter((i) => i !== undefined);
  const total = somarItens(finais);

  async function salvar() {
    if (!nome.trim()) return setErro("Dê um nome à receita.");
    if (!itens.length) return setErro("Acrescente ao menos um ingrediente.");
    if (finais.length !== itens.length) return setErro("Informe a quantidade de todos os ingredientes.");
    if (!porcoes || porcoes <= 0) return setErro("Informe quantas porções a receita rende.");
    const agora = Date.now();
    await db.recipes.put({ ...(receita ?? { createdAt: agora }), nome: nome.trim(), porcoes, itens: finais, updatedAt: agora });
    onClose();
  }

  return (
    <div className="mt-3 space-y-3 border-t border-stone-100 pt-3">
      <label className="block text-xs text-stone-500">
        Nome da receita
        <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Panqueca de aveia" />
      </label>
      <ListaItens itens={itens} onChange={setItens} />
      <BuscaAlimento onAdd={(i) => setItens((l) => [...l, i])} />
      <label className="block text-xs text-stone-500">
        Rende quantas porções
        <DecimalInput value={porcoes} onValue={setPorcoes} />
      </label>
      {finais.length > 0 && (
        <p className="text-sm">
          Total {total.kcal} kcal{porcoes ? ` · ${Math.round(total.kcal / porcoes)} kcal por porção` : ""}
        </p>
      )}
      {erro && (
        <p role="alert" className="text-sm text-red-700">
          {erro}
        </p>
      )}
      <div className="flex gap-2">
        <Button onClick={salvar}>Salvar receita</Button>
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

function Favoritas() {
  const favoritas = useLiveQuery(async () => (await db.favorites.toArray()).sort((a, b) => a.nome.localeCompare(b.nome)), []);
  return (
    <Card title="Refeições favoritas">
      {favoritas?.length ? (
        <ul className="divide-y divide-stone-100 text-sm">
          {favoritas.map((f) => (
            <li key={f.id} className="flex items-center gap-1 py-1">
              <Link to={`/rapido?favorita=${f.id}`} className="min-w-0 flex-1 py-1">
                <p>{f.nome}</p>
                <p className="text-xs text-stone-500">
                  {f.refeicao ? `${f.refeicao} · ` : ""}
                  {somarItens(f.itens).kcal} kcal
                </p>
              </Link>
              <Icone
                rotulo={`Renomear ${f.nome}`}
                onClick={() => {
                  const nome = prompt("Nome da favorita", f.nome)?.trim();
                  if (nome) void db.favorites.update(f.id!, { nome: nome.slice(0, 80), updatedAt: Date.now() });
                }}
              >
                <Pencil size={16} />
              </Icone>
              <Icone rotulo={`Apagar ${f.nome}`} onClick={() => confirm(`Tirar "${f.nome}" das favoritas?`) && void db.favorites.delete(f.id!)}>
                <Trash2 size={16} />
              </Icone>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-stone-500">Toque na estrela de uma refeição no diário para salvá-la aqui.</p>
      )}
    </Card>
  );
}

function Porcoes() {
  const porcoes = useLiveQuery(lerPorcoes, []);
  const [nome, setNome] = useState("");
  const [gramas, setGramas] = useState<number | undefined>();
  const [erro, setErro] = useState<string | null>(null);
  return (
    <Card title="Minhas porções">
      <p className="text-sm text-stone-500">O registro rápido e o coach usam estas quantidades quando você não informa outra. O app aprende com as que você digita ou confirma.</p>
      {!!porcoes?.length && (
        <ul className="mt-2 divide-y divide-stone-100 text-sm">
          {porcoes.map((p) => (
            <li key={`${p.origem}${p.nome}`} className="flex items-center gap-2 py-1">
              <div className="min-w-0 flex-1 py-1">
                <p>{p.nome}</p>
                <p className="text-xs text-stone-500">{p.origem === "definida" ? `definida por você${p.medida ? ` · ${p.medida}` : ""}` : `aprendida em ${p.n} registros`}</p>
              </div>
              <span className="font-medium">{String(p.gramas).replace(".", ",")} g</span>
              {p.origem === "definida" && (
                <Icone rotulo={`Apagar porção de ${p.nome}`} onClick={() => void db.portions.delete(chaveAlimento(p.nome))}>
                  <Trash2 size={16} />
                </Icone>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-3 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!chaveAlimento(nome) || !gramas || gramas > 5000) return setErro("Informe o alimento e uma quantidade entre 1 e 5000 g.");
          await definirPorcao(nome, gramas);
          setNome("");
          setGramas(undefined);
          setErro(null);
        }}
      >
        <Input placeholder="Alimento, ex. arroz" aria-label="Alimento da porção" value={nome} onChange={(e) => setNome(e.target.value)} />
        <DecimalInput className="w-20 shrink-0" placeholder="g" aria-label="Gramas da porção" value={gramas} onValue={setGramas} />
        <Button type="submit" variant="ghost">
          Definir
        </Button>
      </form>
      {erro && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {erro}
        </p>
      )}
    </Card>
  );
}
