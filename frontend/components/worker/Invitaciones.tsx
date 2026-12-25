"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { medir } from "@/lib/analitica";
import { getErrorMessage } from "@/lib/errors";
import { formatShiftDate, formatShiftStartPhrase, formatShiftTime } from "@/lib/datetime";
import { formatPayCompact } from "@/lib/pay";
import { useIdempotencyKeys } from "@/lib/idempotency";
import { claveDeLoVisto, esTurnoCambio, loQueVio, type TurnoVisto } from "@/lib/lo-acordado";
import {
  ESTADO_PARA_QUIEN_TRABAJA,
  NOTA_DEL_VOY,
  horaLimite,
  medirVencidas,
  tramoDeMinutos,
  type MiInvitacion,
} from "@/lib/invitaciones";
import { SKILL_LABELS } from "@/lib/types";
import { EmptyState, useToast } from "@/components/ui";

/** Las invitaciones de quien trabaja (`GET /shifts/invitations/mine`). */
export function useMisInvitaciones(token: string | null | undefined) {
  const [invitaciones, setInvitaciones] = useState<MiInvitacion[] | null>(null);
  const [error, setError] = useState(false);
  const cargar = useCallback(() => {
    if (!token) return;
    api
      .getFresco<MiInvitacion[]>("/shifts/invitations/mine", token)
      .then((lista) => {
        setInvitaciones(lista);
        setError(false);
        medirVencidas(lista);
      })
      .catch(() => setError(true));
  }, [token]);
  useEffect(() => {
    cargar();
  }, [cargar]);
  return { invitaciones, error, cargar };
}

/** «Antes era de 20:00 a 01:00», con el día si cambió. */
function comoEraAntes(antes: TurnoVisto, ahora: TurnoVisto): string {
  const horas = `de ${formatShiftTime(antes.start_at)} a ${formatShiftTime(antes.end_at)}`;
  const dia = formatShiftDate(antes.start_at);
  return `Antes era ${dia === formatShiftDate(ahora.start_at) ? "" : `el ${dia}, `}${horas}.`;
}

/**
 * Una invitación: quién invita, el turno y, si sigue en pie, «Voy» y «No
 * puedo». «Voy» la deja confirmada en un paso (ADR-0046), con el horario y el
 * pago que está viendo: si el comercio los cambió en el medio no queda
 * confirmada, y la tarjeta dice qué decía antes. `tomate`: es la acción
 * principal de la pantalla (una sola por pantalla); si no, va en negro.
 */
export function TarjetaInvitacion({
  invitacion,
  token,
  tomate,
  onCambio,
}: {
  invitacion: MiInvitacion;
  token: string;
  tomate: boolean;
  onCambio: () => void;
}) {
  const toast = useToast();
  const [enviando, setEnviando] = useState<"voy" | "no" | null>(null);
  // Lo que decía cuando tocó «Voy» y ya no era cierto.
  const [antes, setAntes] = useState<TurnoVisto | null>(null);
  const { keyFor, clear } = useIdempotencyKeys();
  const s = invitacion.shift;
  const vigente = invitacion.status === "vigente";
  const local = s.company_name ?? "Un local";

  async function responder(que: "voy" | "no") {
    setEnviando(que);
    try {
      if (que === "voy") {
        const visto = loQueVio(s);
        const accion = claveDeLoVisto(`aceptar-${invitacion.id}`, visto);
        await api.post(`/shifts/invitations/${invitacion.id}/accept`, visto, token, undefined, keyFor(accion));
        clear(accion);
        medir("invitacion_aceptada", { minutos: tramoDeMinutos(invitacion.created_at) });
        toast("¡Listo! Quedaste confirmado. Lo ves en Asignados.");
      } else {
        await api.post(`/shifts/invitations/${invitacion.id}/decline`, undefined, token);
        medir("invitacion_rechazada", { minutos: tramoDeMinutos(invitacion.created_at) });
        toast("Le avisamos que no podés.");
      }
    } catch (err) {
      // 409: ya se cubrió, venció, ya respondió o el turno cambió mientras lo
      // miraba. Se dice y se vuelve a leer.
      if (esTurnoCambio(err)) setAntes(loQueVio(s));
      toast(getErrorMessage(err, "No se pudo responder la invitación"), "error", 5000);
    } finally {
      setEnviando(null);
      onCambio();
    }
  }

  return (
    <article
      id={`invitacion-${invitacion.id}`}
      data-testid="tarjeta-invitacion"
      data-estado={invitacion.status}
      className="turno-fila scroll-mt-24 px-4 py-4"
    >
      <p className="text-caption font-semibold text-ink-soft">{local} te invita</p>
      <h3 className="mt-0.5 break-words text-body font-extrabold text-ink">
        {s.title || SKILL_LABELS[s.position]} · {formatShiftStartPhrase(s.start_at)}
      </h3>
      <p className="mt-0.5 text-sm text-ink-soft">
        {formatShiftTime(s.start_at)} a {formatShiftTime(s.end_at)} · {formatPayCompact(s)}
        {s.city ? ` · ${s.city}` : ""}
      </p>
      {vigente && antes && (
        <p role="status" data-testid="invitacion-cambio" className="mt-2 text-sm font-semibold text-ink">
          El local lo cambió mientras lo mirabas. {comoEraAntes(antes, s)}
        </p>
      )}
      {vigente ? (
        <>
          <p className="mt-2 text-caption font-semibold text-ink-soft">Respondé antes de las {horaLimite(invitacion.expires_at)}.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="invitacion-voy"
              disabled={enviando !== null}
              onClick={() => responder("voy")}
              className={`boton-relieve flex min-h-[48px] flex-1 items-center justify-center px-5 text-body font-bold disabled:opacity-60 md:max-w-[240px] ${
                tomate ? "bg-primary text-night" : "boton-hondo"
              }`}
            >
              {enviando === "voy" ? "Confirmando…" : "Voy"}
            </button>
            <button
              type="button"
              data-testid="invitacion-no-puedo"
              disabled={enviando !== null}
              onClick={() => responder("no")}
              className="boton boton-quieto flex min-h-[48px] items-center justify-center px-5 text-sm font-semibold disabled:opacity-60"
            >
              {enviando === "no" ? "Avisando…" : "No puedo"}
            </button>
          </div>
          <p className="mt-2 text-caption text-ink-soft" data-testid="nota-voy">
            {NOTA_DEL_VOY}
          </p>
        </>
      ) : (
        <p className="mt-2 text-sm font-semibold text-ink" data-testid="invitacion-estado">
          {ESTADO_PARA_QUIEN_TRABAJA[invitacion.status]}
        </p>
      )}
    </article>
  );
}

/** «Invitaciones» de Mis turnos: todas las de las últimas dos semanas. */
export function ListaDeInvitaciones({
  token,
  invitaciones,
  error,
  onCambio,
}: {
  token: string;
  invitaciones: MiInvitacion[] | null;
  error: boolean;
  onCambio: () => void;
}) {
  if (error) {
    return <p role="alert" className="mt-5 text-sm font-semibold text-danger-text">No pudimos cargar tus invitaciones.</p>;
  }
  if (invitaciones === null) return null;
  if (invitaciones.length === 0) {
    return (
      <div className="mt-5">
        <EmptyState
          title="No tenés invitaciones"
          queHacer="Cuando un local te invite a un turno, aparece acá y te llega un aviso."
        />
      </div>
    );
  }
  const primeraVigente = invitaciones.find((i) => i.status === "vigente")?.id;
  return (
    // eslint-disable-next-line jsx-a11y/no-redundant-roles -- sin viñetas, Safari le saca el rol de lista
    <ul role="list" className="mt-5 space-y-3" data-testid="lista-invitaciones">
      {invitaciones.map((inv) => (
        <li key={inv.id}>
          <TarjetaInvitacion invitacion={inv} token={token} tomate={inv.id === primeraVigente} onCambio={onCambio} />
        </li>
      ))}
    </ul>
  );
}
