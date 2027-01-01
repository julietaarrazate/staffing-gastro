"use client";

// El local abierto de «Para validar» (dibujo 16, cuadro 6): el mapa, lo que se
// sabe del comercio para decidir y los dos botones.

import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { Button, HojaDeCarga, TextField } from "@/components/ui";
import { Pastilla } from "@/components/admin/PiezasPersonas";
import { CLARO } from "@/components/admin/BloqueAdmin";
import { CheckCircleIcon } from "@/components/icons";
import {
  enlaceDeBusqueda,
  localesValidadosDe,
  MAX_MOTIVO,
  MOTIVOS_DE_RECHAZO,
  motivoSirve,
  type LocalPendiente,
} from "@/lib/locales";
import { cn } from "@/lib/cn";

const MapaDelLocal = dynamic(() => import("@/components/map/MapaDelLocal"), {
  ssr: false,
  loading: () => <div className="h-44 w-full animate-pulse bg-surface lg:h-64" />,
});

const ENLACE = "inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-2";

export default function TarjetaLocal({
  local,
  bloqueada,
  validando,
  onValidar,
  onRechazar,
}: {
  local: LocalPendiente;
  /** Recién abierta o mandando: todavía no se toca. */
  bloqueada: boolean;
  validando: boolean;
  onValidar: () => void;
  onRechazar: () => void;
}) {
  return (
    <div data-testid="local-abierto" className="overflow-hidden rounded-[inherit]">
      <MapaDelLocal
        key={`${local.id}:${local.latitude}:${local.longitude}`}
        latitude={local.latitude}
        longitude={local.longitude}
        etiqueta={`Mapa con el punto de ${local.address}, ${local.city}`}
      />
      <div className="px-4 pb-4 pt-3">
        <Pastilla tono="gris">{local.is_main ? "Local principal" : "Sucursal"}</Pastilla>
        <h2 tabIndex={-1} data-abierto className="mt-2 break-words text-lg font-extrabold leading-tight text-ink">
          {local.company_name} · {local.name}
        </h2>
        <p className="mt-0.5 break-words text-sm text-ink-soft">
          {local.address}, {local.city}
        </p>
        <ul className="mt-3 flex flex-col gap-1.5 text-sm font-semibold text-ink">
          <li className="flex items-center gap-2">
            {local.business_verified ? (
              <>
                <CheckCircleIcon size={17} aria-hidden className="shrink-0" />
                Negocio verificado
              </>
            ) : (
              <Pastilla tono="ambar">
                Negocio sin verificar
              </Pastilla>
            )}
          </li>
          <li className="flex items-center gap-2">
            <CheckCircleIcon size={17} aria-hidden className="shrink-0" />
            {localesValidadosDe(local.company_validated_locations)}
          </li>
        </ul>
        <div className="mt-1 flex flex-wrap gap-x-5">
          <Link href={`/admin/personas/${local.company_user_id}`} className={ENLACE}>
            Ver la ficha del comercio
          </Link>
          <a href={enlaceDeBusqueda(local)} target="_blank" rel="noopener noreferrer" className={ENLACE}>
            Buscar en el mapa
          </a>
        </div>
        <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
          <Button variant="surface" fullWidth disabled={bloqueada} onClick={onRechazar} className={CLARO}>
            Rechazar
          </Button>
          <Button fullWidth disabled={bloqueada && !validando} loading={validando} onClick={onValidar}>
            Validar
          </Button>
        </div>
      </div>
    </div>
  );
}

/** La hoja de rechazar: un motivo para tocar o uno escrito. El comercio lo lee. */
export function HojaRechazo({
  abierta,
  nombre,
  mandando,
  error,
  onCerrar,
  onRechazar,
}: {
  abierta: boolean;
  nombre: string;
  mandando: boolean;
  error: string | null;
  onCerrar: () => void;
  onRechazar: (motivo: string) => void;
}) {
  const [elegido, setElegido] = useState<string | null>(null);
  const [otro, setOtro] = useState("");
  const motivo = elegido ?? otro.trim();
  return (
    <HojaDeCarga
      abierta={abierta}
      onCerrar={() => {
        if (!mandando) onCerrar();
      }}
      titulo="¿Por qué no se valida?"
      onGuardar={() => {
        if (motivoSirve(motivo)) onRechazar(motivo);
      }}
      pie={
        <>
          {error && (
            <p role="alert" className="break-words text-sm font-medium text-danger-text">
              {error}
            </p>
          )}
          {/* En rojo y no en tomate: atrás sigue «Validar», que es el de la pantalla. */}
          <Button
            type="submit"
            variant="danger"
            fullWidth
            loading={mandando}
            textoCargando="Rechazando…"
            disabled={!motivoSirve(motivo)}
            motivoApagado="Elegí un motivo o escribilo"
          >
            Rechazar local
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink-soft">{nombre} va a leer el motivo para corregirlo.</p>
      <div role="group" aria-label="Motivos" className="flex flex-col gap-2">
        {MOTIVOS_DE_RECHAZO.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={elegido === m}
            onClick={() => {
              setElegido(elegido === m ? null : m);
              setOtro("");
            }}
            className={cn(
              "min-h-12 rounded-[var(--radius-relieve)] px-4 py-2.5 text-left text-sm font-semibold text-ink ring-1 transition active:scale-[0.99]",
              elegido === m ? "bg-surface ring-2 ring-ink" : "bg-card ring-line"
            )}
          >
            {m}
          </button>
        ))}
      </div>
      <TextField
        label="Otro motivo"
        value={otro}
        onChange={(v) => {
          setOtro(v);
          setElegido(null);
        }}
        maxLength={MAX_MOTIVO}
        placeholder="Escribilo acá"
      />
    </HojaDeCarga>
  );
}
