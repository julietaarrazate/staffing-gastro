import { formatArs, plural } from "@/lib/format";
import {
  avisoOtroDia,
  esOtroDia,
  horarioConDia,
  totalPagar,
  totalPersonas,
  type RolEvento,
} from "@/lib/evento";
import { SKILL_LABELS } from "@/lib/types";
import { formatShiftDayLong, formatShiftTime, localInputToArgentinaISO } from "@/lib/datetime";
import { resolverHorario } from "@/lib/turno-horario";

const tramo = (desde: string, hasta: string) =>
  `${formatShiftTime(localInputToArgentinaISO(desde))} → ${formatShiftTime(localInputToArgentinaISO(hasta))}`;

/**
 * La comanda del evento: cuándo, dónde, un renglón por puesto (cantidad × pago)
 * y los totales. Va en el último paso y, en la compu, en el costado desde el
 * principio (lo que falta lo dice).
 */
export default function ComandaEvento({
  nombre,
  startAt,
  endAt,
  lugar,
  roles,
  extras,
}: {
  nombre: string;
  startAt: string;
  endAt: string;
  lugar: string | null;
  roles: RolEvento[];
  extras: string[];
}) {
  const horario = resolverHorario(startAt, endAt);
  const cuando = horario.valido
    ? `${formatShiftDayLong(localInputToArgentinaISO(startAt))} · ${tramo(startAt, horario.fin)}`
    : null;
  const todoPago = roles.length > 0 && roles.every((r) => Number(r.payAmount) > 0);
  return (
    <div>
      <p className="break-words text-lg font-extrabold leading-tight text-ink">
        {nombre.trim() || <span className="text-ink-soft">Sin nombre todavía</span>}
      </p>
      <p className="mt-1 text-sm text-ink-soft first-letter:uppercase">{cuando ?? "Día y horario sin definir"}</p>
      <p className="break-words text-sm text-ink-soft">{lugar ?? "Lugar sin definir"}</p>
      <ul className="mt-2">
        {roles.map((r) => {
          const propio = r.propio ? resolverHorario(r.startAt, r.endAt) : null;
          const monto = Number(r.payAmount);
          return (
            <li key={r.key} className="flex items-start justify-between gap-3 py-1.5">
              <span className="min-w-0">
                <span className="block text-sm font-bold text-ink">
                  {r.count} × {SKILL_LABELS[r.position]}
                </span>
                <span className="block text-xs text-ink-soft">
                  {monto > 0 ? `${formatArs(monto)} por persona` : "Sin pago"}
                </span>
                {propio?.valido && (
                  <span className="block text-xs font-semibold text-ink">{horarioConDia(r.startAt, propio.fin)}</span>
                )}
                {propio && esOtroDia(r.startAt, startAt, endAt) && (
                  <span className="block text-xs font-bold text-warning-text">{avisoOtroDia(r.startAt)}</span>
                )}
              </span>
              {monto > 0 && (
                <span className="shrink-0 text-sm font-bold tabular-nums text-ink">{formatArs(monto * r.count)}</span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-1.5 flex items-baseline justify-between gap-3 border-t-2 border-dashed border-line pt-2.5">
        <span className="text-sm font-bold text-ink">{plural(totalPersonas(roles), "persona", "personas")}</span>
        {todoPago && (
          <span data-testid="comanda-total" className="text-2xl font-extrabold tabular-nums tracking-tight text-ink">
            <span className="sr-only">Total en pagos: </span>
            {formatArs(totalPagar(roles))}
          </span>
        )}
      </p>
      {extras.length > 0 && (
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
