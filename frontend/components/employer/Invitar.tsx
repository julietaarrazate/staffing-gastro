"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { medir } from "@/lib/analitica";
import { getErrorMessage } from "@/lib/errors";
import { formatShiftStartPhrase } from "@/lib/datetime";
import { cuentaEsperando, type InvitacionDelTurno } from "@/lib/invitaciones";
import { familyOf } from "@/lib/panel-comercio";
import { SKILL_LABELS, type Shift, type WorkerProfile } from "@/lib/types";
import { EmptyState, Sheet, useToast } from "@/components/ui";
import { CheckIcon } from "@/components/icons";

type Respuesta = InvitacionDelTurno & { shift_waiting_count: number | null };

/** Manda una invitación y la mide (ADR-0046). Tira el error para que quien llama lo muestre. */
export async function mandarInvitacion(shiftId: string, workerProfileId: string, token: string): Promise<Respuesta> {
  const r = await api.post<Respuesta>(`/shifts/${shiftId}/invitations`, { worker_profile_id: workerProfileId }, token);
  medir("invitacion_enviada", { esperando: cuentaEsperando(r.shift_waiting_count ?? 1) });
  return r;
}

/**
 * «Invitar» de UNA persona a UN turno ya elegido (Buscar con `?turno=` y
 * «Recomendados»). Es una acción secundaria, nunca el tomate: en esas
 * pantallas el tomate es otra cosa. Ya invitada, queda «Invitada» y quieta.
 */
export function BotonInvitar({
  shiftId,
  workerProfileId,
  token,
  invitada,
  onInvitada,
  className = "",
}: {
  shiftId: string;
  workerProfileId: string;
  token: string;
  invitada: boolean;
  onInvitada: (workerProfileId: string) => void;
  className?: string;
}) {
  const toast = useToast();
  const [enviando, setEnviando] = useState(false);
  if (invitada) {
    return (
      <span
        data-testid="invitada"
        className={`chip-suave inline-flex min-h-[40px] items-center gap-1.5 px-3 text-sm font-semibold text-success-text ${className}`}
      >
        <CheckIcon size={14} strokeWidth={2.6} aria-hidden /> Invitada
      </span>
    );
  }
  return (
    <button
      type="button"
      disabled={enviando}
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        setEnviando(true);
        try {
          await mandarInvitacion(shiftId, workerProfileId, token);
          onInvitada(workerProfileId);
          toast("Le avisamos. Si dice que va, queda confirmada.");
        } catch (err) {
          toast(getErrorMessage(err, "No se pudo mandar la invitación"), "error", 5000);
        } finally {
          setEnviando(false);
        }
      }}
      className={`boton boton-quieto inline-flex min-h-[40px] items-center justify-center px-4 text-sm font-bold disabled:opacity-60 ${className}`}
    >
      {enviando ? "Invitando…" : "Invitar"}
    </button>
  );
}

/** Por qué no se la puede invitar ahora (la ficha deja el botón apagado con esto). */
export function motivoParaNoInvitar(profile: Pick<WorkerProfile, "is_available" | "identidad_verificada" | "verificacion_requerida">): string | null {
  if (!profile.is_available) return "No está recibiendo turnos ahora";
  if (profile.verificacion_requerida && !profile.identidad_verificada) return "Todavía no verificó su identidad";
  return null;
}

const abierto = (s: Shift, ahora: number) => familyOf(s.status) === "buscando" && new Date(s.start_at).getTime() > ahora;

/**
 * «Invitar a un turno» de la ficha de una persona: elige cuál de los turnos
 * que siguen buscando. Es la acción principal de la ficha para el comercio.
 */
export function InvitarATurno({
  workerProfileId,
  token,
  profile,
  compu = false,
}: {
  workerProfileId: string;
  token: string;
  profile: Pick<WorkerProfile, "is_available" | "identidad_verificada" | "verificacion_requerida" | "full_name">;
  compu?: boolean;
}) {
  const [abierta, setAbierta] = useState(false);
  const [turnos, setTurnos] = useState<Shift[] | null>(null);
  const [invitadaEn, setInvitadaEn] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const idMotivo = useId();
  const motivo = motivoParaNoInvitar(profile);

  useEffect(() => {
    if (!abierta) return;
    let cancelado = false;
    setError(null);
    (async () => {
      try {
        const mios = await api.getFresco<Shift[]>("/shifts/me", token);
        const ahora = Date.now();
        const buscando = mios.filter((s) => abierto(s, ahora)).sort((a, b) => a.start_at.localeCompare(b.start_at)).slice(0, 10);
        const listas = await Promise.all(
          buscando.map((s) => api.get<InvitacionDelTurno[]>(`/shifts/${s.id}/invitations`, token).catch(() => []))
        );
        if (cancelado) return;
        const ya = new Set<string>();
        listas.forEach((lista, i) => {
          if (lista.some((inv) => inv.worker_profile_id === workerProfileId)) ya.add(buscando[i].id);
        });
        setInvitadaEn(ya);
        setTurnos(buscando);
      } catch (err) {
        if (!cancelado) setError(getErrorMessage(err, "No se pudieron cargar tus turnos"));
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [abierta, token, workerProfileId]);

  // Sin tomate: en la ficha el único acento son las estrellas (fichas-suaves).
  const clase = compu
    ? "boton-compu boton-hondo disabled:opacity-60"
    : "boton boton-hondo flex min-h-[48px] w-full items-center justify-center px-5 text-sm font-bold disabled:opacity-60";

  return (
    <div className={compu ? "flex flex-col items-start gap-1" : "flex flex-col gap-1"}>
      <button type="button" data-testid="invitar-a-turno" disabled={motivo !== null} aria-describedby={motivo ? idMotivo : undefined} onClick={() => setAbierta(true)} className={clase}>
        Invitar a un turno
      </button>
      {motivo && (
        <p id={idMotivo} data-testid="invitar-motivo" className="text-caption font-semibold text-ink-soft">
          {motivo}
        </p>
      )}
      <Sheet open={abierta} onClose={() => setAbierta(false)} title="¿A qué turno la invitás?">
        {error ? (
          <p role="alert" className="text-sm font-semibold text-danger-text">
            {error}
          </p>
        ) : turnos === null ? (
          <p className="text-sm text-ink-soft">Cargando tus turnos…</p>
        ) : turnos.length === 0 ? (
          <EmptyState
            compacto
            title="No tenés turnos buscando personal."
            subtitle="Publicá uno y después invitá."
            primaryAction={{ label: "Publicar un turno", onClick: () => router.push("/shifts/new"), liso: true }}
          />
        ) : (
          <>
            <p className="mb-3 text-sm text-ink-soft">
              {profile.full_name ?? "La persona"} recibe un aviso. Si dice que va, queda confirmada.
            </p>
            {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- sin viñetas, Safari le saca el rol de lista */}
            <ul role="list" className="space-y-2" data-testid="invitar-turnos">
              {turnos.map((s) => (
                <li key={s.id} className="turno-fila flex items-center justify-between gap-3 px-4 py-3">
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-ink">{SKILL_LABELS[s.position]}</span>
                    <span className="block text-caption text-ink-soft">{formatShiftStartPhrase(s.start_at)}</span>
                  </span>
                  <BotonInvitar
                    shiftId={s.id}
                    workerProfileId={workerProfileId}
                    token={token}
                    invitada={invitadaEn.has(s.id)}
                    onInvitada={() => setInvitadaEn((prev) => new Set(prev).add(s.id))}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
      </Sheet>
    </div>
  );
}
