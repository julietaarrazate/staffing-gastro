"use client";

import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "@/components/icons";
import { useEscapeLayer } from "@/lib/use-escape-layer";
import { useFocusTrap } from "@/lib/use-focus-trap";

/**
 * Capa del diálogo. Mientras se anima el cierre (`AnimatePresence` la
 * mantiene montada) sigue recibiendo los toques y se los TRAGA: con
 * `pointer-events: none` el toque atravesaría el hueco y activaría lo que hay
 * en la pantalla de atrás, en el mismo punto (un doble toque en «Confirmar»
 * tocaría otro botón). El velo de salida no cierra nada y el diálogo queda
 * `inert`: sin foco ni clics (el toque cae en el velo, que lo absorbe).
 */
function ModalLayer({
  onClose,
  reducedMotion,
  children,
}: {
  onClose: () => void;
  reducedMotion: boolean | null;
  children: ReactNode;
}) {
  const isPresent = useIsPresent();
  const layerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dialog = layerRef.current?.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog) dialog.inert = !isPresent;
  }, [isPresent]);
  return (
    <div ref={layerRef} className="estilo-suave ventana-suave fixed inset-0 z-[60] flex items-center justify-center p-5">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={reducedMotion ? { duration: 0 } : undefined}
        onClick={isPresent ? onClose : undefined}
        className="velo-suave absolute inset-0"
      />
      {children}
    </div>
  );
}

/**
 * Diálogo centrado con backdrop (para confirmaciones). Para acciones desde
 * abajo usar `Sheet`. Entra con un leve pop.
 *
 * Portado a `document.body` (mismo motivo que `Sheet.tsx`, ver su comentario
 * para el detalle completo): sin portal, un `Card` ancestro con `whileTap`
 * activo le rompe el *containing block* al `position: fixed` de acá, y los
 * botones de adentro dejan de recibir el click aunque se vean bien.
 */
export default function Modal({
  open,
  onClose,
  title,
  etiqueta,
  conCruz = false,
  ancha = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  /** El nombre del diálogo cuando el cartel trae su propio encabezado, sin `title`. */
  etiqueta?: string;
  /** Con la cruz de cerrar arriba a la derecha: para un cartel que se llena,
   *  no para una confirmación (ésa trae su «Volver»). */
  conCruz?: boolean;
  /** Más ancho (512 px), para un cartel con muchas opciones. */
  ancha?: boolean;
  children: ReactNode;
}) {
  const reducedMotion = useReducedMotion();
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);
  // Prioridad = z-index de la capa (z-[60]): Escape cierra sólo la de más arriba.
  useEscapeLayer(open, onClose, 60);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const content = (
    <AnimatePresence>
      {open && (
        // `z-[60]`, por encima del `z-50` de `Sheet`: ambos portan a
        // `document.body` (ver nota de arriba) y podían coexistir de verdad
        // — p. ej. el modal "¡Turno publicado!" y el sheet de activar
        // notificaciones push, que se disparaban con la misma acción de publicar
        // (hoy el pedido sale recién al cerrar la confirmación).
        // Antes del portal el orden salía bien de pura casualidad (el modal
        // vivía más profundo en el árbol que el sheet del prompt de push,
        // que envuelve toda la app desde el layout); con los dos en el mismo
        // contenedor hay que decidir la prioridad a mano: una confirmación
        // que el usuario tiene que resolver pesa más que un nudge dismisible.
        <ModalLayer onClose={onClose} reducedMotion={reducedMotion}>
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={title ?? etiqueta ?? "Diálogo"}
            initial={reducedMotion ? false : { opacity: 0, scale: 0.92, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: reducedMotion ? 1 : 0.96 }}
            transition={reducedMotion ? { duration: 0 } : { type: "spring", stiffness: 360, damping: 28 }}
            className={`dialogo-suave relative z-10 max-h-[85vh] w-full ${ancha ? "max-w-lg" : "max-w-sm"} overflow-y-auto overscroll-contain p-6`}
          >
            {/* Pegada arriba: con el cartel deslizado se sigue pudiendo cerrar. */}
            {conCruz && (
              <div className="sticky top-0 z-20 h-0">
                <button type="button" onClick={onClose} aria-label="Cerrar" className="cruz-suave absolute -right-3 -top-2.5">
                  <CloseIcon size={18} />
                </button>
              </div>
            )}
            {title && <h3 className={`text-xl font-extrabold leading-tight tracking-tight text-ink${conCruz ? " pr-10" : ""}`}>{title}</h3>}
            <div className={title ? "mt-2" : ""}>{children}</div>
          </motion.div>
        </ModalLayer>
      )}
    </AnimatePresence>
  );

  if (typeof document === "undefined") return null;
  return createPortal(content, document.body);
}
