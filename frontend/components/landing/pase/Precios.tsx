import Reveal from "../Reveal";
import { PRECIOS } from "@/lib/paginas-publicas";
import { LeerMas, NecesitoPersonal, QuieroTrabajar } from "./Botones";

/**
 * PRECIOS. Dos tarjetas, una por cada público, con la misma forma: rótulo,
 * palabra y botón, sin bajadas que repitan (Julieta, 2026-12-13: «sin esos
 * micro subtítulos»). La comisión por turno, que es cero, no va en una
 * tarjeta aparte: va en el rótulo del local, que es a quien le importa.
 *
 * Sin montos desde el 2026-12-12: los planes para comercios se anuncian más
 * adelante y la cuenta del local es la forma de enterarse. `data-nosnippet`:
 * la descripción del resultado de Google es la de la portada
 * (`app/page.tsx`), no un recorte de esta sección.
 */
const tarjeta = "flex flex-col overflow-hidden rounded-2xl p-6 sm:p-7";
const cuanto = "mt-2 text-5xl font-black leading-none tracking-tight sm:text-6xl xl:text-7xl";

export default function Precios() {
  return (
    <section id="precios" aria-labelledby="precios-titulo" data-nav="claro" data-nosnippet="" className="relative z-10 w-full bg-pase-claro px-4 py-20 sm:px-3 sm:py-28">
      <div className="mx-auto max-w-7xl">
        <Reveal>
          <h2 id="precios-titulo" className="pase-titulo px-2 text-black sm:px-3 lg:px-7">
            Precios
          </h2>
        </Reveal>
        <div className="mt-10 grid gap-2 sm:gap-3 md:grid-cols-2">
          <Reveal>
            <article data-precio="local" className={`${tarjeta} h-full bg-black text-white`}>
              <h3 className="text-lg font-semibold text-white/85">Planes para el local, sin comisión por turno</h3>
              <p className={cuanto}>Pronto</p>
              <div className="mt-8">
                <NecesitoPersonal cta="precios" />
              </div>
            </article>
          </Reveal>
          <Reveal delay={100}>
            <article data-precio="trabajo" className={`${tarjeta} h-full bg-white text-black`}>
              <h3 className="text-lg font-semibold text-black/75">Para quien trabaja</h3>
              <p className={cuanto}>Gratis</p>
              <div className="mt-8">
                <QuieroTrabajar cta="precios-trabajo" tono="oscuro" />
              </div>
            </article>
          </Reveal>
        </div>
        <p className="mt-4 px-2 sm:px-3 lg:px-7">
          <LeerMas href={PRECIOS.ruta} tono="claro">
            Ver más sobre precios
          </LeerMas>
        </p>
      </div>
    </section>
  );
}
