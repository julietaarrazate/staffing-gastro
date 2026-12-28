"use client";

import Link from "next/link";
import { useState } from "react";
import { SKILL_LABELS, WorkerMapResult } from "@/lib/types";
import { SKILL_ACCENT } from "@/lib/skill-style";
import { formatAgo } from "@/lib/datetime";
import { formatDistance } from "@/lib/format";
import { zonaDe } from "@/lib/personas-cerca";
import RatingOrNew from "@/components/RatingOrNew";
import SinFoto from "@/components/ui/SinFoto";
import { Estrellas } from "@/components/profile/ProfileParts";
import { formatRating, hasRating } from "@/lib/reputation";
import { BotonInvitar } from "@/components/employer/Invitar";

/**
 * La foto de quien aparece en Buscar del comercio: redonda; sin foto (o si no
 * carga), el cielo de `ui/SinFoto` con su inicial (dirección suave,
 * ADR-0028). Reemplaza al cuadradito de color por rubro (`heroTile`).
 */
export function FotoPersona({
  nombre,
  url,
  id,
  className = "",
}: {
  nombre: string;
  url: string | null;
  /** Id del perfil: elige la nube del cielo que reemplaza a la foto. */
  id?: string;
  className?: string;
}) {
  const [rota, setRota] = useState(false);
  return (
    <span className={`persona-foto relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface ${className}`}>
      {url && !rota ? (
        // eslint-disable-next-line @next/next/no-img-element -- la foto viene de Cloudinary ya optimizada
        <img
          src={url}
          alt=""
          width={56}
          height={56}
          loading="lazy"
          decoding="async"
          onError={() => setRota(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <SinFoto nombre={nombre} id={id} tamano={56} />
      )}
    </span>
  );
}

/**
 * Una persona en la lista de Buscar del comercio (hoja del celular y panel de
 * la compu): fila suave como las de `TurnoMapa` en `/map`. La foto, el nombre,
 * la nota con la distancia, «Disponible ahora · hace N» en verde y los rubros
 * como `chip-suave`. Toda la fila lleva a la ficha.
 *
 * El nombre y el «Disponible ahora» comparten el mismo contenedor (el que
 * pasa al lector de pantalla y los specs).
 */
export default function PersonaCerca({
  worker,
  invitar,
}: {
  worker: WorkerMapResult;
  /** Con un turno elegido (`/search?turno=`, ADR-0046): «Invitar» al lado de
   *  la fila. A quien todavía no verificó (con la verificación obligatoria)
   *  no se lo invita: no aparece el botón. */
  invitar?: { shiftId: string; token: string; invitada: boolean; onInvitada: (workerProfileId: string) => void };
}) {
  if (!invitar) return <FilaPersona worker={worker} />;
  const fila = <FilaPersona worker={worker} conAccion />;
  return (
    <div className="relative" data-testid="persona-con-invitar">
      {fila}
      <div className="absolute right-3 top-3">
        {worker.falta_verificar ? (
          <span className="chip-suave text-caption font-semibold text-ink-soft">Sin verificar</span>
        ) : (
          <BotonInvitar
            shiftId={invitar.shiftId}
            workerProfileId={worker.profile_id}
            token={invitar.token}
            invitada={invitar.invitada}
            onInvitada={invitar.onInvitada}
          />
        )}
      </div>
    </div>
  );
}

function FilaPersona({ worker, conAccion = false }: { worker: WorkerMapResult; conAccion?: boolean }) {
  return (
    <Link
      href={`/workers/${worker.profile_id}`}
      className={`mapa-turno persona-fila flex items-start gap-3 p-3 transition active:scale-[0.99] ${conAccion ? "pr-32" : ""}`}
    >
      <FotoPersona nombre={worker.full_name} url={worker.photo_url} id={worker.profile_id} />
      <div className="min-w-0 flex-1">
        <p lang="es" className="break-words text-base font-extrabold leading-tight tracking-[-0.01em] text-ink">
          {worker.full_name}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          {/* Las estrellas de `Estrellas` del Perfil, en ámbar como en toda la
              app (2026-11-28). */}
          {hasRating(worker.rating) ? (
            <>
              <Estrellas valor={worker.rating} size={13} />
              <span className="text-xs font-medium text-ink-soft">{formatRating(worker.rating)}</span>
            </>
          ) : (
            <RatingOrNew rating={worker.rating} numberClassName="text-xs font-medium text-ink-soft" />
          )}
          {/* Los metros, sólo de quien está «Disponible ahora»; del resto, la
              zona que eligió (ADR-0059). El servidor ya no manda la distancia
              de la gente de la zona: el `is_live` es por si llega un dato viejo. */}
          {worker.is_live && worker.distance_km != null ? (
            <span className="text-xs font-medium text-ink-soft">· a {formatDistance(worker.distance_km)}</span>
          ) : (
            !worker.is_live &&
            zonaDe(worker) && (
              <span data-testid="persona-zona" className="text-xs font-medium text-ink-soft">
                · {zonaDe(worker)}
              </span>
            )
          )}
        </div>
        {worker.is_live && (
          <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-success-text lg:flex-wrap lg:whitespace-nowrap">
            <span className="h-2 w-2 shrink-0 rounded-full bg-success" aria-hidden />
            Disponible ahora
            {worker.position_updated_at && (
              <span className="font-medium text-ink-soft">· {formatAgo(worker.position_updated_at)}</span>
            )}
          </p>
        )}
        {worker.skills.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {worker.skills.map((sk) => {
              const { Icon } = SKILL_ACCENT[sk];
              return (
                <span key={sk} className="chip-suave persona-rubro">
                  <Icon size={11} /> {SKILL_LABELS[sk]}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </Link>
  );
}
