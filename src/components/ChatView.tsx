import { memo, useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import Md from "./Md";
import { Check, GripHorizontal, Loader2, Mic, MicOff, Paperclip, RotateCcw, Send, Square, X } from "lucide-react";
import { useSpeech } from "../hooks/useSpeech";
import { fileToAttachment, type Attachment } from "../lib/attachments";
import type { ChatMessage } from "../lib/db";
import type { StreamingState } from "../hooks/useCoachChat";
import { useT } from "../i18n";
import { fold } from "../lib/text";
import { getDraft, getDraftFiles, setDraft as saveDraft, setDraftFiles } from "../lib/drafts";

interface Props {
  messages: ChatMessage[] | undefined;
  streaming: StreamingState | null;
  error: string | null;
  onSend: (text: string, attachments: Attachment[]) => Promise<void>;
  onStop: () => void;
  /** Refaz a última resposta quando ela falhou. */
  onRetry?: () => void;
  /** Identifica o rascunho desta conversa. */
  draftKey: string;
  placeholder?: string;
  empty?: ReactNode;
  /** Conteúdo fixo acima do campo de texto (ex.: botão de revisar Combinados). */
  footer?: ReactNode;
  /** Mensagem a destacar e rolar até ela (resultado ativo da busca ou link vindo do painel). */
  highlightId?: number;
  /** Termo da busca na conversa atual: destaca todas as mensagens que o contêm. */
  searchTerm?: string;
}

/** Aparelho de toque (sem teclado físico como entrada principal). */
const TOQUE = matchMedia("(pointer: coarse)");
const MIN_H = 44;

let measureCanvas: HTMLCanvasElement | null = null;

/** Altura para o placeholder caber inteiro na largura atual do campo (mínimo de uma linha). */
function placeholderHeight(el: HTMLTextAreaElement): number {
  const text = el.placeholder;
  if (!text) return MIN_H;
  const cs = getComputedStyle(el);
  const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
  const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
  const width = el.clientWidth - (parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)) || el.getBoundingClientRect().width - padX;
  const lineH = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.6;
  measureCanvas ??= document.createElement("canvas");
  const ctx = measureCanvas.getContext("2d");
  if (!ctx || width <= 0) return MIN_H;
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  // Quebra por palavras, como o navegador faz.
  let lines = 1;
  let cur = 0;
  const space = ctx.measureText(" ").width;
  for (const w of text.split(/\s+/)) {
    const ww = ctx.measureText(w).width;
    if (cur > 0 && cur + space + ww > width) {
      lines++;
      cur = ww;
    } else cur += (cur > 0 ? space : 0) + ww;
  }
  return Math.max(MIN_H, Math.ceil(lines * lineH + padY));
}
const COMPOSER_KEY = "dietcoach.composerMax";

function loadComposerMax(): number {
  const v = Number(localStorage.getItem(COMPOSER_KEY));
  return Number.isFinite(v) && v >= 80 ? v : 160;
}

export default function ChatView({ messages, streaming, error, onSend, onStop, onRetry, draftKey, placeholder, empty, footer, highlightId, searchTerm }: Props) {
  const [draft, setDraft] = useState(() => getDraft(draftKey));
  const [attachments, setAttachments] = useState<Attachment[]>(() => getDraftFiles(draftKey));
  useEffect(() => saveDraft(draftKey, draft), [draftKey, draft]);
  useEffect(() => setDraftFiles(draftKey, attachments), [draftKey, attachments]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { t, lang } = useT();

  // Ditado por voz: o texto reconhecido entra no campo; o usuário revisa e envia.
  const baseRef = useRef("");
  const speech = useSpeech({
    lang: lang === "en" ? "en-US" : "pt-BR",
    onTranscript: (finalText, interim) => {
      const sep = baseRef.current && !baseRef.current.endsWith(" ") ? " " : "";
      setDraft(`${baseRef.current}${sep}${finalText}${interim ? (finalText ? " " : "") + interim : ""}`);
    },
  });
  function toggleMic() {
    if (speech.listening) {
      speech.stop();
    } else {
      baseRef.current = draft.trim();
      speech.start();
      setTimeout(() => textRef.current?.focus(), 0);
    }
  }

  // Altura máxima do campo (ajustável pelo divisor) e se o usuário fixou uma altura por arrasto.
  const [composerMax, setComposerMax] = useState<number>(loadComposerMax);
  const [pinnedHeight, setPinnedHeight] = useState<number | null>(null);
  const dragRef = useRef<{ startY: number; startH: number } | null>(null);

  /** Ajusta a altura do campo ao conteúdo, limitada ao máximo (ou à altura fixada pelo arrasto). */
  const fit = useCallback(
    (el: HTMLTextAreaElement | null, reset = false) => {
      if (!el) return;
      if (reset) {
        el.style.height = `${placeholderHeight(el)}px`;
        return;
      }
      if (pinnedHeight) {
        el.style.height = `${pinnedHeight}px`;
        return;
      }
      // Vazio: altura suficiente para mostrar o texto de ajuda inteiro.
      if (!el.value) {
        el.style.height = `${placeholderHeight(el)}px`;
        return;
      }
      el.style.height = "auto";
      const h = Math.max(MIN_H, Math.min(el.scrollHeight, composerMax));
      el.style.height = `${h}px`;
    },
    [composerMax, pinnedHeight],
  );

  useEffect(() => fit(textRef.current), [draft, fit, streaming, placeholder]);
  useEffect(() => {
    const el = textRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let lastW = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== lastW) {
        lastW = el.clientWidth;
        fit(el);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  // Acompanha o fim da conversa só enquanto o usuário está no fim: rolar para cima para reler
  // durante a resposta não pode puxar a tela de volta.
  const stick = useRef(!highlightId);
  function onScroll() {
    const el = listRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }
  const loaded = Boolean(messages?.length);
  useEffect(() => {
    if (!highlightId || !loaded) return;
    stick.current = false;
    const lista = listRef.current;
    const alvo = lista?.querySelector<HTMLElement>(`[data-mid="${highlightId}"]`);
    // Resposta maior que a tela: mostra o começo dela, e não o meio.
    if (lista && alvo) alvo.scrollIntoView({ block: alvo.offsetHeight > lista.clientHeight * 0.9 ? "start" : "center", behavior: "smooth" });
  }, [highlightId, loaded]);
  useEffect(() => {
    if (stick.current && !searchTerm) bottomRef.current?.scrollIntoView();
  }, [messages?.length, streaming?.text, streaming?.toolEvents.length, error, searchTerm]);

  // Última mensagem sem resposta (falha, interrupção ou app fechado no meio): oferece refazer.
  const ultima = messages?.filter((m) => !m.hidden).at(-1);
  const podeRefazer = Boolean(onRetry) && !streaming && ultima !== undefined && (ultima.role === "user" || Boolean(ultima.error));

  const term = searchTerm ? fold(searchTerm.trim()) : "";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (streaming) return;
    speech.cancel();
    stick.current = true;
    const text = draft;
    const files = attachments;
    setDraft("");
    setAttachments([]);
    // Volta ao tamanho mínimo depois de enviar.
    setPinnedHeight(null);
    fit(textRef.current, true);
    await onSend(text, files);
  }

  async function pickFiles(list: FileList | null) {
    if (!list) return;
    setAttachError(null);
    const next: Attachment[] = [];
    for (const f of Array.from(list)) {
      try {
        next.push(await fileToAttachment(f));
      } catch (err) {
        setAttachError((err as Error).message);
      }
    }
    setAttachments((a) => [...a, ...next]);
    if (fileRef.current) fileRef.current.value = "";
  }

  // Divisor arrastável entre a conversa e o campo de texto.
  function onDragStart(e: ReactPointerEvent<HTMLDivElement>) {
    const el = textRef.current;
    if (!el) return;
    dragRef.current = { startY: e.clientY, startH: el.getBoundingClientRect().height };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onDragMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    const el = textRef.current;
    if (!d || !el) return;
    const maxAllowed = Math.round(window.innerHeight * 0.6);
    const h = Math.max(MIN_H, Math.min(maxAllowed, d.startH + (d.startY - e.clientY)));
    el.style.height = `${h}px`;
    setPinnedHeight(h);
  }
  function onDragEnd(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    dragRef.current = null;
    e.currentTarget.releasePointerCapture(e.pointerId);
    const h = textRef.current?.getBoundingClientRect().height ?? composerMax;
    const next = Math.max(80, Math.round(h));
    setComposerMax(next);
    localStorage.setItem(COMPOSER_KEY, String(next));
    // Altura fixada só até o próximo envio; se o texto for menor, segue como máximo.
    if (h <= MIN_H + 2) setPinnedHeight(null);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={listRef} onScroll={onScroll} className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto max-w-2xl space-y-3">
          {!messages?.some((m) => !m.hidden) && !streaming && empty}
          {messages
            ?.filter((m) => !m.hidden)
            .map((m) => (
              <Bubble key={m.id} msg={m} highlighted={m.id === highlightId} hit={Boolean(term) && fold(m.content).includes(term)} term={searchTerm} />
            ))}
          {streaming && (
            <Bubble
              msg={{ conversationId: 0, role: "assistant", content: streaming.text || "…", toolEvents: streaming.toolEvents, createdAt: Date.now() }}
              live
            />
          )}
          {error && error !== ultima?.error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          {podeRefazer && (
            <button type="button" onClick={onRetry} className="flex items-center gap-2 rounded-xl bg-stone-100 px-4 py-2.5 text-sm font-medium text-stone-800 hover:bg-stone-200">
              <RotateCcw size={16} /> {t("chat.retry")}
            </button>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={t("chat.resize")}
        title={t("chat.resize")}
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
        className="flex shrink-0 cursor-row-resize touch-none items-center justify-center border-t border-stone-200 bg-white py-1 text-stone-300 select-none hover:text-stone-500"
      >
        <GripHorizontal size={18} />
      </div>

      <div className="bg-white px-4 pb-3">
        <div className="mx-auto max-w-2xl space-y-2">
          {footer}
          {streaming && (
            <p className="flex items-center gap-2 text-xs text-stone-500">
              <Loader2 size={14} className="animate-spin text-brand-700" />
              {streaming.text ? t("chat.writing") : t("chat.thinking")}
            </p>
          )}
          {speech.listening && (
            <p className="flex items-center gap-2 text-xs text-red-600">
              <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-red-600" /> {t("chat.listening")}
            </p>
          )}
          {speech.error && (
            <p className="text-xs text-red-600">{speech.error === "not-allowed" || speech.error === "service-not-allowed" ? t("chat.micDenied") : speech.error === "unsupported" ? t("chat.micUnsupported") : t("chat.micError", { e: speech.error })}</p>
          )}
          {(attachments.length > 0 || attachError) && (
            <div className="flex flex-wrap gap-2">
              {attachments.map((a, i) => (
                <span key={i} className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-3 py-1 text-xs">
                  {a.name}
                  <button type="button" onClick={() => setAttachments((l) => l.filter((_, j) => j !== i))} className="p-1" aria-label="Remover anexo">
                    <X size={12} />
                  </button>
                </span>
              ))}
              {attachError && <span className="text-xs text-red-600">{attachError}</span>}
            </div>
          )}
          <form onSubmit={submit} className="flex items-end gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*,application/pdf"
              multiple
              className="hidden"
              onChange={(e) => pickFiles(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="rounded-full p-3 text-stone-500 hover:bg-stone-100"
              aria-label={t("chat.attach")}
              disabled={Boolean(streaming)}
            >
              <Paperclip size={18} />
            </button>
            <textarea
              ref={textRef}
              value={draft}
              onChange={(e) => {
                // Quem edita à mão assume o texto: o ditado não pode sobrescrever a correção.
                speech.cancel();
                setDraft(e.target.value);
              }}
              onKeyDown={(e) => {
                // No teclado do celular, Enter quebra linha; o envio é pelo botão.
                if (e.key === "Enter" && !e.shiftKey && !TOQUE.matches) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              rows={1}
              enterKeyHint={TOQUE.matches ? "enter" : "send"}
              style={{ minHeight: MIN_H }}
              disabled={Boolean(streaming)}
              placeholder={streaming ? t("chat.wait") : (placeholder ?? "Escreva aqui…")}
              className="flex-1 resize-none overflow-y-auto rounded-2xl border border-stone-300 px-4 py-2.5 text-sm leading-relaxed outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100 disabled:bg-stone-50 disabled:text-stone-400"
            />
            {speech.supported && !streaming && (
              <button
                type="button"
                onClick={toggleMic}
                className={`rounded-full p-3 ${speech.listening ? "bg-red-600 text-white animate-pulse" : "text-stone-500 hover:bg-stone-100"}`}
                aria-label={speech.listening ? t("chat.micStop") : t("chat.mic")}
                aria-pressed={speech.listening}
              >
                {speech.listening ? <MicOff size={18} /> : <Mic size={18} />}
              </button>
            )}
            {streaming ? (
              <button type="button" onClick={onStop} className="rounded-full bg-stone-800 p-3 text-white" aria-label={t("chat.stop")}>
                <Square size={18} />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!draft.trim() && !attachments.length}
                className="rounded-full bg-brand-700 p-3 text-white disabled:opacity-40"
                aria-label={t("chat.send")}
              >
                <Send size={18} />
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}

/** Memorizado: durante o streaming só o balão em andamento é redesenhado, não a conversa inteira. */
const Bubble = memo(function Bubble({ msg, live = false, highlighted = false, hit = false, term }: { msg: ChatMessage; live?: boolean; highlighted?: boolean; hit?: boolean; term?: string }) {
  const mine = msg.role === "user";
  const { t } = useT();
  const thinkingLabel = t("chat.thinking");
  const ring = highlighted ? "ring-2 ring-amber-500 ring-offset-2" : hit ? "ring-2 ring-amber-200 ring-offset-1" : "";
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`} data-mid={msg.id} data-hit={hit || undefined}>
      <div
        className={`rounded-2xl py-2.5 text-sm leading-relaxed ${
          mine ? "max-w-[85%] bg-brand-700 px-4 text-white" : "w-full min-w-0 border border-stone-200 bg-white px-3 text-stone-900"
        } ${ring}`}
      >
        {mine ? (
          <>
            <p className="whitespace-pre-wrap">{hit && term ? <MarkText text={msg.content} term={term} /> : msg.content}</p>
            {msg.attachments?.length ? (
              <p className="mt-1 text-xs text-brand-100">Anexos: {msg.attachments.join(", ")}</p>
            ) : null}
          </>
        ) : (
          <>
            {msg.toolEvents?.length ? (
              <ul className="mb-2 space-y-0.5">
                {msg.toolEvents.map((tev, i) => (
                  <li key={i} className="flex items-start gap-1 text-xs text-brand-700">
                    <Check size={12} className="mt-0.5 shrink-0" /> <span>{tev.summary}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="md">
              <Md>{msg.content}</Md>
            </div>
            {live && !msg.content.trim() && (
              <span className="flex items-center gap-2 text-xs text-stone-500">
                <Loader2 size={14} className="animate-spin text-brand-700" /> {thinkingLabel}
              </span>
            )}
          </>
        )}
        {msg.error && <p className="mt-2 text-xs text-red-600">{msg.error}</p>}
      </div>
    </div>
  );
});

/** Destaca todas as ocorrências do termo (sem acento e sem caixa) em texto simples. */
function MarkText({ text, term }: { text: string; term: string }) {
  const n = fold(term.trim());
  const flat = fold(text);
  if (!n || flat.length !== text.length) return <>{text}</>;
  const parts: ReactNode[] = [];
  let i = 0;
  let from = 0;
  while ((i = flat.indexOf(n, from)) >= 0) {
    if (i > from) parts.push(text.slice(from, i));
    parts.push(
      <mark key={i} className="rounded bg-amber-300 px-0.5 text-black">
        {text.slice(i, i + n.length)}
      </mark>,
    );
    from = i + n.length;
  }
  if (from < text.length) parts.push(text.slice(from));
  return <>{parts}</>;
}
