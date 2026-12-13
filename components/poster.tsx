/* eslint-disable @next/next/no-img-element -- screenshots e cenas vêm direto do CDN do IGDB/TMDB */
"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { motion, useMotionValue, useSpring, useTransform } from "motion/react";
import { CalendarClock, Download, HardDrive, Heart } from "lucide-react";
import type { CoverSize } from "@/lib/img";
import { accessFor, formatMinutes, KIND_META, scoreLabel } from "@/lib/kinds";
import type { LiteItem } from "@/lib/queries";
import { releaseState } from "@/lib/release";
import { useBacklog } from "./backlog-context";
import { Cover } from "./cover";
import { CardMenuButton, HOLD_CLASS, useMenuTrigger } from "./game-menu";
import { useHoldScrub } from "./hold-scrub";
import { KIND_ICONS } from "./kind-icon";

// Pôster interativo: inclina com o mouse (desktop), mostra nota e revela infos no hover.
// Com screenshots (jogos) ou cenas (filmes e séries): em vez de inclinar, o mouse passeia pelas imagens.
// Botão direito (ou segurar o dedo, no celular) abre o menu: prioridade, visto/zerado/lido, tirar do backlog.
export function Poster({
  item,
  morph = false,
  eager = false,
  size = "sm",
  href,
  showBadge = true,
  kindIcon = false,
  installed,
}: {
  item: LiteItem;
  morph?: boolean;
  eager?: boolean;
  size?: CoverSize;
  href?: string;
  showBadge?: boolean;
  /** Ícone do tipo no selo (listas que misturam filmes, jogos, livros…) */
  kindIcon?: boolean;
  /** Selo de instalado, ex.: "Switch · 4,6 GB" */
  installed?: string;
}) {
  const { myProviders } = useBacklog();
  const menuProps = useMenuTrigger();
  const shots = item.shots ?? [];
  const [shot, setShot] = useState<number | null>(null);
  const preloaded = useRef(false);
  const hold = useHoldScrub(shots, setShot);
  const mg = { kind: item.kind, igdbId: item.igdbId, tmdbId: item.tmdbId, title: item.title, coverUrl: item.coverUrl, itemId: item.id };
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const rx = useSpring(useTransform(my, [-0.5, 0.5], [7, -7]), { stiffness: 260, damping: 20 });
  const ry = useSpring(useTransform(mx, [-0.5, 0.5], [-9, 9]), { stiffness: 260, damping: 20 });
  const glare = useTransform(mx, (x) => `radial-gradient(circle at ${(x + 0.5) * 100}% 20%, rgb(255 255 255 / 0.16), transparent 55%)`);

  const release = releaseState(item);
  const fitgirlNew = item.kind === "game" && !!item.fitgirlNew && release?.kind !== "new";
  const hasFitgirl = item.kind === "game" && !!item.fitgirlUrl;
  const score = scoreLabel(item);
  const access = accessFor(item, myProviders);
  const length = item.kind === "book" ? (item.pages ? `${item.pages} pág.` : null) : formatMinutes(item.minutes, item.kind);

  return (
    <Link
      href={href ?? `/item/${item.id}`}
      className={`group relative block outline-none hover:z-10 ${HOLD_CLASS}`}
      aria-label={item.title}
      {...menuProps(mg)}
      {...hold}
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse" || !shots.length || preloaded.current) return;
        preloaded.current = true;
        for (const src of shots) new Image().src = src;
      }}
      onPointerMove={(e) => {
        if (e.pointerType !== "mouse") return;
        const r = e.currentTarget.getBoundingClientRect();
        if (shots.length) {
          setShot(Math.min(shots.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * shots.length))));
          return;
        }
        mx.set((e.clientX - r.left) / r.width - 0.5);
        my.set((e.clientY - r.top) / r.height - 0.5);
      }}
      onPointerLeave={() => {
        setShot(null);
        mx.set(0);
        my.set(0);
      }}
    >
      <motion.div
        // Sem preserve-3d: o cartão inclina como uma peça só (evita as camadas "brigarem" e piscarem).
        // Perspectiva dentro do próprio transform: com "perspective" no pai, o Firefox erra a origem
        // dentro das prateleiras com rolagem horizontal e o pôster "dá zoom" e pisca no hover.
        style={{ rotateX: rx, rotateY: ry, transformPerspective: 800 }}
        className={`relative rounded-2xl transition-[scale,box-shadow] duration-300 group-hover:scale-[1.04] group-hover:shadow-[0_18px_50px_rgb(0_0_0/0.6)] group-focus-visible:ring-2 group-focus-visible:ring-accent group-active:scale-[0.97] ${release?.kind === "new" ? "release-new" : fitgirlNew ? "fitgirl-new" : ""}`}
      >
        {/* Recorte por clip-path: com a inclinação, o Firefox deixa o overflow-hidden "vazar" nos cantos arredondados.
            Dentro da peça inclinada nada de backdrop-filter nem mix-blend: no Firefox isso faz piscar. */}
        <div className="relative overflow-hidden rounded-2xl [clip-path:inset(0_round_1rem)]">
          <div className={release?.kind === "soon" ? "grayscale-[0.55] brightness-[0.62] transition-[filter] duration-300 group-hover:grayscale-0 group-hover:brightness-100" : undefined}>
            <Cover item={item} size={size} eager={eager} morph={morph} rounded="rounded-2xl" />
          </div>
          {/* Ainda não lançado: faixa com a data no pé da capa */}
          {release?.kind === "soon" && shot == null && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-0.5 bg-gradient-to-t from-black/90 via-black/70 to-transparent px-2 pb-2.5 pt-8 text-center transition-opacity duration-300 group-hover:opacity-0">
              <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#ffd166]">
                <CalendarClock size={11} strokeWidth={2.6} /> Em breve
              </span>
              <span className="text-[15px] font-bold leading-tight tabular-nums text-white">{release.label}</span>
            </div>
          )}
          {/* Acabou de lançar: confete caindo + adesivo, até a pessoa abrir o item */}
          {release?.kind === "new" && shot == null && (
            <>
              <div className="release-confetti pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
                {Array.from({ length: 14 }, (_, i) => (
                  <i key={i} style={{ ["--i" as string]: i }} />
                ))}
              </div>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/75 to-transparent" />
              <span className="release-sticker pointer-events-none absolute inset-x-0 bottom-3 mx-auto flex w-max items-center gap-1.5 rounded-xl px-3 py-1.5 text-[13px] font-black uppercase tracking-wide text-black">
                <span className="text-[15px] leading-none">🎉</span> Lançou!
              </span>
            </>
          )}
          {/* Acabou de sair na FitGirl: destaque até a pessoa abrir o item */}
          {fitgirlNew && shot == null && (
            <>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/80 to-transparent" />
              <span className="fitgirl-sticker pointer-events-none absolute inset-x-0 bottom-3 mx-auto flex w-max items-center gap-1 rounded-xl px-2.5 py-1 text-[11.5px] font-black uppercase tracking-wide text-black">
                ⚡ Saiu na FitGirl!
              </span>
            </>
          )}
          {shot != null && (
            <>
              <img src={shots[shot]} alt="" className="absolute inset-0 h-full w-full object-cover" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/70 to-transparent" />
              <div className="pointer-events-none absolute inset-x-2 bottom-2 flex gap-1">
                {shots.map((_, i) => (
                  <span key={i} className={`h-[3px] flex-1 rounded-full transition-colors ${i === shot ? "bg-white" : "bg-white/30"}`} />
                ))}
              </div>
            </>
          )}

          {/* Reflexo que acompanha o mouse */}
          <motion.div className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100" style={{ background: glare }} />

          {showBadge && (score || kindIcon) && (
            <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold tabular-nums ring-1 ring-white/10">
              {kindIcon && <KindIcon kind={item.kind} />}
              {score && `★ ${score.value}`}
            </span>
          )}
          {item.pinned && (
            <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-danger/90 [@media(hover:none)]:right-3 [@media(hover:none)]:top-11">
              <Heart size={12} className="fill-white text-white" />
            </span>
          )}
          <CardMenuButton game={mg} />
          {installed && shot == null && (
            <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-success/90 px-2 py-0.5 text-[10.5px] font-semibold text-black group-hover:opacity-0">
              <HardDrive size={10} /> {installed}
            </span>
          )}
          {hasFitgirl && !fitgirlNew && release?.kind !== "new" && shot == null && (
            <span
              title="Disponível na FitGirl Repacks"
              aria-label="Disponível na FitGirl Repacks"
              className="pointer-events-none absolute bottom-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-emerald-400/95 text-black shadow-md ring-2 ring-black/45 group-hover:opacity-0"
            >
              <Download size={12} strokeWidth={2.7} />
            </span>
          )}
          {access.tier === "mine" && !release && !hasFitgirl && <span className="absolute bottom-2 right-2 h-2.5 w-2.5 rounded-full bg-success ring-2 ring-black/50 group-hover:opacity-0" />}

          {/* Infos no hover (desktop): degradê cobre o pôster inteiro; só o texto desliza */}
          <div className={`pointer-events-none absolute inset-0 hidden flex-col justify-end ${shot != null ? "opacity-0!" : ""} bg-[linear-gradient(to_top,rgb(0_0_0/0.96)_0%,rgb(0_0_0/0.82)_32%,rgb(0_0_0/0.35)_62%,transparent_85%)] p-3 opacity-0 transition-opacity duration-300 group-hover:opacity-100 [@media(hover:hover)]:flex`}>
            <div className="translate-y-2 transition-transform duration-300 group-hover:translate-y-0">
              <p className="text-[13px] font-semibold leading-tight line-clamp-2">{item.title}</p>
              <p className="mt-1 text-[11px] text-white/65">{[item.year, length].filter(Boolean).join(" · ")}</p>
              {item.kind !== "book" && access.tier !== "unknown" && (
                <p className={`mt-0.5 truncate text-[11px] font-medium ${access.tier === "mine" ? "text-success" : "text-white/80"}`}>{access.label}</p>
              )}
              {hasFitgirl && <p className="mt-0.5 truncate text-[11px] font-medium text-emerald-400">Disponível na FitGirl</p>}
            </div>
          </div>
        </div>
      </motion.div>
    </Link>
  );
}

function KindIcon({ kind }: { kind: LiteItem["kind"] }) {
  const Icon = KIND_ICONS[kind];
  return <Icon size={12} strokeWidth={2.4} className="-ml-0.5 text-white/90" aria-label={KIND_META[kind].label} />;
}
