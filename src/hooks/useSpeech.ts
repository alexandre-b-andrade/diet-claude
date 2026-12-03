import { useCallback, useEffect, useRef, useState } from "react";

/** Tipagem mínima da Web Speech API (não está no lib.dom em todos os alvos). */
interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
}

function getCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  // Prefere o nome com prefixo: no Chrome são o mesmo objeto; no Safari só o prefixado existe.
  return w.webkitSpeechRecognition ?? w.SpeechRecognition ?? null;
}

export const speechSupported = typeof window !== "undefined" && getCtor() !== null;

interface Options {
  lang?: string;
  /** Texto final acumulado desde o início da escuta e o trecho provisório atual. */
  onTranscript: (finalText: string, interim: string) => void;
}

/** Ditado por voz com a Web Speech API do navegador (Chrome, Safari, Edge). */
export function useSpeech({ lang = "pt-BR", onTranscript }: Options) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const finalRef = useRef("");
  const cb = useRef(onTranscript);
  cb.current = onTranscript;
  const stoppedByUser = useRef(false);

  const stop = useCallback(() => {
    stoppedByUser.current = true;
    recRef.current?.stop();
  }, []);

  const start = useCallback(() => {
    const Ctor = getCtor();
    if (!Ctor) {
      setError("unsupported");
      return;
    }
    setError(null);
    finalRef.current = "";
    stoppedByUser.current = false;
    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (ev) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        const text = r[0]?.transcript ?? "";
        if (r.isFinal) finalRef.current += (finalRef.current && !finalRef.current.endsWith(" ") ? " " : "") + text.trim();
        else interim += text;
      }
      cb.current(finalRef.current, interim.trim());
    };
    rec.onerror = (ev) => {
      // "no-speech" e "aborted" não são erros para o usuário.
      if (ev.error === "no-speech" || ev.error === "aborted") return;
      setError(ev.error);
    };
    rec.onend = () => {
      setListening(false);
      recRef.current = null;
      cb.current(finalRef.current, "");
    };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [lang]);

  useEffect(() => () => recRef.current?.abort(), []);

  return { supported: speechSupported, listening, error, start, stop };
}
