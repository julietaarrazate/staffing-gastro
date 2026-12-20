"use client";

import PaginaAviso from "@/components/PaginaAviso";
import { Button } from "@/components/ui";
import { useRecargaPorError } from "@/lib/use-recarga-por-error";

/**
 * Pantalla de error general de Next.js: lo que se ve cuando una pantalla se
 * rompe al dibujarse (en vez de quedar en blanco). Hermana de `not-found.tsx`:
 * misma `PaginaAviso`, con «Probar de nuevo» (`reset` vuelve a dibujar el
 * pedazo que falló) y la salida a inicio como link. Un solo ámbar: el botón.
 *
 * Si lo que falló es la carga del código de la pantalla (señal floja), o la
 * app quedó abierta de antes de un deploy, `reset` no alcanza: se recarga la
 * página sola una vez, y «Probar de nuevo» también recarga. Qué se recarga y
 * qué se manda a Sentry (sólo con DSN): `lib/use-recarga-por-error.ts`. El
 * mensaje técnico nunca se muestra a la persona.
 */
export default function ErrorGeneral({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const recargarAlProbar = useRecargaPorError(error);

  return (
    <PaginaAviso
      titulo="Algo salió mal"
      texto="Tuvimos un problema al mostrar esta pantalla. Probá de nuevo; si sigue igual, volvé al inicio."
      secundaria={{ label: "Ir al inicio", href: "/" }}
    >
      <Button fullWidth size="lg" onClick={recargarAlProbar ? () => window.location.reload() : reset}>
        Probar de nuevo
      </Button>
    </PaginaAviso>
  );
}
