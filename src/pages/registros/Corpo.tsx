import { num } from "../../lib/format";
import { useState, type FormEvent } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Trash2 } from "lucide-react";
import { Button, Card, DecimalInput, Input } from "../../components/ui";
import { bioNoPerfil, medidaNoPerfil, medidaRemovida } from "../../lib/bodySync";
import { LIMITES, dentroDe, type Faixa } from "../../lib/limits";
import { db, type Activity, type BioimpedanceEntry, type LabResult, type MedidaTipo } from "../../lib/db";
import { formatDateKey, todayKey } from "../../lib/dates";

const MEDIDA_LABEL: Record<MedidaTipo, string> = {
  peso: "Peso (kg)",
  cintura: "Cintura (cm)",
  quadril: "Quadril (cm)",
  pescoco: "Pescoço (cm)",
  peito: "Peito (cm)",
  braco: "Braço (cm)",
  coxa: "Coxa (cm)",
};

export default function Corpo() {
  return (
    <div className="space-y-4">
      <MedidaRapida />
      <BioForm />
      <TreinoForm />
      <DiaForm />
      <ExameForm />
      <Historico />
    </div>
  );
}

function MedidaRapida() {
  const [tipo, setTipo] = useState<MedidaTipo>("peso");
  const [valor, setValor] = useState<number | undefined>();
  const [erro, setErro] = useState(false);
  const [date, setDate] = useState(todayKey());
  const [msg, setMsg] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const v = valor ?? NaN;
    const faixa = tipo === "peso" ? LIMITES.peso : LIMITES.medidaCm;
    setErro(!dentroDe(v, faixa));
    if (!dentroDe(v, faixa)) {
      setMsg(`Confira o valor: ${MEDIDA_LABEL[tipo]} deve ficar entre ${faixa[0]} e ${faixa[1]}.`);
      return;
    }
    await db.measurements.add({ date, tipo, valor: v, createdAt: Date.now() });
    if (tipo === "peso" || tipo === "cintura") await medidaNoPerfil(tipo, date, v);
    setMsg(`${MEDIDA_LABEL[tipo]}: ${num(v)} registrado em ${formatDateKey(date)}.`);
    setValor(undefined);
  }

  return (
    <Card title="Peso e medidas">
      <form onSubmit={submit} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
        <select className="rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm" value={tipo} onChange={(e) => setTipo(e.target.value as MedidaTipo)}>
          {(Object.keys(MEDIDA_LABEL) as MedidaTipo[]).map((k) => (
            <option key={k} value={k}>
              {MEDIDA_LABEL[k]}
            </option>
          ))}
        </select>
        <DecimalInput className="w-28" placeholder={tipo === "peso" ? "kg" : "cm"} value={valor} onValue={setValor} required />
        <Input type="date" required value={date} max={todayKey()} onChange={(e) => setDate(e.target.value)} />
        <Button type="submit">Salvar</Button>
      </form>
      {msg && <p role="status" className={`mt-2 text-xs ${erro ? "text-red-600" : "text-brand-700"}`}>{msg}</p>}
      <p className="mt-2 text-xs text-stone-500">Pese-se nas mesmas condições (manhã, em jejum). O dashboard usa a média de 7 dias.</p>
    </Card>
  );
}

const BIO_FIELDS: { k: keyof BioimpedanceEntry; label: string; faixa: Faixa }[] = [
  { k: "pesoKg", label: "Peso (kg)", faixa: LIMITES.peso },
  { k: "gorduraPct", label: "Gordura (%)", faixa: LIMITES.pct },
  { k: "massaGordaKg", label: "Massa gorda (kg)", faixa: LIMITES.massaKg },
  { k: "massaMagraKg", label: "Massa magra (kg)", faixa: LIMITES.massaKg },
  { k: "massaMuscularKg", label: "Massa muscular (kg)", faixa: LIMITES.massaKg },
  { k: "gorduraVisceral", label: "Gordura visceral", faixa: LIMITES.gorduraVisceral },
  { k: "aguaPct", label: "Água (%)", faixa: LIMITES.pct },
  { k: "tmbKcal", label: "TMB (kcal)", faixa: LIMITES.tmbKcal },
  { k: "idadeMetabolica", label: "Idade metabólica", faixa: LIMITES.idadeMetabolica },
];

function BioForm() {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Partial<BioimpedanceEntry>>({ date: todayKey() });
  const [erro, setErro] = useState<string | null>(null);
  const set = (k: keyof BioimpedanceEntry, v: string | number | undefined) => setF((x) => ({ ...x, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ruim = BIO_FIELDS.find(({ k, faixa }) => f[k] !== undefined && !dentroDe(f[k] as number, faixa));
    if (ruim) return setErro(`Confira ${ruim.label}: deve ficar entre ${ruim.faixa[0]} e ${ruim.faixa[1]}.`);
    if (!BIO_FIELDS.some(({ k }) => f[k] !== undefined)) return setErro("Preencha ao menos um valor.");
    setErro(null);
    const date = f.date || todayKey();
    const entry = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== "")) as Partial<BioimpedanceEntry>;
    await db.bioimpedance.add({ ...entry, date, createdAt: Date.now() });
    if (entry.pesoKg) {
      await db.measurements.add({ date, tipo: "peso", valor: entry.pesoKg, createdAt: Date.now(), notas: "bioimpedância" });
      await medidaNoPerfil("peso", date, entry.pesoKg);
    }
    const { date: _d, fonte: _f, pesoKg: _p, createdAt: _c, id: _i, ...bio } = entry;
    await bioNoPerfil(date, bio);
    setF({ date: todayKey() });
    setOpen(false);
  }

  return (
    <Card title="Bioimpedância">
      <p className="text-sm text-stone-600">Digite os valores da balança ou envie a foto do laudo ao coach, que extrai e registra.</p>
      <Button variant="ghost" className="mt-2" onClick={() => setOpen((v) => !v)}>
        {open ? "Fechar" : "Registrar manualmente"}
      </Button>
      {open && (
        <form onSubmit={submit} className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <label className="text-xs text-stone-500">
            Data
            <Input type="date" value={f.date ?? ""} max={todayKey()} onChange={(e) => set("date", e.target.value)} />
          </label>
          <label className="text-xs text-stone-500">
            Fonte
            <Input placeholder="balança Xiaomi, InBody…" value={f.fonte ?? ""} onChange={(e) => set("fonte", e.target.value)} />
          </label>
          {BIO_FIELDS.map(({ k, label }) => (
            <label key={k} className="text-xs text-stone-500">
              {label}
              <DecimalInput value={f[k] as number | undefined} onValue={(v) => set(k, v)} />
            </label>
          ))}
          {erro && <p role="alert" className="col-span-2 text-xs text-red-600 sm:col-span-3">{erro}</p>}
          <Button type="submit" className="col-span-2 sm:col-span-3">
            Salvar bioimpedância
          </Button>
        </form>
      )}
    </Card>
  );
}

function TreinoForm() {
  const [f, setF] = useState<Partial<Activity>>({ date: todayKey(), intensidade: "moderada" });
  const treinos = useLiveQuery(() => db.activities.where("date").equals(todayKey()).toArray(), []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.tipo || !f.duracaoMin) return;
    await db.activities.add({ date: f.date ?? todayKey(), tipo: f.tipo, duracaoMin: f.duracaoMin, intensidade: f.intensidade ?? "moderada", kcal: f.kcal, createdAt: Date.now() });
    setF({ date: todayKey(), intensidade: "moderada" });
  }

  return (
    <Card title="Treino">
      <form onSubmit={submit} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Input placeholder="musculação, corrida…" value={f.tipo ?? ""} onChange={(e) => setF({ ...f, tipo: e.target.value })} required />
        <Input type="number" placeholder="min" value={f.duracaoMin ?? ""} onChange={(e) => setF({ ...f, duracaoMin: Number(e.target.value) || undefined })} required />
        <select className="rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm" value={f.intensidade} onChange={(e) => setF({ ...f, intensidade: e.target.value as Activity["intensidade"] })}>
          <option value="leve">leve</option>
          <option value="moderada">moderada</option>
          <option value="intensa">intensa</option>
        </select>
        <Button type="submit">Salvar</Button>
      </form>
      {treinos?.length ? (
        <p className="mt-2 text-xs text-brand-700">
          Hoje: {treinos.map((t) => `${t.tipo} ${t.duracaoMin} min`).join(", ")}. O saldo do dia usa o ajuste de treino.
        </p>
      ) : (
        <p className="mt-2 text-xs text-stone-500">Com treino registrado, a meta do dia recebe o ajuste dos Combinados.</p>
      )}
    </Card>
  );
}

function DiaForm() {
  const hoje = todayKey();
  const daily = useLiveQuery(() => db.daily.get(hoje), [hoje]);
  const [sono, setSono] = useState<number | undefined>();
  const [passos, setPassos] = useState("");
  const [erro, setErro] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = passos ? Number(passos.replace(/\D/g, "")) : undefined; // "10.000" = dez mil
    const invalido = sono !== undefined && !dentroDe(sono, [0, 24]);
    setErro(invalido);
    if (invalido || (sono === undefined && n === undefined)) return;
    await db.daily.put({
      ...daily,
      date: hoje,
      sonoHoras: sono ?? daily?.sonoHoras,
      passos: n ?? daily?.passos,
      updatedAt: Date.now(),
    });
    setSono(undefined);
    setPassos("");
  }

  return (
    <Card title="Sono e passos de hoje">
      <form onSubmit={submit} className="grid grid-cols-[1fr_1fr_auto] gap-2">
        <DecimalInput placeholder={daily?.sonoHoras != null ? `${daily.sonoHoras} h` : "horas de sono"} value={sono} onValue={setSono} />
        <Input inputMode="numeric" placeholder={daily?.passos != null ? `${daily.passos} passos` : "passos"} value={passos} onChange={(e) => setPassos(e.target.value)} />
        <Button type="submit" variant="ghost">
          Salvar
        </Button>
      </form>
      {erro && <p role="alert" className="mt-2 text-xs text-red-600">Sono deve ficar entre 0 e 24 horas.</p>}
    </Card>
  );
}

function ExameForm() {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Partial<LabResult>>({ date: todayKey() });
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.exame || f.valor == null) return;
    await db.labs.add({ date: f.date || todayKey(), exame: f.exame, valor: f.valor, unidade: f.unidade, referencia: f.referencia, createdAt: Date.now() });
    setF({ date: todayKey() });
    setOpen(false);
  }
  return (
    <Card title="Exames laboratoriais">
      <p className="text-sm text-stone-600">Envie a foto ou PDF do exame ao coach, ou registre manualmente.</p>
      <Button variant="ghost" className="mt-2" onClick={() => setOpen((v) => !v)}>
        {open ? "Fechar" : "Registrar exame"}
      </Button>
      {open && (
        <form onSubmit={submit} className="mt-3 grid grid-cols-2 gap-2">
          <Input placeholder="Exame (ex.: glicemia)" value={f.exame ?? ""} onChange={(e) => setF({ ...f, exame: e.target.value })} required />
          <DecimalInput placeholder="Valor" value={f.valor} onValue={(valor) => setF({ ...f, valor })} required />
          <Input placeholder="Unidade (mg/dL)" value={f.unidade ?? ""} onChange={(e) => setF({ ...f, unidade: e.target.value })} />
          <Input placeholder="Referência (70–99)" value={f.referencia ?? ""} onChange={(e) => setF({ ...f, referencia: e.target.value })} />
          <Input type="date" value={f.date ?? ""} max={todayKey()} onChange={(e) => setF({ ...f, date: e.target.value })} />
          <Button type="submit">Salvar</Button>
        </form>
      )}
    </Card>
  );
}

function Historico() {
  const medidas = useLiveQuery(async () => (await db.measurements.toArray()).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt).slice(0, 30), []);
  const bios = useLiveQuery(async () => (await db.bioimpedance.toArray()).sort((a, b) => b.date.localeCompare(a.date)), []);
  const labs = useLiveQuery(async () => (await db.labs.toArray()).sort((a, b) => b.date.localeCompare(a.date)), []);
  const treinos = useLiveQuery(async () => (await db.activities.toArray()).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20), []);

  return (
    <Card title="Histórico">
      <Section title="Medidas">
        {medidas?.map((m) => (
          <Row key={m.id} data={formatDateKey(m.date)} nome={MEDIDA_LABEL[m.tipo].replace(/ \(.*\)/, "")} right={`${num(m.valor)} ${m.tipo === "peso" ? "kg" : "cm"}`} onDelete={async () => {
            await db.measurements.delete(m.id!);
            await medidaRemovida(m);
          }} />
        ))}
      </Section>
      <Section title="Bioimpedância">
        {bios?.map((b) => (
          <Row
            key={b.id}
            data={formatDateKey(b.date)}
            nome={b.fonte || "Bioimpedância"}
            right={[b.gorduraPct != null ? `${num(b.gorduraPct)}%` : null, b.massaMagraKg != null ? `${num(b.massaMagraKg)} kg magra` : null, b.gorduraVisceral != null ? `visc ${num(b.gorduraVisceral)}` : null].filter(Boolean).join(" · ")}
            onDelete={() => db.bioimpedance.delete(b.id!)}
          />
        ))}
      </Section>
      <Section title="Treinos">
        {treinos?.map((t) => (
          <Row key={t.id} data={formatDateKey(t.date)} nome={t.tipo} right={`${t.duracaoMin} min · ${t.intensidade}`} onDelete={() => db.activities.delete(t.id!)} />
        ))}
      </Section>
      <Section title="Exames">
        {labs?.map((l) => (
          <Row key={l.id} data={`${formatDateKey(l.date)}${l.referencia ? ` · ref. ${l.referencia}` : ""}`} nome={l.exame} right={`${num(l.valor)}${l.unidade ? ` ${l.unidade}` : ""}`} onDelete={() => db.labs.delete(l.id!)} />
        ))}
      </Section>
    </Card>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const arr = Array.isArray(children) ? children : [children];
  if (!arr.length || arr.every((c) => !c)) return null;
  return (
    <div className="mb-3">
      <h3 className="mb-1 text-xs font-semibold text-stone-500 uppercase">{title}</h3>
      <ul className="divide-y divide-stone-100 text-sm">{children}</ul>
    </div>
  );
}

function Row({ data, nome, right, onDelete }: { data: string; nome: string; right: string; onDelete: () => unknown }) {
  return (
    <li className="flex items-center justify-between gap-2">
      <span className="min-w-0 py-1.5">
        <span className="block text-stone-700">{nome}</span>
        <span className="block text-xs text-stone-500">{data}</span>
      </span>
      <span className="flex shrink-0 items-center">
        <span className="text-right font-medium">{right}</span>
        <button onClick={() => confirm("Remover registro?") && onDelete()} className="btn-icone -mr-3 text-stone-500 hover:text-red-600" aria-label="Remover">
          <Trash2 size={14} />
        </button>
      </span>
    </li>
  );
}
