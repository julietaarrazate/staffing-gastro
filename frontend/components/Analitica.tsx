"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { analiticaActiva, fijarAudiencia, medirPagina } from "@/lib/analitica";
import { GUEST_EMPLOYER_EMAIL, GUEST_WORKER_EMAIL } from "@/lib/worker-profile";

/**
 * Medición de uso anónima (PostHog, ADR-0044): le dice a `lib/analitica.ts` a
 * quién se puede medir y registra cada pantalla vista. No dibuja nada, y sin
 * `NEXT_PUBLIC_POSTHOG_KEY` no hace nada.
 *
 * No se mide a la admin, ni «Ver como» (la admin mirando la app como otra
 * persona), ni las cuentas invitadas de la beta, ni nada bajo `/admin` (eso
 * último lo corta `lib/analitica.ts`). Mientras la sesión se está leyendo no
 * se sabe quién es: no se manda nada.
 */
export default function Analitica() {
  const { user, loading, reconnecting, impersonating } = useAuth();
  const pathname = usePathname();
  const rol = user?.role;
  const invitada = user?.email === GUEST_WORKER_EMAIL || user?.email === GUEST_EMPLOYER_EMAIL;
  const excluida = rol === "admin" || impersonating !== null || invitada;

  useEffect(() => {
    if (!analiticaActiva()) return;
    // `reconnecting`: el servidor no contestó y todavía no se sabe si hay
    // sesión (una admin con el backend dormido se vería como «sin sesión»).
    const sinSaber = loading || reconnecting;
    fijarAudiencia(sinSaber ? "desconocida" : excluida ? "excluida" : "medible");
    if (sinSaber || excluida || !pathname) return;
    medirPagina(pathname, rol === "worker" || rol === "employer" ? rol : "sin_sesion");
  }, [loading, reconnecting, excluida, pathname, rol]);

  return null;
}
