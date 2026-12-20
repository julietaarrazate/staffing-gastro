"use client";

import { useEffect, useState } from "react";
import PaginaAviso from "@/components/PaginaAviso";
import { Button } from "@/components/ui";
import { esErrorDeCarga, hayVersionNuevaServida, puedeRecargarPorError } from "@/lib/recarga-por-error";

/**
 * Pantalla de error general de Next.js: lo que se ve cuando una pantalla se
 * rompe al dibujarse (en vez de quedar en blanco). Hermana de `not-found.tsx`:
 * misma `PaginaAviso`, con «Probar de nuevo» (`reset` vuelve a dibujar el
 * pedazo que falló) y la salida a inicio como link. Un solo ámbar: el botón.
 *
 * Si lo que falló es la carga del código de la pantalla (señal floja, o la
 * app abierta de antes de un deploy), `reset` no alcanza: se recarga la página
 * sola una vez, y «Probar de nuevo» también recarga (`lib/recarga-por-error`).
 *
 * El error se manda a Sentry sólo si hay DSN (igual que `lib/push.ts`); el
 * mensaje técnico nunca se muestra a la persona.
 */
export default function ErrorGeneral({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const deCarga = esErrorDeCarga(error);

  // Versión servida distinta de la del bundle: la app quedó abierta de antes de
  // un deploy y el error es de código viejo mezclado con nuevo. Recarga sola
  // (con freno anti-loop) y «Probar de nuevo» también recarga completo.
  const [versionNueva, setVersionNueva] = useState(false);

  useEffect(() => {
    if (deCarga && puedeRecargarPorError()) {
      window.location.reload();
      return;
    }
    let vivo = true;
    void hayVersionNuevaServida().then((nueva) => {
      if (!vivo || !nueva) return;
      setVersionNueva(true);
      if (puedeRecargarPorError()) window.location.reload();
    });
    return () => {
      vivo = false;
    };
  }, [deCarga]);

  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
    void import("@/lib/sentry-client")
      .then(({ captureException }) => captureException(error))
      .catch(() => {});
  }, [error]);

  return (
    <PaginaAviso
      titulo="Algo salió mal"
      texto="Tuvimos un problema al mostrar esta pantalla. Probá de nuevo; si sigue igual, volvé al inicio."
      secundaria={{ label: "Ir al inicio", href: "/" }}
    >
      <Button fullWidth size="lg" onClick={deCarga || versionNueva ? () => window.location.reload() : reset}>
        Probar de nuevo
      </Button>
    </PaginaAviso>
  );
}
