"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { motion, useAnimationControls, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { Shift } from "@/lib/types";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import { Button } from "@/components/ui";
import { textoPostularse, useConfirmarPuedoIr } from "@/components/worker/ConfirmarPuedoIr";
import { MOTION_UI } from "@/lib/motion";
import { useTapGuard } from "@/lib/use-tap-guard";

type Direction = 1 | -1;

/** Cuánto puede moverse el dedo (o el mouse) para que siga siendo un toque. */
export const TAP_SLOP_PX = 8;

/** `true` si entre apoyar y soltar hubo un arrastre y no un toque. */
export function huboArrastre(
  start: { x: number; y: number } | null,
  end: { x: number; y: number },
  slop = TAP_SLOP_PX,
): boolean {
  if (!start) return false;
  return Math.hypot(end.x - start.x, end.y - start.y) > slop;
}

/**
 * Mazo de "Descubrir rápido": deslizar RECORRE, postularse es un botón.
 *
 * Antes el gesto decidía (derecha = postularse, izquierda = descartar), así
 * que no había forma de mirar varios turnos y elegir: el primer swipe ya te
 * comprometía o te sacaba el turno para siempre (Julieta, 2026-09-26: "no
 * podés seguir viendo los demás y elegir cuál querés verdaderamente"). Ahora
 * funciona como un carrusel: deslizar a la izquierda muestra el siguiente, a
 * la derecha vuelve al anterior, y nada se pierde. Postularse es la única
 * acción que compromete, y es explícita ("Postularme", debajo de la tarjeta).
 * No hay "descartar": el que no te sirve, lo pasás de largo.
 *
 * Tocar la tarjeta (sin arrastrar) abre el detalle del turno. Un arrastre de
 * más de `TAP_SLOP_PX` NUNCA cuenta como toque, aunque no llegue al umbral de
 * swipe: la tarjeta vuelve a su lugar y no se abre nada (U069: deslizar abría
 * el detalle en vez de pasar a la siguiente). Las flechas y el teclado
 * (← →) hacen lo mismo que el gesto, y un botón sólo para teclado y lector
 * de pantalla abre el detalle, así el mazo se usa sin puntero.
 */
export default function SwipeDeck({
  shifts,
  onApply,
  renderCard,
  empty,
  onOpen,
}: {
  shifts: Shift[];
  /**
   * Devuelve `true` cuando la postulación quedó procesada y `false` cuando
   * falló: en ese caso la carta vuelve al mazo, en el lugar donde estaba,
   * para que el usuario pueda reintentar en vez de perderla.
   */
  onApply: (shift: Shift) => Promise<boolean>;
  renderCard: (shift: Shift) => ReactNode;
  empty: ReactNode;
  /** Tocar la tarjeta (sin arrastrar) abre el detalle del turno. */
  onOpen?: (shift: Shift) => void;
}) {
  // Mazo local para sacar la carta postulada de forma OPTIMISTA, sin esperar
  // la respuesta de red (contra un backend lento eso congelaba el mazo).
  const [deck, setDeck] = useState(shifts);
  const [index, setIndex] = useState(0);
  // `busy` sólo cubre las animaciones (~0.2s), no la red.
  const [busy, setBusy] = useState(false);
  // «Postularme» pasa por la guarda: al terminar la animación la carta
  // siguiente ya está bajo el dedo, y un segundo toque (el que venía para la
  // anterior) la postularía sin que nadie la eligiera. Un `busy` de ~0.3s no
  // alcanza: el segundo toque llega a los 500–700 ms.
  const tapGuard = useTapGuard();
  const { confirmar, dialogo } = useConfirmarPuedoIr();

  useEffect(() => {
    setDeck(shifts);
    setIndex(0);
  }, [shifts]);

  // Dónde se apoyó el puntero y si la tarjeta llegó a arrastrarse: el toque
  // sólo abre el detalle si no hubo ninguna de las dos cosas.
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);

  const x = useMotionValue(0);
  const rotate = useTransform(x, [-220, 0, 220], [-8, 0, 8]);
  const controls = useAnimationControls();
  const reducedMotion = useReducedMotion();

  const safeIndex = Math.min(index, Math.max(deck.length - 1, 0));
  const current = deck[safeIndex];
  const upcoming = deck[safeIndex + 1];
  const hasPrev = safeIndex > 0;
  const hasNext = safeIndex < deck.length - 1;

  /** Saca la carta hacia un lado y trae la otra desde el lado opuesto. */
  async function slide(dir: Direction, change: () => void) {
    setBusy(true);
    const transition = reducedMotion ? { duration: 0 } : MOTION_UI;
    await controls.start({ x: -dir * 420, opacity: 0, transition });
    change();
    x.set(dir * 420);
    controls.set({ x: dir * 420, opacity: 0 });
    await controls.start({ x: 0, opacity: 1, transition });
    setBusy(false);
  }

  function go(dir: Direction) {
    if (busy) return;
    if (dir === 1 && !hasNext) return;
    if (dir === -1 && !hasPrev) return;
    void slide(dir, () => setIndex(safeIndex + dir));
  }

  async function apply() {
    if (busy || !current || tapGuard.locked) return;
    const shift = current;
    // Carril urgente: «Puedo ir ya» pregunta antes de que la carta se vaya.
    if (!(await confirmar(shift))) return;
    void tapGuard.run(() => applyCurrent(shift));
  }

  async function applyCurrent(shift: Shift) {
    const at = deck.findIndex((s) => s.id === shift.id);
    setBusy(true);
    const transition = reducedMotion ? { duration: 0 } : MOTION_UI;
    // La carta postulada sube y se va: es otro gesto que "pasar de largo",
    // para que se note que ésta sí quedó enviada.
    await controls.start({ y: -60, scale: 0.96, opacity: 0, transition });
    setDeck((d) => d.filter((s) => s.id !== shift.id));
    // El índice queda donde estaba: ahora apunta al turno siguiente. Si era
    // el último, `safeIndex` lo acomoda al anterior.
    x.set(0);
    controls.set({ x: 0, y: 0, scale: 1, opacity: 1 });
    setBusy(false);
    // La red corre en segundo plano. Si falla, la carta vuelve a su lugar —
    // `onApply` ya mostró el error y conserva la Idempotency-Key, así que el
    // reintento es el mismo intento para el backend.
    void onApply(shift).then((ok) => {
      if (ok) return;
      setDeck((d) => (d.some((s) => s.id === shift.id) ? d : [...d.slice(0, at), shift, ...d.slice(at)]));
      setIndex(at);
    });
  }

  // useLayoutEffect y no useEffect: el listener se vuelve a registrar con cada
  // render (`go` cierra sobre `busy`). Un efecto pasivo corre DESPUÉS de pintar,
  // así que entre que el botón «Turno siguiente» se habilitaba y se registraba
  // el listener nuevo, una flecha del teclado llegaba al listener viejo (con
  // `busy` en true) y se perdía: el e2e quedaba en «2 de 3» con la máquina
  // cargada. El layout effect corre en el mismo commit que habilita el botón.
  useLayoutEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!current) return <>{empty}</>;

  const navButton =
    "flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-card text-ink ring-1 ring-line transition active:scale-95 disabled:opacity-35";

  return (
    <div className="flex h-full flex-col">
      <div className="relative flex-1 select-none">
        {upcoming && (
          <div
            aria-hidden
            className="absolute inset-0 scale-[0.94] opacity-80"
            style={{ transformOrigin: "bottom" }}
          >
            {renderCard(upcoming)}
          </div>
        )}

        {/* Sin `key` por turno a propósito: la misma carta animada cambia de
            contenido. Con una `key`, el cambio de turno la remontaba en medio
            de `slide` y la animación de entrada nunca resolvía (el mazo
            quedaba trabado en `busy`). */}
        <motion.div
          data-testid="swipe-deck-card"
          className="absolute inset-0 cursor-grab touch-pan-y active:cursor-grabbing"
          style={{ x, rotate }}
          drag="x"
          dragSnapToOrigin
          // En los bordes del mazo la carta se resiste: no hay nada del otro lado.
          dragElastic={{ left: hasNext ? 0.6 : 0.15, right: hasPrev ? 0.6 : 0.15 }}
          animate={controls}
          onPointerDownCapture={(e) => {
            // Un segundo dedo no reinicia el gesto en curso. Se mide en
            // coordenadas de PÁGINA, igual que `info.point` de motion: con
            // la pantalla scrolleada, clientX/Y daría un "arrastre" falso.
            if (!e.isPrimary) return;
            downAt.current = { x: e.pageX, y: e.pageY };
            dragged.current = false;
          }}
          onDragStart={() => {
            dragged.current = true;
          }}
          onTap={(e, info) => {
            const arrastro = dragged.current || huboArrastre(downAt.current, info.point);
            downAt.current = null;
            dragged.current = false;
            if (arrastro) return;
            if (!busy && !tapGuard.locked) onOpen?.(current);
          }}
          onDragEnd={(_, info) => {
            if (info.offset.x < -100 || info.velocity.x < -600) go(1);
            else if (info.offset.x > 100 || info.velocity.x > 600) go(-1);
          }}
        >
          {renderCard(current)}
        </motion.div>

        {/* Para teclado y lector de pantalla: la tarjeta es un gesto, esto es
            el camino sin puntero al detalle. Invisible hasta recibir foco. */}
        {onOpen && (
          <button
            type="button"
            onClick={() => onOpen(current)}
            className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:left-1/2 focus-visible:top-2 focus-visible:z-20 focus-visible:-translate-x-1/2 focus-visible:rounded-full focus-visible:bg-card focus-visible:px-4 focus-visible:py-2 focus-visible:text-caption focus-visible:font-semibold focus-visible:text-ink"
          >
            Ver el detalle del turno
          </button>
        )}
      </div>

      <div className="mt-3 flex items-center gap-3">
        <button type="button" aria-label="Turno anterior" onClick={() => go(-1)} disabled={!hasPrev || busy} className={navButton}>
          <ChevronLeftIcon size={20} />
        </button>
        <Button fullWidth onClick={apply} disabled={busy || tapGuard.locked}>
          {current ? textoPostularse(current) : "Postularme"}
        </Button>
        <button type="button" aria-label="Turno siguiente" onClick={() => go(1)} disabled={!hasNext || busy} className={navButton}>
          <ChevronRightIcon size={20} />
        </button>
      </div>
      <p aria-live="polite" data-testid="swipe-deck-position" className="mt-2 text-center font-mono text-caption text-ink-mute">
        {safeIndex + 1} de {deck.length}
      </p>
      {dialogo}
    </div>
  );
}
