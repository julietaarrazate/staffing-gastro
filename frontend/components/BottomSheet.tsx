"use client";

import { useState } from "react";

const PEEK_HEIGHT = 140;

/**
 * Bandeja deslizable que se superpone a un mapa a
 * pantalla completa. Se puede arrastrar el handle (o tocarlo) para expandir
 * entre un estado "peek" (asoma el resultado) y uno expandido (lista completa).
 * Con la dirección suave (ADR-0028) toma el borde redondo y la sombra de
 * `worker/MapSheet` (`.mapa-hoja`); las alturas y el arrastre son los de antes.
 */
export default function BottomSheet({
  header,
  children,
  abierta = false,
}: {
  header?: React.ReactNode;
  children: React.ReactNode;
  /** Arranca desplegada. Para cuando lo que trae no es una lista sino un aviso
   *  con algo que hacer: asomando 140 px no se llega a leer ni a tocar. Sólo
   *  cuenta al montarse; quien la usa la remonta (`key`) si eso cambia. */
  abierta?: boolean;
}) {
  const [expanded, setExpanded] = useState(abierta);
  const [dragging, setDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const [startY, setStartY] = useState(0);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    setDragging(true);
    setStartY(e.clientY);
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    setDragOffset(e.clientY - startY);
  }

  function onPointerUp() {
    if (!dragging) return;
    setDragging(false);
    if (Math.abs(dragOffset) < 6) {
      setExpanded((v) => !v);
    } else if (dragOffset < -40) {
      setExpanded(true);
    } else if (dragOffset > 40) {
      setExpanded(false);
    }
    setDragOffset(0);
  }

  const collapsedTransform = `calc(100% - ${PEEK_HEIGHT}px)`;
  const baseTransform = expanded ? "0px" : collapsedTransform;
  const transform = dragging ? `calc(${baseTransform} + ${dragOffset}px)` : baseTransform;

  return (
    <div
      className={`absolute inset-x-0 bottom-0 z-20 flex flex-col overflow-hidden mapa-hoja bg-card ${
        dragging ? "" : "transition-transform duration-200 ease-out"
      }`}
      // Tope de altura: 78dvh, o menos si la pantalla reserva arriba un cielo
      // con filtros (`--hoja-tope`, en px, lo mide el padre): arrastrada al
      // máximo la hoja queda debajo de ellos. Sin la variable, 78dvh como antes.
      // Con poco alto (celular de costado, teclado abierto) el cielo se comería
      // la hoja: ahí manda un piso de 260 px (o 78dvh si es menos), aunque tape
      // los filtros, para que la lista se pueda leer.
      style={{
        height: "max(min(78dvh, calc(100% - var(--hoja-tope, 0px))), min(78dvh, 260px))",
        transform: `translateY(${transform})`,
      }}
    >
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="flex shrink-0 cursor-grab touch-none flex-col items-center gap-2 pb-1 pt-2.5 active:cursor-grabbing"
      >
        <span className="h-1.5 w-10 rounded-full bg-line" />
      </div>
      {header}
      {/* `overscroll-behavior-y: contain` (además del fix en `html` de
          globals.css, docs/planning/PULIDO_ROADMAP.md fix 3): al llegar al tope/fondo
          de esta lista, el scroll no debe "escalar" al documento y disparar
          el pull-to-refresh nativo del navegador. */}
      <div className="flex-1 overflow-y-auto overscroll-y-contain px-4 pb-4">{children}</div>
    </div>
  );
}
