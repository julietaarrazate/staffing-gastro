"use client";

// «Gente por zona» de "Métricas" (ADR-0054): a cuánta gente le puede llegar un
// turno en cada zona y para cada puesto, y cuántos se enteran en el momento
// porque tienen prendidos los avisos del teléfono. De eso depende cubrir en 10
// minutos, y muestra dónde falta sumar gente.

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { getErrorMessage, isNotFound } from "@/lib/errors";
import { SKILL_LABELS, WORKER_SKILLS, type PeopleByZone, type WorkerSkill } from "@/lib/types";
import { EmptyState, ErrorBanner, Skeleton } from "@/components/ui";
import { TARJETA_PAPEL } from "@/components/admin/BloqueAdmin";
import { SectionLabel } from "@/components/admin/AdminStats";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { useEsCompu } from "@/lib/use-es-compu";

type Puesto = WorkerSkill | "todos";
type Fila = { zone: string | null; people: number; with_push: number };

/** Las zonas con gente para ese puesto, la de más gente primero y «Sin zona» al final. */
function filasDe(datos: PeopleByZone, puesto: Puesto): Fila[] {
  if (puesto === "todos") return datos.zones;
  return datos.zones
    .flatMap((zona) => {
      const suyo = zona.skills.find((s) => s.skill === puesto);
      return suyo ? [{ zone: zona.zone, people: suyo.people, with_push: suyo.with_push }] : [];
    })
    .sort((a, b) => Number(a.zone === null) - Number(b.zone === null) || b.people - a.people);
}

const suma = (filas: Fila[], campo: "people" | "with_push") => filas.reduce((total, f) => total + f[campo], 0);

export default function GentePorZona({ token }: { token: string | null }) {
  const compu = useEsCompu();
  const [datos, setDatos] = useState<PeopleByZone | null>(null);
  // La web puede salir unos minutos antes que el servidor: sin la ruta, la sección no se dibuja.
  const [falta, setFalta] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [puesto, setPuesto] = useState<Puesto>("todos");

  const load = useCallback(() => {
    if (!token) return;
    setError(null);
    api
      .get<PeopleByZone>("/admin/people-by-zone", token)
      .then(setDatos)
      .catch((err) => (isNotFound(err) ? setFalta(true) : setError(getErrorMessage(err, "No se pudo cargar la gente por zona"))));
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  if (falta) return null;

  const filas = datos ? filasDe(datos, puesto) : [];
  const selector = (
    <select
      aria-label="Puesto"
      value={puesto}
      disabled={!datos}
      onChange={(e) => setPuesto(e.target.value as Puesto)}
      className="campo min-h-11 min-w-0 max-w-full rounded-[var(--radius-input)] px-3 text-sm font-semibold text-ink"
    >
      <option value="todos">Todos los puestos</option>
      {WORKER_SKILLS.map((skill) => (
        <option key={skill} value={skill}>
          {SKILL_LABELS[skill]}
          {datos && ` (${suma(filasDe(datos, skill), "people")})`}
        </option>
      ))}
    </select>
  );
  const cuerpo = error ? (
    <ErrorBanner message={error} onRetry={load} />
  ) : !datos ? (
    <Skeleton className="h-40 w-full" />
  ) : filas.length === 0 ? (
    <EmptyState
      compacto
      className="p-5"
      title={puesto === "todos" ? "Nadie disponible todavía." : `Nadie disponible para ${SKILL_LABELS[puesto]}.`}
      queHacer="Un turno que se publique así no le llega a nadie: es donde falta sumar gente."
    />
  ) : (
    <table className="w-full text-sm">
      <caption className="sr-only">Gente disponible y con avisos prendidos en cada zona</caption>
      <thead>
        <tr className="text-left text-xs font-medium text-ink-soft">
          <th scope="col" className="px-4 pb-2 pt-4 font-medium sm:px-5">Zona</th>
          <th scope="col" className="px-2 pb-2 pt-4 text-right font-medium">Disponibles</th>
          <th scope="col" className="whitespace-nowrap px-4 pb-2 pt-4 text-right font-medium sm:px-5">Con avisos</th>
        </tr>
      </thead>
      <tbody>
        {filas.map((f) => (
          <tr key={f.zone ?? "__sin_zona__"} className="border-t border-line">
            <th
              scope="row"
              className={`max-w-[12rem] break-words px-4 py-2 text-left font-medium sm:max-w-none sm:px-5 ${
                f.zone === null ? "text-ink-soft" : "text-ink"
              }`}
            >
              {f.zone ?? "Sin zona cargada"}
            </th>
            <td className="px-2 py-2 text-right font-semibold tabular-nums text-ink">{f.people}</td>
            <td className={`px-4 py-2 text-right tabular-nums sm:px-5 ${f.with_push === 0 ? "font-semibold text-warning-text" : "text-ink-soft"}`}>
              {f.with_push}
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t border-line">
          <th scope="row" className="px-4 pb-4 pt-2 text-left font-semibold text-ink sm:px-5">Total</th>
          <td className="px-2 pb-4 pt-2 text-right font-extrabold tabular-nums text-ink">{suma(filas, "people")}</td>
          <td className="px-4 pb-4 pt-2 text-right font-semibold tabular-nums text-ink sm:px-5">{suma(filas, "with_push")}</td>
        </tr>
      </tfoot>
    </table>
  );
  const nota =
    "Trabajadores disponibles, sin cuentas de prueba. «Con avisos»: tienen prendidos los avisos del teléfono y se enteran en el momento; el resto lo ve al abrir la app. Quien hace dos puestos cuenta en los dos.";

  if (compu) {
    return (
      <TarjetaAdmin titulo="Gente por zona" cola={selector} className="admin-c12" testId="gente-por-zona">
        <div className="tabla-compu overflow-x-auto">{cuerpo}</div>
        <p className="tabla-compu-nota">{nota}</p>
      </TarjetaAdmin>
    );
  }
  return (
    <div className="mt-8" data-testid="gente-por-zona">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionLabel>Gente por zona</SectionLabel>
        {selector}
      </div>
      <div className={`${TARJETA_PAPEL} mt-2 overflow-x-auto p-0`}>{cuerpo}</div>
      <p className="mt-1.5 px-1 text-xs text-ink-soft">{nota}</p>
    </div>
  );
}
