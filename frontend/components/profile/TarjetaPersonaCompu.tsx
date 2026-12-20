"use client";

import { SKILL_LABELS, type WorkerProfile } from "@/lib/types";
import { Skeleton } from "@/components/ui";
import { formatPunctuality, formatRating, hasPunctuality, hasRating, NEW_LABEL } from "@/lib/reputation";

/**
 * La tarjeta protagonista de una persona que trabaja, en la compu (ADR-0033):
 * el cielo difuminado con el avatar, el nombre, el lugar y las pastillas a la
 * izquierda, las acciones a la derecha y debajo la fila de indicadores. La
 * comparten la ficha al lado de Candidatos (`candidate/FichaCandidato`), la
 * ficha pública (`/workers/[id]`) y Mi perfil (`worker/PerfilTrabajador`), así
 * quien trabaja se ve como lo ve el comercio.
 *
 * Quien la usa pone el avatar, el título (`h1` o `h2`, según la pantalla), la
 * línea de lugar, las pastillas y las acciones; lo de adentro de la fila de
 * indicadores se arma con `IndicadoresPersona`.
 */
export default function TarjetaPersona({
  avatar,
  titulo,
  lugar,
  pastillas,
  acciones,
  accionesArriba = false,
  testId,
  children,
}: {
  avatar: React.ReactNode;
  titulo: React.ReactNode;
  /** Una línea debajo del título (la ciudad; los puestos y el barrio). */
  lugar?: React.ReactNode;
  pastillas?: React.ReactNode;
  acciones?: React.ReactNode;
  /** Las acciones arriba a la derecha, no al medio (un solo botón de ícono). */
  accionesArriba?: boolean;
  testId?: string;
  /** Debajo de la cabeza: los indicadores y lo que falte. */
  children?: React.ReactNode;
}) {
  return (
    <section className="tarjeta-compu tarjeta-protagonista" data-testid={testId}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-4">
        <div className="flex min-w-0 flex-[1_1_20rem] items-center gap-5">
          {avatar}
          <div className="min-w-0 flex-1">
            {titulo}
            {lugar}
            {pastillas}
          </div>
        </div>
        <div className={`ml-auto flex items-center gap-3${accionesArriba ? " self-start" : ""}`}>{acciones}</div>
      </div>
      {children}
    </section>
  );
}

export type Indicador = { valor: string; unidad?: string; etiqueta: string };

/**
 * Los indicadores, sólo con lo que hay: nunca un 0 que se lea como «siempre
 * llega tarde» ni una nota que no existe (`lib/reputation`). `orden`: el de
 * Candidatos (turnos, puntualidad, calificación, experiencia) o el de la ficha
 * y el perfil (calificación primero, como la maqueta).
 */
export function indicadoresDe(p: WorkerProfile, orden: "candidatos" | "ficha" = "ficha"): Indicador[] {
  const turnos: Indicador | null =
    p.events_completed > 0
      ? { valor: String(p.events_completed), etiqueta: p.events_completed === 1 ? "turno hecho" : "turnos hechos" }
      : null;
  // Con 3 turnos que cuenten, el %; antes, «sin datos todavía» (ADR-0047).
  const puntualidad: Indicador | null = hasPunctuality(p)
    ? { valor: formatPunctuality(p.punctuality_rate), etiqueta: "puntualidad" }
    : p.events_completed > 0
      ? { valor: "Sin datos", etiqueta: "de puntualidad todavía" }
      : null;
  const nota: Indicador | null = hasRating(p.rating) ? { valor: formatRating(p.rating), etiqueta: "calificación" } : null;
  const anios: Indicador | null =
    p.years_experience > 0
      ? { valor: String(p.years_experience), unidad: p.years_experience === 1 ? "año" : "años", etiqueta: "de experiencia" }
      : null;
  const lista = orden === "candidatos" ? [turnos, puntualidad, nota, anios] : [nota, turnos, puntualidad, anios];
  return lista.filter((i): i is Indicador => i !== null);
}

/** Los puestos que dice hacer, para la caja de quien es nuevo (hasta tres). */
export function puestosDe(p: WorkerProfile): string | null {
  const nombres = (p.skills ?? []).map((k) => SKILL_LABELS[k]).filter(Boolean);
  if (nombres.length === 0) return null;
  return nombres.length > 3 ? `${nombres.slice(0, 3).join(", ")} y más` : nombres.join(", ");
}

/** La fila de cajas blancas con borde de la tarjeta protagonista. */
export function IndicadoresPersona({
  indicadores,
  conNuevo = false,
  nuevoDetalle,
}: {
  indicadores: Indicador[];
  /** «Nuevo en Oído» como primera caja (sin turnos ni nota). */
  conNuevo?: boolean;
  /** Lo que sí se sabe de quien es nuevo (puestos); sin esto, «Todavía sin turnos en Oído». */
  nuevoDetalle?: string | null;
}) {
  const columnas = indicadores.length + (conNuevo ? 1 : 0);
  return (
    <ul
      data-testid="ficha-indicadores"
      className="indicadores-ficha-compu"
      style={{ gridTemplateColumns: `repeat(${Math.max(columnas, 1)}, minmax(0, 1fr))` }}
    >
      {conNuevo && (
        <li className="indicador-ficha-compu">
          <p className="indicador-ficha-compu-etiqueta m-0! text-fila font-semibold text-ink">{NEW_LABEL}</p>
          <p className="indicador-ficha-compu-etiqueta">{nuevoDetalle || "Todavía sin turnos en Oído"}</p>
        </li>
      )}
      {indicadores.map((i) => (
        <li key={i.etiqueta} className="indicador-ficha-compu">
          <p className="indicador-ficha-compu-numero">
            {i.valor}
            {i.unidad && <span className="indicador-ficha-compu-unidad"> {i.unidad}</span>}
          </p>
          <p className="indicador-ficha-compu-etiqueta">{i.etiqueta}</p>
        </li>
      ))}
    </ul>
  );
}

/** Lo que ocupa el lugar de los indicadores mientras carga. */
export function IndicadoresCargando() {
  return <Skeleton className="mt-6 h-[88px] w-full rounded-[16px]" />;
}
