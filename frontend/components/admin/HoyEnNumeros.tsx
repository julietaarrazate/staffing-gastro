"use client";

// «Hoy en números» de la portada del panel (pedido de Julieta, 2026-12-19): lo
// que pasó en el día argentino en curso, para mirar de un vistazo si la app
// se mueve. Va debajo de lo urgente y de los pendientes, que siguen primero.
// Sin cuentas de prueba ni invitadas. «Cubiertos» = la persona confirmó. Las
// cuentas con el email sin confirmar son el total de hoy, no las de hoy.

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import type { AdminTodayNumbers } from "@/lib/types";
import { ErrorBanner } from "@/components/ui";
import { SectionLabel, StatCard, StatCardSkeleton } from "@/components/admin/AdminStats";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { CifrasPapel } from "@/components/admin/BloqueAdmin";
import { useEsCompu } from "@/lib/use-es-compu";

const FALLA = "No se pudieron cargar los números del día";

export default function HoyEnNumeros({ token }: { token: string | null }) {
  const [data, setData] = useState<AdminTodayNumbers | null>(null);
  const [error, setError] = useState<string | null>(null);
  const compu = useEsCompu();

  const load = useCallback(() => {
    if (!token) return;
    setData(null);
    setError(null);
    api
      .get<AdminTodayNumbers>("/admin/today-numbers", token)
      .then((d) => {
        // Una respuesta que no trae los números (un servidor viejo) no se dibuja.
        if (typeof d?.shifts_published === "number") setData(d);
        else setError(FALLA);
      })
      .catch((err) => setError(getErrorMessage(err, FALLA)));
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const variante = compu ? "rec" : undefined;
  const cajas = data ? (
    <>
      <StatCard
        variante={variante}
        label="Altas: trabajadores · comercios"
        value={`${data.signups_workers} · ${data.signups_companies}`}
      />
      <StatCard variante={variante} label="Turnos publicados" value={data.shifts_published} />
      <StatCard variante={variante} label="Turnos cubiertos (la persona confirmó)" value={data.shifts_covered} />
      <StatCard variante={variante} label="Postulaciones" value={data.applications} />
      <StatCard
        variante={variante}
        label="Cuentas con email sin confirmar (total)"
        value={data.unconfirmed_accounts}
      />
    </>
  ) : (
    Array.from({ length: 5 }, (_, i) => <StatCardSkeleton key={i} />)
  );
  // Celular y tablet: todas en una sola tarjeta, no cinco cajas.
  const filas = data
    ? ([
        ["Turnos publicados", data.shifts_published],
        ["Turnos cubiertos (la persona confirmó)", data.shifts_covered],
        ["Postulaciones", data.applications],
        ["Altas: trabajadores · comercios", `${data.signups_workers} · ${data.signups_companies}`],
        ["Cuentas con email sin confirmar (total)", data.unconfirmed_accounts],
      ] as const)
    : null;
  const nota = "El día argentino en curso, desde la medianoche. Sin cuentas de prueba ni invitadas.";

  if (compu) {
    return (
      <TarjetaAdmin titulo="Hoy en números" className="admin-c12 admin-hoy-numeros" testId="hoy-en-numeros">
        {error ? (
          <ErrorBanner message={error} onRetry={load} />
        ) : (
          <>
            <div className="rec-compu-grilla rec-compu-5">{cajas}</div>
            <p className="tabla-compu-nota">{nota}</p>
          </>
        )}
      </TarjetaAdmin>
    );
  }

  return (
    <div className="mt-8" data-testid="hoy-en-numeros">
      <SectionLabel>Hoy en números</SectionLabel>
      {error ? (
        <div className="mt-2">
          <ErrorBanner message={error} onRetry={load} />
        </div>
      ) : (
        <>
          <div className="mt-2">
            {filas ? (
              <CifrasPapel cifras={filas} />
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <StatCardSkeleton />
                <StatCardSkeleton />
              </div>
            )}
          </div>
          <p className="mt-1.5 px-1 text-xs text-ink-soft">{nota}</p>
        </>
      )}
    </div>
  );
}
