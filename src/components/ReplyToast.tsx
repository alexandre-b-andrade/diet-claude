import { Link } from "react-router-dom";
import { MessageCircle, X } from "lucide-react";
import { dismissToast, useReplyToast } from "../lib/notify";

/** Banner acima da barra de abas quando uma resposta do coach fica pronta fora da conversa. */
export default function ReplyToast() {
  const t = useReplyToast();
  if (!t) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-30 flex justify-center px-4" role="status" aria-live="polite">
      <div className={`pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl border p-3 shadow-lg ${t.error ? "border-red-200 bg-red-50" : "border-brand-200 bg-white"}`}>
        <MessageCircle size={18} className={`mt-0.5 shrink-0 ${t.error ? "text-red-600" : "text-brand-700"}`} />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium text-stone-800">{t.error ? "A resposta do coach falhou" : "Resposta do coach pronta"}</p>
          <p className="truncate text-stone-600">{t.text}</p>
        </div>
        <Link to={`/chat/${t.convId}`} onClick={dismissToast} className="shrink-0 rounded-full bg-brand-700 px-3 py-1 text-xs font-medium text-white">
          Ver
        </Link>
        <button onClick={dismissToast} className="shrink-0 text-stone-500 hover:text-stone-700" aria-label="Fechar aviso">
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
