import Reveal from "../Reveal";
import { QuieroTrabajar } from "./Botones";
import { PUESTOS, TURNOS } from "./datos";

/**
 * «Turnos cerca tuyo, cuando quieras»: la parte de quien trabaja, sobre el
 * tomate, con su ancla de siempre (`#trabajar`). Arriba pasa una cinta con
 * los puestos (decorativa); abajo, tres turnos con el pago a la vista. Los
 * locales son de ejemplo y la lista lo dice.
 */
export default function Turnos() {
  return (
    <section id="trabajar" aria-labelledby="trabajar-titulo" data-nav="tomate" className="relative z-10 w-full overflow-hidden bg-pase-tomate py-20 sm:py-28">
      <div aria-hidden className="pase-cinta pase-tiza flex w-max select-none text-6xl leading-none text-black/15 sm:text-8xl">
        {[0, 1].map((k) => (
          <span key={k} className="flex shrink-0">
            {PUESTOS.map((x) => (
              <span key={x} className="px-6">
                {x} /
              </span>
            ))}
          </span>
        ))}
      </div>

      <div className="mx-auto mt-10 grid max-w-7xl items-end gap-10 px-4 sm:mt-14 sm:px-6 lg:grid-cols-2 lg:px-10">
        <Reveal>
          <h2 id="trabajar-titulo" className="pase-tiza text-5xl tracking-tight text-white sm:text-6xl lg:text-7xl">
            Turnos cerca tuyo, cuando quieras
          </h2>
          <div className="mt-8">
            <QuieroTrabajar cta="trabajar" tono="oscuro" />
          </div>
        </Reveal>

        <Reveal delay={150}>
          {/* `role="list"` explícito: sin viñetas, Safari le saca a la lista su rol. */}
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
          <ul role="list" className="pase-turnos flex flex-col gap-2 rounded-2xl bg-pase-papel p-2">
            <li className="pase-letra-comanda px-5 pb-0.5 pt-2 text-xs uppercase tracking-[0.2em] text-black/75">Ejemplo</li>
            {TURNOS.map((t) => (
              <li key={t.puesto} data-turno className="flex items-center justify-between gap-4 rounded-xl bg-white px-5 py-4">
                <div>
                  <p className="text-xl font-bold tracking-tight text-black sm:text-2xl">{t.puesto}</p>
                  <p className="mt-1 text-sm text-black/70 sm:text-base">{t.donde}</p>
                </div>
                <p data-pago className="pase-letra-comanda text-lg font-bold tabular-nums text-black sm:text-xl">
                  {t.pago}
                </p>
              </li>
            ))}
            <li className="px-5 py-2 text-sm text-black/75">Te paga el local, directo y sin comisión.</li>
          </ul>
        </Reveal>
      </div>
    </section>
  );
}
