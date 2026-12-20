"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { analiticaActiva, esDeAdmin, fijarAudiencia } from "@/lib/analitica";
import { GUEST_EMPLOYER_EMAIL, GUEST_WORKER_EMAIL } from "@/lib/worker-profile";

/**
 * Medición de uso (PostHog, ADR-0044): le dice a `lib/analitica.ts` a quién se
 * está midiendo. No dibuja nada, y sin `NEXT_PUBLIC_POSTHOG_KEY` no hace nada.
 *
 * - No se mide ni se graba a la admin, ni «Ver como» (la admin mirando la app
 *   como otra persona), ni nada bajo `/admin`: ahí se ven documentos y mails
 *   de otras personas.
 * - A quien tiene sesión se la identifica con el id interno de su cuenta y su
 *   rol. Nada más sale de acá: ni nombre, ni mail, ni teléfono.
 * - Las cuentas invitadas de la beta son compartidas: se miden sin identificar.
 * - Las cuentas de prueba (ADR-0049, las marca la admin) no se miden ni se
 *   graban: sus clics ensuciarían el embudo de la beta.
 * - Mientras la sesión se está leyendo no se sabe quién es: no se carga nada.
 */
export default function Analitica() {
  const { user, loading, reconnecting, impersonating } = useAuth();
  const pathname = usePathname();
  const id = user?.id ?? null;
  const rol = user?.role;
  const invitada = user?.email === GUEST_WORKER_EMAIL || user?.email === GUEST_EMPLOYER_EMAIL;
  const enAdmin = pathname ? esDeAdmin(pathname) : false;
  const dePrueba = user?.is_test_account === true;
  const excluida = rol === "admin" || impersonating !== null || enAdmin || dePrueba;

  useEffect(() => {
    if (!analiticaActiva()) return;
    // `reconnecting`: el servidor no contestó y todavía no se sabe si hay
    // sesión (una admin con el backend dormido se vería como «sin sesión»).
    if (excluida) {
      fijarAudiencia("excluida");
    } else if (loading || reconnecting) {
      fijarAudiencia("desconocida");
    } else {
      const identificable = id !== null && !invitada && (rol === "worker" || rol === "employer");
      fijarAudiencia("medible", identificable ? { id: String(id), rol } : null);
    }
  }, [loading, reconnecting, excluida, invitada, id, rol]);

  return null;
}
