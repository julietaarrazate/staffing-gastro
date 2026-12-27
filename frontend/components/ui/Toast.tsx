"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { AlertTriangleIcon, CheckCircleIcon } from "@/components/icons";
import { SESSION_EXPIRED_MESSAGE } from "@/lib/api";

type ToastTone = "success" | "error" | "info";
type ToastItem = { id: number; message: string; tone: ToastTone; alerta?: boolean };

const TONE_STYLES: Record<ToastTone, string> = {
  // `bg-toast`, no `bg-night`: en oscuro se invierte (ver globals.css).
  success: "bg-toast text-toast-ink",
  // El error usa la misma píldora que los demás (`toast` / `toast-ink`: más de 15 a 1
  // de letra en claro y de noche; la letra blanca o `on-brand` sobre rojo no
  // sirve en los dos temas: `on-brand` es tinta de día y da 3,2 sobre
  // `danger-strong`) y se distingue por el filete y el ícono en `danger`.
  error: "bg-toast text-toast-ink ring-2 ring-danger",
  info: "bg-toast text-toast-ink",
};

/** `durationMs`: cuánto queda a la vista (3,2 s si no se dice). Para un
 * error que la persona tiene que leer con calma y hacer algo afuera de la app
 * (activar la ubicación en el navegador), más. */
/** `alerta`: se anuncia de inmediato (`role="alert"`), para algo que falló
 * cuando la persona ya estaba en otra cosa. */
type ShowToast = (message: string, tone?: ToastTone, durationMs?: number, alerta?: boolean) => void;
const ToastContext = createContext<ShowToast | null>(null);

/**
 * Provider de toasts/snackbars. Envuelve la app una vez y se usa con
 * `useToast()` desde cualquier componente cliente.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(0);
  const reducedMotion = useReducedMotion();

  const show = useCallback<ShowToast>((message, tone = "success", durationMs = 3200, alerta) => {
    // La sesión venció a mitad de una acción: la pantalla manda el error del
    // pedido al aviso flotante, pero la app ya está yendo al ingreso, que lo
    // dice en su lugar. Sin esto se veían los dos, y el flotante tapaba el
    // título del ingreso (prueba en la app de G7).
    if (message === SESSION_EXPIRED_MESSAGE) return;
    const id = nextId.current++;
    setToasts((prev) => [...prev, { id, message, tone, alerta }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, durationMs);
  }, []);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {/* El aviso va ARRIBA en todos los anchos: debajo de la barra de arriba
          donde la hay (`--chrome-top`: 4rem + zona segura; el aviso arranca
          0,5rem más abajo) y, en el celular con sesión, que no tiene
          encabezado, pegado a la zona segura. Abajo caía sobre «Publicar turno»: en el celular (390 px) y
          también en escritorio con la ventana baja (~510-615 px de alto), donde
          el botón queda a media pantalla (U009).
          Tocar el aviso lo CIERRA y el toque no pasa a lo que tapa: arriba
          queda sobre el botón de la esquina del asistente («Cerrar» en el
          primer paso, que saca del asistente y pierde lo cargado) y sobre el
          interruptor de disponibilidad del inicio; dejar pasar el toque
          disparaba algo que no se ve. El contenedor sí deja pasar los toques
          (los huecos a los costados no tapan nada). Se va solo a los 3,2 s.
          z-[60] > Navbar (z-40). */}
      {/* role="status" + aria-live="polite": sin esto un toast (confirmación
          de acción, error de una mutación) es invisible para un usuario de
          lector de pantalla — no hay foco que mover a un elemento que
          aparece y desaparece solo, así que la única forma de que se entere
          es una región viva que el navegador anuncia sola. */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-[calc(var(--chrome-top)+0.5rem)] z-[60] flex flex-col items-center gap-2 px-4"
      >
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              role={t.alerta ? "alert" : undefined}
              initial={reducedMotion ? false : { opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              // La salida nunca es instantánea, tampoco con «reducir movimiento»
              // (un fundido no es movimiento): el aviso que se está yendo sigue
              // recibiendo el segundo toque de un doble toque, que si no caería
              // sobre el botón que tapaba («Cerrar» del asistente).
              exit={{
                opacity: 0,
                scale: reducedMotion ? 1 : 0.95,
                transition: reducedMotion ? { duration: 0.3 } : undefined,
              }}
              transition={reducedMotion ? { duration: 0 } : { type: "spring", stiffness: 400, damping: 30 }}
              onClick={() => dismiss(t.id)}
              className={`aviso-flotante pointer-events-auto flex min-h-[44px] max-w-full cursor-pointer items-center gap-2 px-4 py-3 text-sm font-semibold ${TONE_STYLES[t.tone]}`}
            >
              {/* Verde, no blanco: sobre la píldora negra el tilde en blanco
                  era un adorno más del texto. En color dice "salió bien" antes
                  de que se lea el mensaje, y es la misma regla del resto de las
                  superficies oscuras de la app — adentro de negro, el ícono
                  lleva su acento. */}
              {t.tone === "success" && <CheckCircleIcon size={18} className="text-success" />}
              {t.tone === "error" && <AlertTriangleIcon size={18} className="shrink-0 text-danger" />}
              {t.message}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast debe usarse dentro de ToastProvider");
  return ctx;
}
