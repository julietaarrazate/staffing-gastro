"use client";

// Las hojas de «Nuevo turno»: cada renglón abre la suya (dibujo 15). El
// horario usa `Horas` tal cual y va en la pantalla.

import Link from "next/link";
import { useId, useState, type CSSProperties } from "react";
import estilos from "./pedir.module.css";
import { Pastilla } from "@/components/admin/PiezasPersonas";
import { BotonPaso, Button, CuadroMas, CuadroOficio, HojaDeCarga, PesosInput, Renglon, Renglones } from "@/components/ui";
import { ChevronRightIcon } from "@/components/icons";
import { cn } from "@/lib/cn";
import { formatearPesos } from "@/lib/pesos";
import { formatArs } from "@/lib/format";
import { ESTADOS, type Local } from "@/lib/locales";
import { NOMBRE_DEL_SECTOR, PUESTOS_A_LA_VISTA, puestosDelSector, SECTORES } from "@/lib/pedir-turno";
import { sectorDelPuesto } from "@/lib/sector-del-puesto";
import { SKILL_LABELS, WORKER_SKILLS, type WorkerSkill } from "@/lib/types";
import { formatDuration } from "@/lib/datetime";

/** El cuadradito del oficio con el color de su sector. */
export function CuadroDelPuesto({ puesto, size = "sm" }: { puesto: WorkerSkill; size?: "sm" | "lg" }) {
  return <CuadroOficio position={puesto} size={size} className={cn(estilos.deSector, estilos[sectorDelPuesto(puesto) ?? "salon"])} />;
}

const LISTO = (
  <Button type="submit" fullWidth>
    Listo
  </Button>
);

/** «¿Qué puesto?»: por sector. Tocar uno lo elige y cierra. */
export function HojaPuestoTurno({
  abierta,
  onCerrar,
  puesto,
  onElegir,
}: {
  abierta: boolean;
  onCerrar: () => void;
  puesto: WorkerSkill | null;
  onElegir: (puesto: WorkerSkill) => void;
}) {
  const [todos, setTodos] = useState(false);
  const visible = (p: WorkerSkill) => todos || PUESTOS_A_LA_VISTA.includes(p) || p === puesto;
  return (
    <HojaDeCarga abierta={abierta} onCerrar={onCerrar} titulo="¿Qué puesto?" onGuardar={onCerrar} ancha pie={LISTO}>
      {SECTORES.map((sector) => (
        <div key={sector} role="group" aria-label={NOMBRE_DEL_SECTOR[sector]} className={estilos[sector]}>
          <p className={estilos.sectorTitulo}>
            <i aria-hidden="true" />
            {NOMBRE_DEL_SECTOR[sector]}
          </p>
          <div className={estilos.puestos}>
            {puestosDelSector(sector)
              .filter(visible)
              .map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={p === puesto}
                  onClick={() => {
                    onElegir(p);
                    onCerrar();
                  }}
                >
                  <CuadroDelPuesto puesto={p} size="lg" />
                  {SKILL_LABELS[p]}
                </button>
              ))}
          </div>
        </div>
      ))}
      {!todos && (
        <button
          type="button"
          onClick={() => setTodos(true)}
          className="min-h-11 self-start text-sm font-bold underline underline-offset-4"
        >
          Ver los {WORKER_SKILLS.length}
        </button>
      )}
    </HojaDeCarga>
  );
}

/** Cuánto suben o bajan − y +. */
const PASO_DEL_PAGO = 5000;

/** «Pago por el turno»: el número grande; se corre con − y + o se escribe. */
export function HojaPago({
  abierta,
  onCerrar,
  pago,
  onPago,
  minutos,
  ultimo,
}: {
  abierta: boolean;
  onCerrar: () => void;
  /** Canónico («70000»). */
  pago: string;
  onPago: (pago: string) => void;
  minutos: number | null;
  /** Lo que pagó la última vez por este puesto. */
  ultimo: number | null;
}) {
  const id = useId();
  // Con − o + el campo se vuelve a armar: si no, se queda con lo tecleado.
  const [vez, setVez] = useState(0);
  const monto = Number(pago) || 0;
  const correr = (cuanto: number) => {
    onPago(String(Math.max(0, monto + cuanto) || ""));
    setVez((v) => v + 1);
  };
  const porHora = minutos && monto > 0 ? Math.round(monto / (minutos / 60)) : null;
  return (
    <HojaDeCarga abierta={abierta} onCerrar={onCerrar} titulo="Pago por el turno" onGuardar={onCerrar} pie={LISTO}>
      <div className={estilos.filaPago}>
        <div>
        <BotonPaso signo="menos" aria-label="Bajar el pago" aria-disabled={monto <= 0} onClick={() => monto > 0 && correr(-PASO_DEL_PAGO)} />
        <div className={estilos.cajaMonto}>
          <label
            htmlFor={id}
            className={cn(estilos.monto, "foco-contenedor rounded-[var(--radius-input)]")}
            style={{ "--largo": Math.max(6, formatearPesos(pago).length) } as CSSProperties}
          >
            <span aria-hidden="true">$</span>
            <PesosInput
              key={vez}
              id={id}
              aria-label="Pago por la jornada, en pesos"
              value={pago}
              onChange={onPago}
              placeholder="48.000"
              focoContenedor
            />
          </label>
        </div>
        <BotonPaso signo="mas" aria-label="Subir el pago" onClick={() => correr(PASO_DEL_PAGO)} />
        </div>
      </div>
      <div className="text-center text-sm text-ink-soft" data-testid="pago-detalle">
        {porHora !== null && minutos !== null && (
          <p>
            {formatDuration(minutos)} · {formatArs(porHora)} la hora
          </p>
        )}
        {ultimo !== null && <p>La última vez pagaste {formatArs(ultimo)}</p>}
        <p>Es por la jornada completa, no por hora.</p>
      </div>
    </HojaDeCarga>
  );
}

/** «¿En cuál local?», cuando hay más de uno. */
export function HojaLugar({
  abierta,
  onCerrar,
  locales,
  elegido,
  obligatorio,
  onElegir,
}: {
  abierta: boolean;
  onCerrar: () => void;
  locales: Local[];
  elegido: string | null;
  obligatorio: boolean;
  onElegir: (id: string) => void;
}) {
  const nombre = useId();
  return (
    <HojaDeCarga abierta={abierta} onCerrar={onCerrar} titulo="¿En cuál local?" onGuardar={onCerrar} pie={LISTO}>
      <div role="radiogroup" aria-label="Tus locales" className={estilos.locales}>
        {locales.map((local) => {
          const apagado = obligatorio && local.status !== "validado";
          return (
            <label key={local.id} data-apagado={apagado ? "" : undefined}>
              <input
                type="radio"
                name={nombre}
                checked={local.id === elegido}
                disabled={apagado}
                onChange={() => onElegir(local.id)}
              />
              <span className="min-w-0 flex-1 break-words">
                <b className="block">{local.name}</b>
                <span className="block text-sm text-ink-soft">{local.address}</span>
              </span>
              {(obligatorio || local.status === "validado") && (
                <Pastilla tono={ESTADOS[local.status].tono}>{ESTADOS[local.status].rotulo}</Pastilla>
              )}
            </label>
          );
        })}
      </div>
      {obligatorio && locales.some((l) => l.status === "rechazado") && (
        <p className="text-sm text-ink-soft">
          Un local rechazado se corrige en{" "}
          <Link href="/profile/locales" className="font-bold underline">
            Tus locales
          </Link>
          .
        </p>
      )}
      <Renglones etiqueta="Sumar un local">
        <Renglon
          href="/profile/locales"
          icono={<CuadroMas />}
          titulo="Sumar otro local"
          detalle="Se carga en tu perfil y lo validamos"
          derecha={<ChevronRightIcon size={18} aria-hidden="true" />}
        />
      </Renglones>
    </HojaDeCarga>
  );
}
