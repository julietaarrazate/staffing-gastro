"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import type { WorkerProfile } from "@/lib/types";
import { Avatar, ErrorBanner, Skeleton } from "@/components/ui";
import FichaTrabajadorContenido, { FavoriteToggle } from "@/components/profile/FichaTrabajadorContenido";
import { CheckIcon } from "@/components/icons";
import { OCUPADA_A_ESA_HORA, PUEDE_IR_YA, textoElegir } from "@/lib/applicants";
import { firstNameOf } from "@/lib/shift-next-step";
import TarjetaPersona, { IndicadoresCargando, IndicadoresPersona, indicadoresDe, puestosDe } from "@/components/profile/TarjetaPersonaCompu";
import { hasRating } from "@/lib/reputation";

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
  ocupada = false,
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
  /** Ya tiene otro turno a esa hora (ADR-0053): se dice, y no hay botón. */
  ocupada?: boolean;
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
  const indicadores = datos ? indicadoresDe(datos, "candidatos") : [];
  // Como en la ficha entera: «Nuevo en Oído» siempre que no haya historia (ni turnos ni nota), con o sin años.
  const sinHistoria = datos ? !(datos.events_completed > 0 || hasRating(datos.rating)) : false;
  const pila = firstNameOf(nombre) ?? nombre;

  return (
    <aside data-testid="ficha-candidato" aria-label={`Ficha de ${nombre}`} className="flex flex-col gap-5">
      {/* La cabeza es la pieza compartida con la ficha pública y Mi perfil (`TarjetaPersona`). */}
      <TarjetaPersona
        avatar={<Avatar src={datos?.photo_url ?? foto} name={nombre} id={perfilId} size="xl" cielo />}
        titulo={<h2 className="protagonista-titulo m-0! break-words">{datos?.age != null ? `${nombre}, ${datos.age}` : nombre}</h2>}
        lugar={datos?.city && <p className="mt-1 break-words text-fila font-medium text-ink">{datos.city}</p>}
        pastillas={
          <>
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
          </>
        }
        acciones={
          <>
            {/* El favorito: el mismo de la ficha entera (`FavoriteToggle`); sólo el comercio. `key`: al cambiar de persona no queda el estado de la anterior. */}
            {token && <FavoriteToggle key={perfilId} workerProfileId={perfilId} token={token} variante="corazon" />}
            {ocupada ? (
              <p
                data-testid="ocupada-a-esa-hora"
                className="max-w-[22rem] rounded-2xl bg-card px-4 py-3 text-small text-ink-soft ring-1 ring-line"
              >
                {OCUPADA_A_ESA_HORA}, así que no podés elegir a esta persona para éste.
              </p>
            ) : faltaVerificar ? (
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
          </>
        }
      >
        {datos ? <IndicadoresPersona indicadores={indicadores} conNuevo={sinHistoria} nuevoDetalle={puestosDe(datos)} /> : !falla && <IndicadoresCargando />}
      </TarjetaPersona>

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
