"use client";

import PaginaAviso from "@/components/PaginaAviso";
import { Button } from "@/components/ui";
import { recargarPagina, useRecargaPorError } from "@/lib/use-recarga-por-error";

/**
 * Pantalla de error general de Next.js: lo que se ve cuando una pantalla se
 * rompe al dibujarse (en vez de quedar en blanco). Hermana de `not-found.tsx`:
 * misma `PaginaAviso`, con «Probar de nuevo» y la salida a inicio como link.
 * Un solo ámbar: el botón.
 *
 * «Probar de nuevo» recarga la página entera (no usa el `reset` de Next, que
 * vuelve a dibujar con lo que ya está en memoria y, si eso es lo que falla, se
 * rompe igual). Si lo que falló es la carga del código de la pantalla (señal
 * floja), o la app quedó abierta de antes de un deploy, además se recarga sola
 * una vez. Qué se recarga y qué se manda a Sentry (sólo con DSN):
 * `lib/use-recarga-por-error.ts`. El mensaje técnico nunca se muestra a la persona.
 */
export default function ErrorGeneral({ error }: { error: Error & { digest?: string }; reset: () => void }) {
  useRecargaPorError(error);

  return (
    <PaginaAviso
      titulo="Algo salió mal"
      texto="Tuvimos un problema al mostrar esta pantalla. Probá de nuevo; si sigue igual, volvé al inicio."
      secundaria={{ label: "Ir al inicio", href: "/" }}
    >
      <Button fullWidth size="lg" onClick={recargarPagina}>
        Probar de nuevo
      </Button>
    </PaginaAviso>
  );
}
