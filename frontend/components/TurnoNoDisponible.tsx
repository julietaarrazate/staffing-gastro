"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import PaginaAviso, { type SalidaDeAviso } from "@/components/PaginaAviso";
import { Skeleton } from "@/components/ui";

type Salidas = { principal: SalidaDeAviso; secundaria?: SalidaDeAviso };

// A dónde tiene sentido ir desde acá, según quién mira. «Ver otros turnos»
// sólo se le ofrece a quien puede verlos: el Inicio pide sesión de trabajador.
const SALIDAS: Record<string, Salidas> = {
  worker: {
    principal: { label: "Ver otros turnos", href: "/feed" },
    // Si se había postulado a este turno, ahí ve en qué quedó.
    secundaria: { label: "Ver mis turnos", href: "/my-shifts" },
  },
  employer: { principal: { label: "Ir a mi panel", href: "/shifts" } },
  admin: { principal: { label: "Ir al panel", href: "/admin" } },
};

// Quien llega por un link compartido casi siempre es un trabajador: mismo
// destino que «Postulate en Oído» en el turno abierto (`ShiftDetail`). Y
// «Ya tengo cuenta» para quien abrió el link en un navegador donde no entró.
const SIN_SESION: Salidas = {
  principal: { label: "Crear mi perfil gratis", href: "/register?rol=trabajador" },
  secundaria: { label: "Ya tengo cuenta", href: "/login" },
};

/**
 * `/turno/[id]` cuando el turno fue público y ya no está abierto: se tomó, el
 * comercio lo canceló, quedó sin cubrir o pasó la hora (la API contesta 410,
 * ver `lib/turno-publico.ts`). Antes ese link mostraba la página 404 de Next,
 * en inglés y sin salida, y es el caso más común de un link de WhatsApp que
 * se abre horas después.
 *
 * No muestra nada del turno: la API no lo manda, a propósito.
 */
// Desde `not-found.tsx` (del servidor) no llegan los params: sale de la dirección.
const idDeLaDireccion = () =>
  typeof window === "undefined" ? undefined : window.location.pathname.match(/^\/turno\/([^/]+)/)?.[1];

export default function TurnoNoDisponible({ id: idProp }: { id?: string }) {
  const { user, token, loading } = useAuth();
  const router = useRouter();
  // El link público de un turno cubierto no lo muestra, pero su dueño sí puede
  // verlo (`GET /shifts/{id}` es 404 para cualquier otro comercio): lo mandamos
  // a ese turno en su panel en vez de decirle que «ya no está disponible».
  // Del lado del cliente: la página pública es del servidor y no conoce la sesión.
  const [id, setId] = useState(idProp);
  useEffect(() => setId((actual) => actual ?? idDeLaDireccion() ?? ""), []);
  const esComercio = !loading && user?.role === "employer" && !!token;
  const [esDelDueno, setEsDelDueno] = useState<boolean | null>(null);
  useEffect(() => {
    if (!esComercio || !token || !id) return;
    let activo = true;
    api
      .get(`/shifts/${id}`, token)
      .then(() => {
        if (!activo) return;
        setEsDelDueno(true);
        router.replace(`/shifts/${id}/candidates`);
      })
      .catch(() => activo && setEsDelDueno(false));
    return () => {
      activo = false;
    };
  }, [esComercio, token, id, router]);
  // `id` sin resolver (viene de la dirección, tras montar) cuenta como esperando: sin parpadeo.
  const esperando = loading || (esComercio && (id === undefined || (id !== "" && esDelDueno !== false)));
  const salidas = user ? (SALIDAS[user.role] ?? SALIDAS.worker) : SIN_SESION;

  return (
    <PaginaAviso
      titulo="Este turno ya no está disponible"
      texto="Ya se cubrió o el comercio lo dio de baja."
      {...(esperando ? {} : salidas)}
    >
      {/* La sesión se lee en el navegador: hasta saberlo no se muestra una
          salida que después cambie por otra (mismo criterio que la acción de
          `ShiftDetail`). */}
      {esperando && <Skeleton className="h-14 w-full rounded-[var(--radius-btn)]" />}
    </PaginaAviso>
  );
}
