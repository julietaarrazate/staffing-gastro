"use client";

import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { FilaQueSeAbre, SinFoto } from "@/components/ui";
import { CheckIcon, MapPinIcon } from "@/components/icons";
import HojitaFecha from "@/components/turno/HojitaFecha";
import { AvisoPagoBajo, ARO_DEL_AVISO } from "@/components/employer/TurnoPanel";
import { pistaDelTurno } from "@/components/ShiftActions";
import { buscandoSinNadie } from "@/lib/alcance";
import { elegibles, lineaDeInvitaciones, soloSinVerificar } from "@/lib/invitaciones";
import { formatPayCompact, payView } from "@/lib/pay";
import { formatShiftTime } from "@/lib/datetime";
import { diaCortoArgentina, diaEnPalabras } from "@/lib/semana";
import { sectorDelPuesto } from "@/lib/sector-del-puesto";
import { SKILL_ACCENT } from "@/lib/skill-style";
import { useNow } from "@/lib/use-now";
import { SKILL_LABELS, type Shift, type WorkerSkill } from "@/lib/types";
import { estadoDelEvento, type EventoDelPanel, type PuestoDelEvento } from "@/lib/eventos-del-panel";
import estilos from "./evento-panel.module.css";

const VERDE = "text-success-text";
const AMBAR = "text-[color:var(--estado-ambar-tinta)]";
const CARAS_A_LA_VISTA = 3;

/**
 * Un evento en el Panel del comercio: una sola tarjeta que se abre
 * (2027-01-01). Cerrada dice el día, el nombre, el horario y cuánto falta;
 * abierta, un renglón por puesto (el que sigue buscando gente se abre con las
 * acciones de siempre de cada uno de esos turnos), el lugar, el total, «Ver
 * postulantes» y, abajo y discreto, «Cancelar evento».
 */
export default function EventoPanel({
  evento,
  abierto,
  onAbierto,
  puestoAbierto,
  onPuesto,
  enfocado,
  resaltado,
  acciones,
  compu = false,
  puedeCancelar,
  onCancelar,
  onVerSemana,
}: {
  evento: EventoDelPanel;
  abierto: boolean;
  onAbierto: (abierto: boolean) => void;
  puestoAbierto: (puesto: WorkerSkill) => boolean;
  onPuesto: (puesto: WorkerSkill, abierto: boolean) => void;
  /** El turno al que se llegó por un aviso o un enlace. */
  enfocado: string | null;
  resaltado: string | null;
  /** Las acciones de siempre de un turno (`ShiftActions`). */
  acciones: (shift: Shift) => ReactNode;
  compu?: boolean;
  /** Hay algún puesto que se puede cancelar y no hay otra acción en curso. */
  puedeCancelar: boolean;
  onCancelar: () => void;
  /** Sólo en «Más adelante»: salta a la semana del evento. */
  onVerSemana?: () => void;
}) {
  const estado = estadoDelEvento(evento);
  const personas = `por ${evento.total} ${evento.total === 1 ? "persona" : "personas"}`;
  // Con alguien ya elegido, esos turnos tienen su tarjeta en la semana del evento.
  const hayAparte = evento.deSuSemana.size > evento.absorbidos.size;
  return (
    <section
      data-testid="evento-panel"
      data-evento={evento.id}
      aria-label={`Evento ${evento.nombre}`}
      className="turno-fila scroll-mt-24 p-3 lg:border lg:border-line"
    >
      <FilaQueSeAbre
        abierta={abierto}
        onCambiar={onAbierto}
        como="h3"
        cabecera={
          <>
            <HojitaFecha dia={evento.dia} />
            <span className="min-w-0 flex-1">
              <span className="block text-body font-extrabold text-ink [overflow-wrap:anywhere]">{evento.nombre}</span>
              <span className="block text-caption font-normal text-ink">
                {evento.rango ?? (
                  <>
                    {diaEnPalabras(evento.dia)} · {formatShiftTime(evento.inicio)} → {formatShiftTime(evento.fin)}
                  </>
                )}
              </span>
              <span
                data-testid="evento-estado"
                className={`mt-0.5 flex items-center gap-1.5 text-caption font-bold ${estado.completo ? VERDE : AMBAR}`}
              >
                {estado.completo ? (
                  <CheckIcon size={14} aria-hidden />
                ) : (
                  <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-current" />
                )}
                {estado.texto}
              </span>
            </span>
          </>
        }
        claseCuerpo={compu ? "lg:grid lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-start lg:gap-x-8" : undefined}
      >
        {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- sin viñetas, Safari le saca el rol de lista */}
        <ul role="list" className="mt-3 border-t border-line">
          {evento.puestos.map((p) => (
            <Puesto
              key={p.puesto}
              p={p}
              abierto={puestoAbierto(p.puesto)}
              onAbierto={(v) => onPuesto(p.puesto, v)}
              enfocado={enfocado}
              resaltado={resaltado}
              acciones={acciones}
              compu={compu}
            />
          ))}
        </ul>
        <div>
          <div className="flex min-h-[44px] items-center gap-3 border-b border-dashed border-line py-2.5">
            <span aria-hidden className={`${estilos.cuadro} text-ink`}>
              <MapPinIcon size={20} />
            </span>
            <p className="min-w-0 flex-1 text-fila font-bold text-ink [overflow-wrap:anywhere]">{evento.lugar}</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <p className="text-fila font-bold text-ink">
              Total
              <span className="block text-caption font-normal text-ink-soft">{personas}</span>
            </p>
            <p className="text-titulo font-black tracking-tight text-ink" data-testid="evento-total">
              {evento.totalPago}
            </p>
          </div>
          {evento.paraPostulantes && (
            <Link
              href={`/shifts/${evento.paraPostulantes.id}/candidates`}
              className="boton boton-quieto flex min-h-[48px] w-full items-center justify-center px-4 text-sm font-bold"
            >
              Ver postulantes
            </Link>
          )}
          {onVerSemana && hayAparte && (
            <button
              type="button"
              onClick={onVerSemana}
              className="boton boton-quieto mt-2 flex min-h-[48px] w-full items-center justify-center px-4 text-sm font-bold"
            >
              Ver esa semana
            </button>
          )}
          {evento.cancelable && (
            <button
              type="button"
              onClick={onCancelar}
              disabled={!puedeCancelar}
              aria-label={`Cancelar el evento ${evento.nombre}`}
              className="mt-1 flex min-h-[44px] w-full items-center justify-center text-sm font-bold text-danger-text hover:underline disabled:opacity-50"
            >
              Cancelar evento
            </button>
          )}
        </div>
      </FilaQueSeAbre>
    </section>
  );
}

function Puesto({
  p,
  abierto,
  onAbierto,
  enfocado,
  resaltado,
  acciones,
  compu,
}: {
  p: PuestoDelEvento;
  abierto: boolean;
  onAbierto: (abierto: boolean) => void;
  enfocado: string | null;
  resaltado: string | null;
  acciones: (shift: Shift) => ReactNode;
  compu: boolean;
}) {
  const { Icon } = SKILL_ACCENT[p.puesto];
  const sector = sectorDelPuesto(p.puesto);
  const faltan = p.total - p.cubiertos;
  // Con varios turnos buscando, abierto va un bloque por turno, cada uno con
  // sus acciones; cerrado, el renglón lleva al que trajo hasta acá.
  const turno = p.buscando.find((s) => s.id === enfocado) ?? p.buscando[0] ?? null;
  const varios = p.buscando.length > 1;
  const marcado = p.buscando.find((s) => s.id === resaltado);
  const caras = p.confirmados.slice(0, CARAS_A_LA_VISTA);
  const masCaras = p.confirmados.length - caras.length;
  // Los huecos sólo al lado de alguien: sin nadie, «0 de 3» ya lo dice.
  const huecos = caras.length > 0 && masCaras === 0 ? Math.min(faltan, CARAS_A_LA_VISTA - caras.length) : 0;
  const extras = [p.propinas && "propinas", p.comida && "comida"].filter(Boolean) as string[];

  const cabecera = (
    <>
      <span
        aria-hidden
        className={`${estilos.cuadro} ${estilos.oficio}`}
        style={{ "--del-oficio": `var(--sector-${sector ?? "gris"})` } as CSSProperties}
      >
        <Icon size={20} />
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="min-w-[min(100%,6rem)] flex-1">
          <span className="block text-fila font-bold text-ink [overflow-wrap:anywhere]">
            {SKILL_LABELS[p.puesto]}
            {p.urgente && <span className="ml-2 text-xs font-bold text-danger-text">Urgente</span>}
          </span>
          {p.cuando && <span className="block text-caption font-normal text-ink">{p.cuando}</span>}
          <span className="block text-caption font-normal text-ink-soft">
            {p.pago}
            {extras.length > 0 && ` + ${extras.join(" + ")}`}
          </span>
        </span>
        {caras.length > 0 && (
          <span className="flex shrink-0 items-center">
            <span className="sr-only">Confirmaron: {p.confirmados.map((s) => s.worker_name ?? "una persona").join(", ")}. </span>
            {caras.map((s) => (
              <span key={s.id} aria-hidden className={estilos.cara}>
                <SinFoto nombre={s.worker_name} id={s.worker_profile_id ?? s.id} tamano={28} />
              </span>
            ))}
            {masCaras > 0 && <span aria-hidden className="ml-1 text-xs font-bold text-ink-soft">+{masCaras}</span>}
            {Array.from({ length: huecos }, (_, i) => (
              <span key={i} aria-hidden className={`${estilos.cara} ${estilos.hueco}`} />
            ))}
          </span>
        )}
        <span className="ml-auto shrink-0 text-right">
          <span className="block text-body font-extrabold text-ink">
            {p.cubiertos} de {p.total}
          </span>
          {faltan > 0 ? (
            <span className={`block text-caption font-bold ${AMBAR}`}>{faltan === 1 ? "falta 1" : `faltan ${faltan}`}</span>
          ) : (
            <span className={`flex items-center justify-end gap-1 text-caption font-bold ${VERDE}`}>
              <CheckIcon size={13} aria-hidden /> Completo
            </span>
          )}
        </span>
      </span>
    </>
  );

  return (
    <li
      data-testid="evento-puesto"
      data-puesto={p.puesto}
      data-shift-id={varios && abierto ? undefined : turno?.id}
      className={`scroll-mt-24 border-b border-line ${marcado && !(varios && abierto) ? `${ARO_DEL_AVISO} -outline-offset-2!` : ""}`}
    >
      {turno ? (
        <FilaQueSeAbre abierta={abierto} onCambiar={onAbierto} cabecera={cabecera} flecha="chica" claseBoton="py-2.5">
          {/* `key` por turno: la hoja «Más» abierta sobre uno que deja de estar
              se cierra, no pasa al siguiente. */}
          {p.buscando.map((s, i) => (
            <div
              key={s.id}
              data-testid="evento-turno"
              data-shift-id={varios ? s.id : undefined}
              className={`scroll-mt-24 ${varios ? "border-t border-line pt-2" : ""} ${
                varios && resaltado === s.id ? `${ARO_DEL_AVISO} -outline-offset-2!` : ""
              }`}
            >
              {varios && <QueTurnoEs turno={s} lugar={i + 1} />}
              <Acciones turno={s} acciones={acciones} compu={compu} />
            </div>
          ))}
        </FilaQueSeAbre>
      ) : (
        <div className="flex min-h-[44px] items-center gap-3 py-2.5">
          {cabecera}
          {/* El lugar de la flecha, para que los números queden alineados. */}
          <span aria-hidden className="w-4 shrink-0" />
        </div>
      )}
    </li>
  );
}

/** El encabezado de cada bloque cuando el puesto tiene más de un turno buscando. */
function QueTurnoEs({ turno, lugar }: { turno: Shift; lugar: number }) {
  const dia = diaCortoArgentina(turno.start_at);
  const n = turno.pending_applicants_count ?? 0;
  return (
    <div className="pb-1">
      <h4 className="text-sm font-bold text-ink">Lugar {lugar}</h4>
      <p className="text-caption text-ink">
        {dia.corto} {dia.numero} · {formatShiftTime(turno.start_at)} → {formatShiftTime(turno.end_at)} ·{" "}
        <span className="font-bold">{formatPayCompact(turno)}</span>
      </p>
      <p className="text-caption text-ink-soft">
        {n === 0 ? "Sin postulantes todavía" : n === 1 ? "Se postuló 1" : `Se postularon ${n}`}
      </p>
    </div>
  );
}

/** Lo que despliega un puesto: el aviso del turno y sus acciones de siempre. */
function Acciones({ turno, acciones, compu }: { turno: Shift; acciones: (shift: Shift) => ReactNode; compu: boolean }) {
  const now = useNow(30_000);
  const nota = payView(turno).note;
  // En la compu las acciones van compactas y sin su línea: se dice acá.
  let linea = "";
  if (compu) {
    const n = elegibles(turno);
    const invitaciones = lineaDeInvitaciones(turno);
    linea =
      pistaDelTurno(turno, now, true) ||
      (n > 0
        ? `${n} ${n === 1 ? "postulante" : "postulantes"}`
        : soloSinVerificar(turno)
          ? "Postulantes sin verificar la identidad"
          : buscandoSinNadie(turno));
    if (invitaciones) linea += ` · ${invitaciones}`;
  }
  return (
    <div className="flex flex-col gap-2.5 pb-3 pt-1">
      {nota && <p className="text-xs font-medium text-ink-soft">{nota}</p>}
      <AvisoPagoBajo shift={turno} />
      {linea && <p className="text-sm text-ink-soft">{linea}</p>}
      {acciones(turno)}
    </div>
  );
}
