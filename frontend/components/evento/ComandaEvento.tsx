import { formatArs, plural } from "@/lib/format";
import {
  avisoDelPuesto,
  horarioConDia,
  totalPagar,
  totalPersonas,
  type RolEvento,
} from "@/lib/evento";
import { SKILL_LABELS } from "@/lib/types";
import { formatDuration, formatShiftTime, localInputToArgentinaISO } from "@/lib/datetime";
import { resolverHorario } from "@/lib/turno-horario";
import { diaCompleto, diaDeSemana, sumarDias } from "@/lib/cuando";
import { CuadroOficio } from "@/components/ui";
import HojitaFecha from "@/components/turno/HojitaFecha";
import { CuadroDelPuesto } from "@/components/turno/HojasDelTurno";

const hora = (local: string) => formatShiftTime(localInputToArgentinaISO(local));

/**
 * La comanda del evento: cuándo, dónde y un renglón por puesto. En el costado
 * de la compu lleva además el nombre, los totales y los extras (en el celular
 * eso ya está en el bloque negro y en las fichas).
 */
export default function ComandaEvento({
  nombre,
  startAt,
  endAt,
  lugar,
  roles,
  extras,
  conTotal = false,
  unSoloTurno = false,
}: {
  /** Sin nombre (`undefined`) no va su renglón. */
  nombre?: string;
  startAt: string;
  endAt: string;
  lugar: string | null;
  roles: RolEvento[];
  extras?: string[];
  /** El total al pie, aunque el nombre esté en otro lado. */
  conTotal?: boolean;
  /** «Tu turno»: un solo puesto, sin cantidades, y abajo «Pago por el turno». */
  unSoloTurno?: boolean;
}) {
  const horario = resolverHorario(startAt, endAt);
  const dia = horario.valido ? startAt.slice(0, 10) : "";
  const diaFin = horario.valido ? horario.fin.slice(0, 10) : "";
  const todoPago = roles.length > 0 && roles.every((r) => Number(r.payAmount) > 0);
  return (
    <div>
      {nombre !== undefined && (
        <p className="mb-3 break-words text-lg font-extrabold leading-tight">
          {nombre.trim() || <span className="opacity-70">Sin nombre todavía</span>}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {dia && <HojitaFecha dia={dia} />}
        <div className="min-w-[min(8rem,100%)] flex-1 text-xs text-ink-soft">
          {horario.valido ? (
            <>
              <p className="text-body-strong font-extrabold text-ink">
                <span className="sr-only">{diaCompleto(dia)}: </span>
                <span aria-hidden="true">{diaDeSemana(dia)} · </span>
                {hora(startAt)} → {hora(horario.fin)}
              </p>
              {diaFin !== dia && (
                <p>
                  Termina el {diaDeSemana(sumarDias(dia, 1)).toLowerCase()} {Number(diaFin.slice(8, 10))}
                </p>
              )}
            </>
          ) : (
            <p className="text-sm font-bold text-ink">Día y horario sin definir</p>
          )}
          <p className="break-words">{lugar ?? "Lugar sin definir"}</p>
        </div>
      </div>
      {roles.length > 0 && (
        <ul className="mt-2.5 border-t-2 border-dashed border-line pt-1">
          {roles.map((r) => {
            const propio = r.propio ? resolverHorario(r.startAt, r.endAt) : null;
            const monto = Number(r.payAmount);
            const aviso = r.propio ? avisoDelPuesto(r.startAt, r.endAt, startAt, endAt) : null;
            return (
              <li key={r.key} className="flex flex-wrap items-center gap-x-2.5 py-1.5">
                {unSoloTurno ? <CuadroDelPuesto puesto={r.position} /> : <CuadroOficio position={r.position} />}
                <span className="min-w-[min(7rem,100%)] flex-1">
                  <span className="block break-words text-body-strong font-extrabold text-ink">
                    {unSoloTurno ? SKILL_LABELS[r.position] : `${r.count} × ${SKILL_LABELS[r.position]}`}
                  </span>
                  <span className="block text-xs text-ink-soft">
                    {unSoloTurno
                      ? ["1 persona", horario.valido && horario.minutos != null ? formatDuration(horario.minutos) : null]
                          .filter(Boolean)
                          .join(" · ")
                      : monto > 0
                        ? `${formatArs(monto)} por persona`
                        : "Sin pago"}
                  </span>
                  {propio?.valido && (
                    <span className="block text-xs font-bold text-ink">{horarioConDia(r.startAt, propio.fin)}</span>
                  )}
                  {aviso && <span className="block text-xs font-bold text-warning-text">{aviso}</span>}
                </span>
                {monto > 0 && !unSoloTurno && (
                  <span className="ml-auto text-base font-black tabular-nums text-ink">{formatArs(monto * r.count)}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {unSoloTurno && (
        <p className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 border-t-2 border-dashed border-line pt-2.5">
          <span className="text-sm font-bold text-ink">Pago por el turno</span>
          <span data-testid="comanda-total" className="text-2xl font-extrabold tabular-nums tracking-tight text-ink">
            {roles[0] && Number(roles[0].payAmount) > 0 ? formatArs(Number(roles[0].payAmount)) : "Sin definir"}
          </span>
        </p>
      )}
      {(conTotal || nombre !== undefined) && (
        <p className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 border-t-2 border-dashed border-line pt-2.5">
          <span className="text-sm font-bold text-ink">{plural(totalPersonas(roles), "persona", "personas")}</span>
          {todoPago && (
            <span data-testid="comanda-total" className="text-2xl font-extrabold tabular-nums tracking-tight text-ink">
              <span className="sr-only">Total en pagos: </span>
              {formatArs(totalPagar(roles))}
            </span>
          )}
        </p>
      )}
      {extras && extras.length > 0 && (
        <p className="mt-2.5 flex flex-wrap gap-1.5">
          {extras.map((x) => (
            <span key={x} className="chip-suave">
              {x}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
