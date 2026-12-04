"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import type { WorkerProfile } from "@/lib/types";
import { Avatar, ErrorBanner, Skeleton } from "@/components/ui";
import FichaTrabajadorContenido, { FavoriteToggle } from "@/components/profile/FichaTrabajadorContenido";
import { CheckIcon } from "@/components/icons";
import { PUEDE_IR_YA, textoElegir } from "@/lib/applicants";
import { firstNameOf } from "@/lib/shift-next-step";
import { formatPunctuality, formatRating, hasRate, hasRating, NEW_LABEL } from "@/lib/reputation";

/**
 * La ficha de la persona elegida en la lista, al lado de Candidatos en la
 * compu (renglón 2 de `docs/planning/ESCRITORIO_PANTALLAS.md`). Cuenta lo
 * mismo que `/workers/[id]` (`FichaTrabajadorContenido`) y es donde va
 * «Elegir a <nombre>», el único ámbar de la pantalla: se decide mirando a la
 * persona, sin ir y volver. «Ver ficha completa» abre la pantalla entera.
 *
 * ADR-0033 (2026-12-01): son tres tarjetas. La protagonista (el cielo
 * difuminado: la persona, el favorito, «Elegir» y sus cuatro indicadores) y,
 * de `FichaTrabajadorContenido enTarjetas`, «Sobre <nombre>» y «Reseñas».
 *
 * No decide a quién se puede elegir ni qué pasa al hacerlo: eso es de
 * Candidatos (`onElegir`, `bloqueado`).
 */
export default function FichaCandidato({
  perfilId,
  nombre,
  foto,
  token,
  onElegir,
  faltaVerificar = false,
  puedeIrYa = false,
  eligiendo = false,
  bloqueado = false,
}: {
  perfilId: string;
  nombre: string;
  foto: string | null;
  token: string | null | undefined;
  /** Sin esto no hay botón: el turno ya no admite elegir. */
  onElegir?: () => void;
  /** No verificó su identidad y hace falta para elegirla. */
  faltaVerificar?: boolean;
  /** Se ofreció para ya (carril urgente): lleva la marca y «Aceptar a …». */
  puedeIrYa?: boolean;
  eligiendo?: boolean;
  bloqueado?: boolean;
}) {
  const [perfil, setPerfil] = useState<{ id: string; datos: WorkerProfile } | null>(null);
  const [error, setError] = useState<{ id: string; mensaje: string } | null>(null);

  // El pedido en curso: al cambiar de persona (o reintentar) se descarta el
  // anterior, también el de un «Reintentar».
  const cancelarAnterior = useRef<() => void>(() => {});
  const cargar = useCallback(() => {
    cancelarAnterior.current();
    if (!token) return () => {};
    let cancelado = false;
    setError(null);
    api
      .get<WorkerProfile>(`/workers/${perfilId}`, token)
      .then((datos) => {
        if (!cancelado) setPerfil({ id: perfilId, datos });
      })
      .catch((err) => {
        if (!cancelado) setError({ id: perfilId, mensaje: getErrorMessage(err, "No se pudo cargar la ficha") });
      });
    const cancelar = () => {
      cancelado = true;
    };
    cancelarAnterior.current = cancelar;
    return cancelar;
  }, [perfilId, token]);

  useEffect(() => {
    const cancelar = cargar();
    return () => {
      cancelar();
      cancelarAnterior.current();
    };
  }, [cargar]);

  // Mientras llega la ficha de otra persona no se muestra la anterior.
  const datos = perfil?.id === perfilId ? perfil.datos : null;
  const falla = error?.id === perfilId ? error.mensaje : null;

  // Los cuatro indicadores, sólo con lo que hay: nunca un 0 que se lea como
  // «siempre llega tarde» ni una nota que no existe (`lib/reputation`).
  const indicadores = datos ? indicadoresDe(datos) : [];
  // Como en la ficha entera: «Nuevo en Oído» siempre que no haya historia (ni turnos ni nota), con o sin años.
  const sinHistoria = datos ? !(datos.events_completed > 0 || hasRating(datos.rating)) : false;
  const columnas = indicadores.length + (sinHistoria ? 1 : 0);
  const pila = firstNameOf(nombre) ?? nombre;

  return (
    <aside data-testid="ficha-candidato" aria-label={`Ficha de ${nombre}`} className="flex flex-col gap-5">
      <section className="tarjeta-compu tarjeta-protagonista">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-4">
          <div className="flex min-w-0 flex-[1_1_20rem] items-center gap-5">
            <Avatar src={datos?.photo_url ?? foto} name={nombre} id={perfilId} size="xl" cielo />
            <div className="min-w-0 flex-1">
              <h2 className="protagonista-titulo m-0! break-words">{datos?.age != null ? `${nombre}, ${datos.age}` : nombre}</h2>
              {datos?.city && <p className="mt-1 break-words text-fila font-medium text-ink">{datos.city}</p>}
              {puedeIrYa && (
                <span data-testid="puede-ir-ya" className="pastilla-compu pastilla-compu-hondo mr-1.5 mt-2">
                  {PUEDE_IR_YA}
                </span>
              )}
              {datos?.identidad_verificada && (
                <span className="pastilla-compu pastilla-compu-ok mt-2">
                  <CheckIcon size={14} strokeWidth={2.6} aria-hidden />
                  Identidad verificada
                </span>
              )}
            </div>
          </div>
          <div className="ml-auto flex items-center gap-3">
            {/* El favorito: el mismo de la ficha entera (`FavoriteToggle`); sólo el comercio. `key`: al cambiar de persona no queda el estado de la anterior. */}
            {token && <FavoriteToggle key={perfilId} workerProfileId={perfilId} token={token} variante="corazon" />}
            {faltaVerificar ? (
              <p
                data-testid="falta-verificar-candidato"
                className="max-w-[22rem] rounded-2xl bg-card px-4 py-3 text-small text-ink-soft ring-1 ring-line"
              >
                Todavía no verificó su identidad. Cuando lo haga vas a poder elegir a esta persona.
              </p>
            ) : (
              onElegir && (
                <button
                  type="button"
                  onClick={onElegir}
                  disabled={bloqueado || eligiendo}
                  aria-busy={eligiendo}
                  className="boton-compu boton-compu-ambar min-w-[200px]"
                >
                  {eligiendo ? (
                    <>
                      <span className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                      <span className="sr-only">Cargando…</span>
                    </>
                  ) : (
                    <>{textoElegir(puedeIrYa, pila)}</>
                  )}
                </button>
              )
            )}
          </div>
        </div>

        {datos ? (
          <ul
            data-testid="ficha-indicadores"
            className="indicadores-ficha-compu"
            style={{ gridTemplateColumns: `repeat(${Math.max(columnas, 1)}, minmax(0, 1fr))` }}
          >
            {sinHistoria && (
              <li className="indicador-ficha-compu">
                <p className="indicador-ficha-compu-etiqueta m-0! text-fila font-semibold text-ink">{NEW_LABEL}</p>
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
        ) : (
          !falla && <Skeleton className="mt-6 h-[88px] w-full rounded-[16px]" />
        )}
      </section>

      {falla ? (
        <section className="tarjeta-compu [&>[role=alert]]:mt-0">
          <ErrorBanner message={falla} onRetry={() => cargar()} />
        </section>
      ) : datos ? (
        <FichaTrabajadorContenido key={perfilId} profile={datos} workerId={perfilId} token={token} esComercio enTarjetas nombre={nombre} />
      ) : (
        <section className="tarjeta-compu" aria-hidden>
          <Skeleton className="h-5 w-40" />
          <Skeleton className="mt-5 h-4 w-full" />
          <Skeleton className="mt-2 h-4 w-2/3" />
          <Skeleton className="mt-5 h-32 w-full rounded-[18px]" />
        </section>
      )}
    </aside>
  );
}

/** Los indicadores de la tarjeta protagonista: sólo los que tienen dato real. */
function indicadoresDe(p: WorkerProfile) {
  const lista: { valor: string; unidad?: string; etiqueta: string }[] = [];
  if (p.events_completed > 0) lista.push({ valor: String(p.events_completed), etiqueta: p.events_completed === 1 ? "turno hecho" : "turnos hechos" });
  if (hasRate(p.events_completed)) lista.push({ valor: formatPunctuality(p.punctuality_rate), etiqueta: "puntualidad" });
  if (hasRating(p.rating)) lista.push({ valor: formatRating(p.rating), etiqueta: "calificación" });
  if (p.years_experience > 0) lista.push({ valor: String(p.years_experience), unidad: p.years_experience === 1 ? "año" : "años", etiqueta: "de experiencia" });
  return lista;
}
