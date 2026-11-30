import { formatShiftStartPhrase } from "@/lib/datetime";
import type { EstaSemana } from "@/lib/panel-comercio";
import { SKILL_LABELS } from "@/lib/types";

/**
 * La tarjeta «Esta semana» del Panel del comercio en la compu (ADR-0032,
 * revisión del 2026-11-30): los tres números de la semana que se ve (Turnos /
 * Cubiertos / Por cubrir) con la línea de los que esperan que la persona
 * confirme; con la semana vacía, el próximo turno o «No hay turnos por
 * delante». Antes era una tarjeta de vidrio en el cielo; ahora es una tarjeta
 * suave en la hoja: arriba de la columna del costado desde `lg` y arriba de la
 * lista en tablet. En el celular no se muestra (el cielo ya cuenta el día).
 */
export default function TarjetaSemana({
  semana,
  rotulo,
  vacio,
  now,
  className = "",
}: {
  semana: EstaSemana;
  /** «Esta semana», o «Esa semana» si se mira otra. */
  rotulo: string;
  /** El primer día: ningún turno todavía. */
  vacio: boolean;
  /** El reloj de la pantalla: «hoy»/«mañana» igual que en el vacío de la hoja. */
  now?: Date;
  className?: string;
}) {
  return (
    <section data-testid="panel-semana" aria-label={rotulo} className={`tarjeta-suave panel-semana p-4 2xl:p-5 ${className}`}>
      <h2 className="text-caption font-bold text-ink-soft">{rotulo}</h2>
      {semana.turnos > 0 ? (
        <>
          <dl className="mt-3 grid grid-cols-3 gap-3">
            {[
              ["turnos", semana.turnos, "Turnos"],
              ["cubiertos", semana.cubiertos, "Cubiertos"],
              ["por-cubrir", semana.porCubrir, "Por cubrir"],
            ].map(([id, n, etiqueta]) => (
              <div key={id} className="flex flex-col-reverse justify-end gap-1">
                <dt className="text-caption font-semibold text-ink-soft">{etiqueta}</dt>
                <dd data-testid={`panel-semana-${id}`} className="text-pantalla font-extrabold leading-none tabular-nums tracking-tight text-ink">
                  {n}
                </dd>
              </div>
            ))}
          </dl>
          {semana.sinConfirmar > 0 && (
            <p className="mt-3 text-caption font-semibold text-ink-soft" data-testid="panel-semana-sin-confirmar">
              {semana.sinConfirmar === 1
                ? "1 espera que la persona confirme"
                : `${semana.sinConfirmar} esperan que la persona confirme`}
            </p>
          )}
        </>
      ) : (
        <p className="mt-1 max-w-[68ch] text-fila font-bold leading-snug text-ink" data-testid="panel-semana-vacia">
          {semana.proximo
            ? `Próximo turno: ${formatShiftStartPhrase(semana.proximo.start_at, now)} · ${SKILL_LABELS[semana.proximo.position]}`
            : vacio
              ? "Todavía no publicaste turnos"
              : "No hay turnos por delante"}
        </p>
      )}
    </section>
  );
}
