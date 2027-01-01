import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" }) {
  const base =
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition disabled:opacity-50 disabled:cursor-not-allowed";
  const styles = {
    primary: "bg-brand-700 text-white hover:bg-brand-800 active:bg-brand-800",
    ghost: "bg-stone-100 text-stone-800 hover:bg-stone-200",
    danger: "bg-red-50 text-red-700 hover:bg-red-100",
  }[variant];
  return <button className={`${base} ${styles} ${className}`} {...props} />;
}

export function Input({ className = "", ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100 ${className.includes("w-") ? "" : "w-full"} ${className}`}
      {...props}
    />
  );
}

/** Texto digitado → número; aceita vírgula ou ponto como separador decimal. */
const parseDecimal = (raw: string): number | undefined => (/\d/.test(raw) ? Number(raw.replace(",", ".")) : undefined);

/**
 * Campo para números com decimais. Guarda o texto como foi digitado: converter a cada tecla
 * apagaria a vírgula no meio da digitação e "22,5" viraria 225.
 */
export function DecimalInput({ value, onValue, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { value: number | undefined; onValue: (v: number | undefined) => void }) {
  const [raw, setRaw] = useState(value === undefined ? "" : String(value).replace(".", ","));
  // Valor trocado por fora (ex.: formulário limpo após salvar).
  const texto = parseDecimal(raw) === value ? raw : value === undefined ? "" : String(value).replace(".", ",");
  return (
    <Input
      inputMode="decimal"
      value={texto}
      onChange={(e) => {
        const t = e.target.value;
        if (!/^\d*[.,]?\d*$/.test(t)) return;
        setRaw(t);
        onValue(parseDecimal(t));
      }}
      {...props}
    />
  );
}

export function Card({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border p-4 shadow-sm ${/\bborder-\w+-\d/.test(className) ? "" : "border-stone-200"} ${/\bbg-/.test(className) ? "" : "bg-white"} ${className}`}>
      {title && <h2 className="mb-3 text-sm font-semibold text-stone-700">{title}</h2>}
      {children}
    </section>
  );
}

export function PageHeader({ title, action }: { title: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex items-center justify-between border-b border-stone-200 bg-white px-4 py-3">
      <h1 className="text-lg font-semibold">{title}</h1>
      {action}
    </header>
  );
}
