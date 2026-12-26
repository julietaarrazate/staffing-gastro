"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Modal } from "@/components/ui";
import { emitLiveRefresh } from "@/lib/live-refresh";
import { hayAlgoSinEnviar } from "@/lib/sin-enviar";

/** El mensaje con el que `public/sw.js` le pide a la página que abra un aviso. */
export const ABRIR_AVISO = "abrir-aviso";

/** La pantalla de la que habla el aviso, si es de esta app. Un destino de otro
 *  origen no se abre desde acá: lo resuelve el service worker, como antes. */
export function destinoDelAviso(url: unknown, origen: string): string | null {
  if (typeof url !== "string" || url === "") return null;
  try {
    const destino = new URL(url, origen);
    if (destino.origin !== origen) return null;
    return `${destino.pathname}${destino.search}${destino.hash}`;
  } catch {
    return null;
  }
}

/**
 * Tocar un aviso del teléfono con la app abierta. Antes el service worker
 * recargaba la página (`client.navigate`) y se perdía lo que la persona estaba
 * escribiendo. Ahora le pide a la página que vaya sola, como cuando se toca un
 * aviso de la campanita (`openNotification` en `lib/avisos.tsx`): sin recargar,
 * y si el aviso habla de la pantalla en la que ya está, se pone al día.
 *
 * Con algo escrito sin enviar pregunta antes de salir (Julieta, 2026-12-26).
 */
export default function AvisoDelTelefono() {
  const router = useRouter();
  const [pendiente, setPendiente] = useState<string | null>(null);

  const abrir = useCallback(
    (destino: string) => {
      router.push(destino);
      if (destino.split(/[?#]/)[0] === window.location.pathname) emitLiveRefresh();
    },
    [router]
  );

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    function alRecibir(event: MessageEvent) {
      if (!event.data || event.data.type !== ABRIR_AVISO) return;
      const destino = destinoDelAviso(event.data.url, window.location.origin);
      // Se contesta siempre: sin respuesta, el service worker recarga la página.
      event.ports[0]?.postMessage({ ok: destino !== null });
      if (destino === null) return;
      const mismaPantalla = destino.split(/[?#]/)[0] === window.location.pathname;
      if (!mismaPantalla && hayAlgoSinEnviar()) {
        setPendiente(destino);
        return;
      }
      abrir(destino);
    }
    navigator.serviceWorker.addEventListener("message", alRecibir);
    return () => navigator.serviceWorker.removeEventListener("message", alRecibir);
  }, [abrir]);

  return (
    <Modal open={pendiente !== null} onClose={() => setPendiente(null)} title="Tenés algo escrito sin enviar">
      <p className="text-sm text-ink-soft">Si abrís el aviso ahora, lo que escribiste se pierde.</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="surface" size="sm" onClick={() => setPendiente(null)}>
          Quedarme acá
        </Button>
        {/* En negro y no en tomate: la pantalla de atrás ya tiene su acción
            en tomate (ADR-0039, una sola por pantalla). */}
        <Button
          size="sm"
          variant="surface"
          className="boton-hondo"
          onClick={() => {
            const destino = pendiente;
            setPendiente(null);
            if (destino) abrir(destino);
          }}
        >
          Abrir el aviso
        </Button>
      </div>
    </Modal>
  );
}
