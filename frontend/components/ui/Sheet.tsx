"use client";

import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "@/components/icons";
import { useEscapeLayer } from "@/lib/use-escape-layer";
import { useFocusTrap } from "@/lib/use-focus-trap";

const RESORTE = { type: "spring", stiffness: 320, damping: 32 } as const;

/**
 * Bottom sheet modal del Design System: backdrop con fade, panel que sube
 * desde abajo y se puede arrastrar hacia abajo para cerrar. Estilo app.
 *
 * Cierre: además del backdrop y el drag (naturales en mobile), tiene un botón
 * X visible y responde a Escape — en desktop nadie arrastra un sheet y "tocá
 * el fondo para cerrar" no es descubrible, así que sin un cierre explícito
 * parecía trabado (bug reportado por Julieta, panel del comercio 2026-08-07).
 *
 * Causa raíz real (tercera vuelta del mismo bug, Julieta 2026-08-07 y
 * 2026-08-08, reproducido de punta a punta con Playwright `.tap()` en un
 * dispositivo emulado): el `fixed inset-0` de acá **no estaba portado a
 * `document.body`** — como cualquier componente de React, se renderiza
 * anidado donde se lo use. `Card` (`components/ui/Card.tsx`) usa
 * `whileTap={{ scale: 0.985 }}`: cuando un `Sheet` se abre desde DENTRO de
 * un `Card` (p. ej. "Más acciones" en una `ShiftCard`), ese ancestro con
 * transform activo le rompe el *containing block* al `position: fixed` —
 * en vez de cubrir el viewport entero, el wrapper del sheet quedaba
 * confinado a la caja del `Card`. Visualmente el panel se seguía viendo
 * bien (el `flex flex-col justify-end` lo empuja hacia abajo igual), pero
 * el punto real donde el navegador hace hit-test para el click ya no
 * coincidía con dónde el ojo lo ve — el toque le llegaba a lo que hay
 * DETRÁS. `createPortal` a `document.body` saca el sheet de cualquier
 * ancestro que pueda romperle el posicionamiento, sea cual sea (no sólo
 * `Card`) — la fix correcta para cualquier overlay `fixed`, no un parche
 * puntual.
 *
 * El arrastre usa Pointer Events nativos + `useMotionValue` (no el prop
 * `drag` de Framer Motion): iniciarlo únicamente desde la manija (nunca
 * desde la X ni el contenido) evita cualquier ambigüedad de qué elemento
 * captura el puntero.
 */
export default function Sheet({
  open,
  onClose,
  title,
  etiqueta,
  sigueAlTeclado = false,
  cruz = true,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  /** El nombre del diálogo cuando la hoja trae su propio encabezado, sin `title`. */
  etiqueta?: string;
  /** Para hojas donde se escribe: sube la hoja por encima del teclado del teléfono. */
  sigueAlTeclado?: boolean;
  /** Sin la cruz de la cabecera: la trae el contenido (un bloque con su título). */
  cruz?: boolean;
  children: ReactNode;
}) {
  const reducedMotion = useReducedMotion();
  const y = useMotionValue(0);
  const dragState = useRef<{ startY: number; startClientY: number } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);
  // Prioridad = z-index de la capa (z-50): Escape cierra sólo la de más arriba.
  useEscapeLayer(open, onClose, 50);

  useEffect(() => {
    if (!open) return;
    // Acá no se toca `y`: al montarse, `initial` ya la deja abajo, también después
    // de cerrar arrastrando. Con un `y.set(0)` la hoja se veía un instante en su
    // lugar antes de subir.
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // El teclado del teléfono achica sólo lo que se ve (`visualViewport`), no la
  // página: sin esto tapa el pie de la hoja y el campo que se está escribiendo.
  // La hoja se recoloca cuando lo visible cambia de tamaño o se corre (`scroll`:
  // iOS a veces sólo mueve `offsetTop`); el campo se trae a la vista sólo al
  // cambiar de tamaño, para no pelear con el desplazamiento de la persona.
  useEffect(() => {
    const vista = window.visualViewport;
    if (!open || !sigueAlTeclado || !vista) return;
    let cuadro = 0;
    let cambioElTamano = false;
    function acomodar() {
      cuadro = 0;
      const mostrarElCampo = cambioElTamano;
      cambioElTamano = false;
      const panel = dialogRef.current;
      const capa = panel?.parentElement;
      // Agrandada con dos dedos, lo que se ve es menos a propósito: no se toca.
      if (!panel || !capa || !vista || vista.scale > 1.01) return;
      const tapado = Math.max(0, window.innerHeight - vista.height - vista.offsetTop);
      capa.style.bottom = tapado ? `${tapado}px` : "";
      panel.style.maxHeight = tapado ? `${Math.round(vista.height * 0.94)}px` : "";
      const activo = document.activeElement;
      if (!mostrarElCampo || !tapado || !(activo instanceof HTMLElement) || !panel.contains(activo)) return;
      // Sólo si quedó fuera de la vista o algo lo tapa (el pie fijo, el borde).
      const caja = activo.getBoundingClientRect();
      const enElCentro = document.elementFromPoint(caja.x + caja.width / 2, caja.y + caja.height / 2);
      const seVe = caja.top >= 0 && caja.bottom <= window.innerHeight - tapado && (enElCentro === activo || activo.contains(enElCentro));
      if (!seVe) activo.scrollIntoView({ block: "center" });
    }
    function alCorrerse() {
      cuadro ||= requestAnimationFrame(acomodar);
    }
    function alCambiarDeTamano() {
      cambioElTamano = true;
      alCorrerse();
    }
    vista.addEventListener("resize", alCambiarDeTamano);
    vista.addEventListener("scroll", alCorrerse);
    return () => {
      vista.removeEventListener("resize", alCambiarDeTamano);
      vista.removeEventListener("scroll", alCorrerse);
      cancelAnimationFrame(cuadro);
    };
  }, [open, sigueAlTeclado]);

  function handlePointerDown(e: React.PointerEvent) {
    (e.target as Element).setPointerCapture(e.pointerId);
    dragState.current = { startY: y.get(), startClientY: e.clientY };
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (!dragState.current) return;
    const offset = e.clientY - dragState.current.startClientY;
    // Elástico hacia arriba (no se puede levantar el sheet más allá de su
    // posición de reposo), libre hacia abajo — mismo criterio visual que
    // antes con `dragElastic={{ top: 0, bottom: 0.6 }}`.
    y.set(offset < 0 ? offset * 0.15 : offset);
  }

  function handlePointerUp() {
    if (!dragState.current) return;
    dragState.current = null;
    const offset = y.get();
    if (offset > 120) {
      onClose();
      return;
    }
    animate(y, 0, RESORTE);
  }

  const content = (
    <AnimatePresence>
      {open && (
        // `estilo-suave` en la propia capa: se dibuja en un portal, fuera de la
        // raíz de la pantalla, y la piel suave (ADR-0028) no puede depender de
        // que la pantalla de atrás la lleve (Administración todavía no).
        <div className="estilo-suave ventana-suave fixed inset-0 z-50 flex flex-col justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={reducedMotion ? { duration: 0 } : undefined}
            onClick={onClose}
            className="velo-suave absolute inset-0"
          />
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={title ?? etiqueta ?? "Acciones"}
            initial={{ y: "100%" }}
            // Sube desde quieta: sin `velocity: 0` heredaba un impulso de `y` y se
            // pasaba 43 px antes de acomodarse, el alto de una opción. Un toque
            // rápido en «Cancelar turno» caía en «Duplicar turno».
            animate={{ y: 0, transition: reducedMotion ? { duration: 0 } : { ...RESORTE, velocity: 0 } }}
            exit={{ y: "100%" }}
            transition={reducedMotion ? { duration: 0 } : RESORTE}
            style={{ y }}
            className="hoja-flotante relative z-10 max-h-[88dvh] overflow-y-auto overscroll-contain pb-[max(env(safe-area-inset-bottom),1.25rem)]"
          >
            <div className="hoja-flotante-cabeza sticky top-0 z-10 flex flex-col items-center gap-2 pb-2 pt-3">
              {/* El arrastre sólo arranca acá (la manija), nunca en la X ni
                  en el título — evita cualquier ambigüedad de a qué elemento
                  capturarle el puntero (ver nota de arriba del componente). */}
              <div
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="flex w-full touch-none justify-center py-1"
              >
                <span className="manija-suave" />
              </div>
              {title && <h3 className="px-[min(3.5rem,18vw)] text-center text-lg font-extrabold leading-tight text-ink">{title}</h3>}
              {cruz && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Cerrar"
                  className="cruz-suave absolute right-3 top-1.5"
                >
                  <CloseIcon size={18} />
                </button>
              )}
            </div>
            <div className="px-5">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  // `document` no existe en SSR; para entonces `open` es siempre false en el
  // primer render de cualquier pantalla real, así que no hay contenido que
  // portar todavía y este guard nunca esconde nada visible.
  if (typeof document === "undefined") return null;
  return createPortal(content, document.body);
}
