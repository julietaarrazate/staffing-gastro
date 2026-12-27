"use client";

// «Embudo de altas» de "Métricas" (pedido de Julieta, 2026-12-19): de las
// cuentas que se dieron de alta en el período (el mismo selector de 7 o 30
// días), cuántas llegaron a cada paso, por rol. Cada paso cuenta sólo a quien
// pasó también los anteriores. Sin cuentas de prueba, invitadas ni admins.
// Dos listas de pasos con una barra proporcional a las altas, sin librería de
// gráficos.

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import {
  anchoBarra,
  etiquetaPaso,
  resumenPaso,
  textoBase,
  textoPct,
  TITULO_VERIFICACION,
} from "@/lib/embudo";
import type { RolEmbudo } from "@/lib/embudo";
import type { Funnel, FunnelStep } from "@/lib/types";
import { EmptyState, ErrorBanner, Skeleton } from "@/components/ui";
import { TARJETA_PAPEL } from "@/components/admin/BloqueAdmin";
import { SectionLabel } from "@/components/admin/AdminStats";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { useEsCompu } from "@/lib/use-es-compu";

const FALLA = "No se pudo cargar el embudo";

const TITULOS: Record<RolEmbudo, string> = {
  workers: "Trabajadores",
  employers: "Comercios",
};

function ListaPasos({
  rol,
  pasos,
  verificacion,
}: {
  rol: RolEmbudo;
  pasos: FunnelStep[];
  verificacion: FunnelStep[];
}) {
  const altas = pasos[0]?.count ?? 0;
  if (altas === 0) {
    return <EmptyState compacto title="Ninguna alta en el período." queHacer="Probá con un período más largo, arriba." />;
  }
  return (
    <>
      <Filas rol={rol} pasos={pasos} altas={altas} testid={`embudo-${rol}`} />
      <div className="mt-5 border-t border-line pt-4">
        <p className="mb-3 text-xs font-bold text-ink-soft">{TITULO_VERIFICACION[rol]}</p>
        <Filas
          rol={rol}
          pasos={verificacion}
          altas={altas}
          testid={`embudo-verificacion-${rol}`}
          rama="verificacion"
        />
      </div>
    </>
  );
}

function Filas({
  rol,
  pasos,
  altas,
  testid,
  rama = "embudo",
}: {
  rol: RolEmbudo;
  pasos: FunnelStep[];
  altas: number;
  testid: string;
  rama?: "embudo" | "verificacion";
}) {
  return (
    <ol className="space-y-4" data-testid={testid}>
      {pasos.map((paso, i) => (
        <li key={paso.key} aria-label={resumenPaso(rol, paso, i, rama)}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 break-words text-sm font-medium text-ink">
              {etiquetaPaso(rol, paso.key)}
            </span>
            <span className="shrink-0 text-base font-extrabold tabular-nums text-ink">{paso.count}</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line" aria-hidden>
            <div
              className="h-full rounded-full bg-ink-soft"
              style={{ width: `${anchoBarra(paso.count, altas)}%` }}
            />
          </div>
          {(i > 0 || rama === "verificacion") && (
            <p className="mt-1 text-xs text-ink-soft" aria-hidden>
              {textoPct(paso.pct_of_previous)} {rama === "verificacion" ? textoBase(rol) : "del paso anterior"} ·{" "}
              {textoPct(paso.pct_of_signups)} de las altas
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

function ListaEsqueleto() {
  return (
    <div className="space-y-4" aria-hidden>
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i}>
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="mt-2 h-2 w-full" />
        </div>
      ))}
    </div>
  );
}

export default function EmbudoAltas({ token, period }: { token: string | null; period: "7" | "30" }) {
  const [data, setData] = useState<Funnel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const compu = useEsCompu();

  const load = useCallback(() => {
    if (!token) return;
    setData(null);
    setError(null);
    api
      .get<Funnel>(`/admin/funnel?period=${period}`, token)
      .then((d) => {
        // Una respuesta que no es un embudo (un servidor viejo) no se dibuja.
        if (
          Array.isArray(d?.workers) &&
          Array.isArray(d?.employers) &&
          Array.isArray(d?.workers_verification) &&
          Array.isArray(d?.employers_verification)
        )
          setData(d);
        else setError(FALLA);
      })
      .catch((err) => setError(getErrorMessage(err, FALLA)));
  }, [token, period]);

  useEffect(() => {
    load();
  }, [load]);

  const nota =
    "De las cuentas dadas de alta en el período, las que llegaron a cada paso. Cada paso cuenta sólo a quien pasó también los anteriores. Los porcentajes son sobre el paso anterior y sobre las altas. La verificación va aparte, sobre quienes completaron el perfil.";

  const cuerpo = (rol: RolEmbudo) =>
    error ? null : data ? (
      <ListaPasos rol={rol} pasos={data[rol]} verificacion={data[`${rol}_verification` as const]} />
    ) : (
      <ListaEsqueleto />
    );

  if (compu) {
    return (
      <div className="contents" data-testid="embudo-altas">
        <div className="admin-seccion-compu">
          <h2>Embudo de altas</h2>
        </div>
        {error && (
          <div className="admin-c12">
            <ErrorBanner message={error} onRetry={load} />
          </div>
        )}
        {!error &&
          (["workers", "employers"] as const).map((rol) => (
            <TarjetaAdmin key={rol} titulo={TITULOS[rol]} className="admin-c6">
              {cuerpo(rol)}
            </TarjetaAdmin>
          ))}
        <p className="admin-nota-compu">{nota}</p>
      </div>
    );
  }

  return (
    <div className="mt-6" data-testid="embudo-altas">
      <SectionLabel>Embudo de altas</SectionLabel>
      {error && (
        <div className="mt-2">
          <ErrorBanner message={error} onRetry={load} />
        </div>
      )}
      {!error &&
        (["workers", "employers"] as const).map((rol) => (
          <div key={rol} className={`${TARJETA_PAPEL} mt-2 p-5`}>
            <p className="mb-3 text-sm font-bold text-ink">{TITULOS[rol]}</p>
            {cuerpo(rol)}
          </div>
        ))}
      <p className="mt-1.5 px-1 text-xs text-ink-soft">{nota}</p>
    </div>
  );
}
