"use client";

import { useEffect, useState } from "react";
import { esErrorDeCarga, hayVersionNuevaServida, puedeRecargarPorError } from "@/lib/recarga-por-error";

/**
 * Último recurso: errores del layout raíz (`app/layout.tsx`), donde `error.tsx`
 * no llega. Reemplaza al layout entero, así que lleva su propio `<html><body>`
 * y no depende de proveedores, tokens ni componentes de la app: estilos en
 * línea con colores que se leen en claro y en oscuro (`color-scheme`). Si no
 * llegó el código, recarga como `error.tsx` (`lib/recarga-por-error`).
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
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

  return (
    <html lang="es-AR">
      <body style={{ margin: 0, colorScheme: "light dark", fontFamily: "system-ui, sans-serif" }}>
        <main
          style={{
            minHeight: "100dvh",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 12,
            padding: 24,
            textAlign: "center",
          }}
        >
          <h1 style={{ margin: 0, fontSize: 24 }}>Algo salió mal</h1>
          <p style={{ margin: 0, maxWidth: 360, opacity: 0.75 }}>
            Tuvimos un problema al abrir la app. Probá de nuevo; si sigue igual, volvé en unos minutos.
          </p>
          <button
            type="button"
            onClick={deCarga || versionNueva ? () => window.location.reload() : reset}
            style={{
              marginTop: 8,
              minHeight: 48,
              padding: "0 24px",
              borderRadius: 14,
              border: 0,
              fontSize: 16,
              fontWeight: 700,
              background: "#b8321c",
              color: "#fff",
              cursor: "pointer",
            }}
          >
            Probar de nuevo
          </button>
        </main>
      </body>
    </html>
  );
}
