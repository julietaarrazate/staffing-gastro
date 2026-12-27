"use client";

import { useId, useState } from "react";
import { BotonPaso, Button, CuadroOficio, GrillaOficios, HojaDeCarga, PesosInput } from "@/components/ui";
import Horas from "@/components/turno/Horas";
import { armarCuando, diaCompleto, esDia, partesDe } from "@/lib/cuando";
import { avisoDelPuesto, igualAlEvento, type RolEvento } from "@/lib/evento";
import { formatArs, plural } from "@/lib/format";
import { SKILL_LABELS, type WorkerSkill } from "@/lib/types";
import { resolverHorario } from "@/lib/turno-horario";

const ROTULO = "text-sm font-semibold text-ink/70";

/** Lo que se está cargando de un puesto que todavía no está en el evento. */
export interface PuestoNuevo {
  position: WorkerSkill | null;
  count: number;
  payAmount: string;
}
export const PUESTO_NUEVO: PuestoNuevo = { position: null, count: 1, payAmount: "" };

/**
 * Un puesto del evento, en una hoja corta como «Cargar vencimiento»: cuál (por
 * su ícono), cuántas personas y cuánto se paga. Uno que ya está se corrige en
 * el momento; uno nuevo entra con «Sumar».
 */
export default function HojaPuesto({
  abierta,
  onCerrar,
  rol,
  nuevo,
  onNuevo,
  onSumar,
  onCambiar,
  onSacar,
  tope,
  inicioDelEvento,
  finDelEvento,
}: {
  abierta: boolean;
  onCerrar: () => void;
  /** El que se corrige; sin él, se suma uno nuevo. */
  rol: RolEvento | null;
  nuevo: PuestoNuevo;
  onNuevo: (nuevo: PuestoNuevo) => void;
  onSumar: (puesto: WorkerSkill, cuantos: number, pago: string) => void;
  onCambiar: (cambio: Partial<RolEvento>) => void;
  onSacar: () => void;
  /** Cuántas personas puede tener este puesto, contando el tope del evento. */
  tope: number;
  inicioDelEvento: string;
  finDelEvento: string;
}) {
  const id = useId();
  const [intentado, setIntentado] = useState(false);
  const { position, count, payAmount } = rol ?? nuevo;
  const poner = (cambio: { count?: number; payAmount?: string }) => (rol ? onCambiar(cambio) : onNuevo({ ...nuevo, ...cambio }));
  const faltaPuesto = intentado && !position;
  const faltaPago = intentado && !(Number(payAmount) > 0);
  const nombre = position ? SKILL_LABELS[position] : "";

  function cerrar() {
    setIntentado(false);
    onCerrar();
  }

  return (
    <HojaDeCarga
      abierta={abierta}
      onCerrar={cerrar}
      titulo={rol ? nombre : "Sumar un puesto"}
      onGuardar={() => {
        if (!position || !(Number(payAmount) > 0)) {
          setIntentado(true);
          return;
        }
        if (!rol) onSumar(position, count, payAmount);
        cerrar();
      }}
      pie={
        <Button type="submit" fullWidth>
          {rol ? "Listo" : "Sumar al evento"}
        </Button>
      }
    >
      {!rol && (
        <div>
          <p className={`${ROTULO} mb-2`}>Puesto</p>
          <GrillaOficios
            etiqueta="Puesto"
            elegidos={position ? [position] : []}
            onTocar={(puesto) => onNuevo({ ...nuevo, position: puesto })}
          />
          {faltaPuesto && (
            <p role="alert" className="mt-1.5 text-sm text-danger-text">
              Elegí un puesto.
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <span className="flex items-center gap-3">
          {rol && <CuadroOficio position={rol.position} />}
          <span className={ROTULO}>¿Cuántas personas?</span>
        </span>
        <span className="flex items-center gap-1">
          <BotonPaso signo="menos" aria-label="Una persona menos" aria-disabled={count <= 1} onClick={() => count > 1 && poner({ count: count - 1 })} />
          <span aria-live="polite" data-testid="cuantos" className="min-w-10 text-center text-h2 font-extrabold tabular-nums text-ink">
            {count}
          </span>
          <BotonPaso signo="mas" aria-label="Una persona más" aria-disabled={count >= tope} onClick={() => count < tope && poner({ count: count + 1 })} />
        </span>
      </div>
      <div>
        <label htmlFor={`${id}-pago`} className={ROTULO}>
          Pago a cada persona
        </label>
        <span className="campo foco-contenedor mt-1.5 flex min-h-[48px] items-center gap-1.5 rounded-[var(--radius-input)] bg-surface px-4 ring-1 ring-line">
          <span aria-hidden="true" className="text-h3 font-bold text-ink-soft">
            $
          </span>
          <PesosInput
            key={rol?.key ?? "nuevo"}
            id={`${id}-pago`}
            value={payAmount}
            onChange={(pago) => poner({ payAmount: pago })}
            placeholder="25.000"
            focoContenedor
            className="min-w-0 flex-1 bg-transparent text-h3 font-bold tabular-nums text-ink outline-none"
          />
        </span>
        {faltaPago ? (
          <p role="alert" className="mt-1.5 text-sm text-danger-text">
            Escribí cuánto se paga.
          </p>
        ) : (
          count > 1 &&
          Number(payAmount) > 0 && (
            <p className="mt-1.5 text-sm text-ink-soft">
              {formatArs(count * Number(payAmount))} entre {plural(count, "persona", "personas")}.
            </p>
          )
        )}
      </div>
      {rol && (
        <>
          <OtroHorario rol={rol} nombre={nombre} inicioDelEvento={inicioDelEvento} finDelEvento={finDelEvento} onCambiar={onCambiar} />
          <button
            type="button"
            onClick={() => {
              cerrar();
              onSacar();
            }}
            className="min-h-[44px] self-start text-sm font-bold text-danger-text underline underline-offset-4"
          >
            Sacar del evento
          </button>
        </>
      )}
    </HojaDeCarga>
  );
}

/** El que entra a otra hora que el evento: sus horas arrancan con las del evento. */
function OtroHorario({
  rol,
  nombre,
  inicioDelEvento,
  finDelEvento,
  onCambiar,
}: {
  rol: RolEvento;
  nombre: string;
  inicioDelEvento: string;
  finDelEvento: string;
  onCambiar: (cambio: Partial<RolEvento>) => void;
}) {
  const evento = resolverHorario(inicioDelEvento, finDelEvento);
  // Sin un horario válido del evento no hay qué copiar: sólo queda el que ya
  // tiene uno propio (lo trae el asistente).
  if (!evento.valido && !rol.propio) return null;
  const boton = "min-h-[44px] self-start text-sm font-bold text-ink underline underline-offset-4";
  if (!rol.propio) {
    return (
      <button
        type="button"
        onClick={() => onCambiar({ propio: true, startAt: inicioDelEvento, endAt: evento.fin, sigueAlEvento: true })}
        className={boton}
      >
        Entra a otra hora
      </button>
    );
  }
  const horario = resolverHorario(rol.startAt, rol.endAt);
  const aviso = avisoDelPuesto(rol.startAt, rol.endAt, inicioDelEvento, finDelEvento);
  const partes = partesDe(rol.startAt, rol.endAt);
  const valor = { ...partes, dia: partes.dia || inicioDelEvento.slice(0, 10) };
  const cambiar = (nuevo: typeof valor) => {
    const { inicio, fin } = armarCuando(nuevo);
    onCambiar({ startAt: inicio, endAt: fin, sigueAlEvento: igualAlEvento(inicio, fin, inicioDelEvento, finDelEvento) });
  };
  return (
    <div role="group" aria-label={`Horario de ${nombre}`} data-testid="horario-propio" className="flex flex-col gap-3 border-t border-line pt-4">
      <Horas id={`horario-${rol.key}`} nombre={nombre} valor={valor} onCambiar={cambiar} errores={[horario.errorInicio, horario.errorFin]} />
      <label className="flex flex-wrap items-center justify-between gap-x-3">
        <span className={ROTULO}>
          Día<span className="sr-only"> de este puesto</span>
          {valor.dia && <span className="block text-ink first-letter:uppercase">{diaCompleto(valor.dia)}</span>}
        </span>
        <input
          type="date"
          value={valor.dia}
          max="9999-12-31"
          onChange={(e) => esDia(e.target.value) && cambiar({ ...valor, dia: e.target.value })}
          className="campo min-h-[44px] rounded-[var(--radius-input)] bg-surface px-3 text-base text-ink outline-none ring-1 ring-line"
        />
      </label>
      {aviso && (
        <p data-testid="otro-dia" className="rounded-[10px] bg-warning-tint px-2.5 py-1.5 text-sm font-bold text-warning-text">
          {aviso}
        </p>
      )}
      <button type="button" onClick={() => onCambiar({ propio: false, startAt: "", endAt: "", sigueAlEvento: false })} className={boton}>
        Usar el horario del evento
      </button>
    </div>
  );
}
