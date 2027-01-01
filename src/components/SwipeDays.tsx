import { useRef, type ReactNode, type TouchEvent } from "react";

const MINIMO = 56;
/** Nas bordas da tela, arrastar é o gesto de voltar do próprio celular. */
const BORDA = 20;

/** Arrastar para a direita vai ao dia anterior; para a esquerda, ao seguinte. A rolagem vertical continua normal. */
export default function SwipeDays({ onPrev, onNext, children }: { onPrev: () => void; onNext?: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const gesto = useRef<{ x: number; y: number; dx: number; eixo?: "x" | "y" } | null>(null);

  const mover = (px: number) => {
    if (ref.current) ref.current.style.transform = px ? `translateX(${px}px)` : "";
  };
  const animar = (de: number, opacity = 1) => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    ref.current?.animate([{ transform: `translateX(${de}px)`, opacity }, { transform: "none", opacity: 1 }], { duration: 180, easing: "ease-out" });
  };
  const soltar = (valeu: boolean) => {
    const g = gesto.current;
    gesto.current = null;
    if (!g || g.eixo !== "x") return;
    mover(0);
    const ir = g.dx > 0 ? onPrev : onNext;
    if (valeu && ir && Math.abs(g.dx) >= MINIMO) {
      ir();
      animar(g.dx > 0 ? -120 : 120, 0);
    } else animar(onNext || g.dx > 0 ? g.dx : g.dx / 4);
  };

  function inicio(e: TouchEvent) {
    const p = e.touches[0];
    if (e.touches.length > 1) return soltar(false);
    if (p.clientX < BORDA || p.clientX > innerWidth - BORDA) return;
    gesto.current = { x: p.clientX, y: p.clientY, dx: 0 };
  }
  function movimento(e: TouchEvent) {
    const g = gesto.current;
    if (!g) return;
    const dx = e.touches[0].clientX - g.x;
    const dy = e.touches[0].clientY - g.y;
    if (!g.eixo && Math.max(Math.abs(dx), Math.abs(dy)) > 8) g.eixo = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    if (g.eixo !== "x") return;
    g.dx = dx;
    // Sem dia seguinte, o cartão resiste em vez de acompanhar o dedo.
    mover(onNext || dx > 0 ? dx : dx / 4);
  }

  return (
    <div ref={ref} style={{ touchAction: "pan-y" }} onTouchStart={inicio} onTouchMove={movimento} onTouchEnd={() => soltar(true)} onTouchCancel={() => soltar(false)}>
      {children}
    </div>
  );
}
