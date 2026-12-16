"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

// Fundo da pílula .glass já misturado com o fundo da página: o degradê da ponta precisa ser opaco para cobrir o texto
const FADE = "rgb(14 18 27)";

/**
 * Fileira de pílulas que rola na horizontal. A ponta que tem mais conteúdo some num degradê com uma seta (que rola ao tocar),
 * para ficar claro que existe mais coisa; o item ativo (aria-current) começa à vista.
 */
export function ScrollPills({ label, className = "", children }: { label: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 2;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
    };
    const active = el.querySelector<HTMLElement>('[aria-current="page"]');
    if (active && active.offsetLeft + active.offsetWidth > el.clientWidth) el.scrollLeft = active.offsetLeft - 40;
    update();
    el.addEventListener("scroll", update, { passive: true });
    // Tamanho da tela ou itens que mudam (outra plataforma tem outras fontes)
    const ro = new ResizeObserver(update);
    const watch = () => {
      ro.disconnect();
      ro.observe(el);
      for (const c of el.children) ro.observe(c);
      update();
    };
    watch();
    const mo = new MutationObserver(watch);
    mo.observe(el, { childList: true });
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  const nudge = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.6, behavior: "smooth" });
  const edge = (side: "left" | "right") => (
    <div
      className={`pointer-events-none absolute inset-y-0 flex w-14 items-center ${side === "left" ? "left-0 justify-start pl-1" : "right-0 justify-end pr-1"}`}
      style={{ background: `linear-gradient(to ${side === "left" ? "right" : "left"}, ${FADE} 45%, transparent)` }}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={side === "left" ? "Ver as anteriores" : "Ver mais"}
        onClick={() => nudge(side === "left" ? -1 : 1)}
        className="pointer-events-auto grid h-7 w-7 place-items-center rounded-full bg-white/12 text-white ring-1 ring-white/15 transition-colors hover:bg-white/20"
      >
        {side === "left" ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
      </button>
    </div>
  );

  return (
    <nav aria-label={label} className={`glass relative w-fit max-w-full overflow-hidden rounded-full ${className}`}>
      <div ref={ref} className="no-scrollbar flex items-center gap-1 overflow-x-auto p-1">
        {children}
      </div>
      {edges.left && edge("left")}
      {edges.right && edge("right")}
    </nav>
  );
}
