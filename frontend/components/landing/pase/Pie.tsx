import Link from "next/link";
import { PAGINAS_FIJAS } from "@/lib/paginas-publicas";
import { REDES } from "@/lib/redes";
import CompartirLanding from "../CompartirLanding";
import { IconoRed } from "./iconos";
import Isotipo from "./Isotipo";

/**
 * El pie, todo centrado (Julieta, 2026-12-13: «así se ve más prolijo»): el
 * isotipo, la marca con el rubro y la ciudad (lo que un buscador usa para
 * ubicar la página), las cuatro redes con el ícono real de cada una y, al
 * final, las páginas públicas (`lib/paginas-publicas.ts`), compartir y lo
 * legal. Las redes son las de `lib/redes.ts`, las
 * mismas de los datos estructurados; abren en otra pestaña y `rel="me"` dice
 * que la cuenta es de este sitio. Cada ícono mide 44 px para el dedo y lleva
 * el nombre de la red para el lector de pantalla.
 */
const legal = "inline-flex min-h-11 items-center px-2 transition-colors hover:text-white";
const DEL_BOTON =
  "[&>button]:inline-flex [&>button]:min-h-11 [&>button]:items-center [&>button]:px-2 [&>button]:transition-colors [&>button:hover]:text-white";

export default function Pie() {
  return (
    <footer data-nav="pie" data-pase-detras className="relative z-10 bg-black px-4 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-16 text-center text-white sm:px-6 lg:px-10">
      <Isotipo color="#f0eded" className="mx-auto w-48 sm:w-64" />
      <p className="mt-10 text-base leading-relaxed text-white/90 sm:text-lg">
        © 2026 Oído
        <br />
        Personal gastronómico en Buenos Aires
      </p>
      {/* `role="list"` explícito: sin viñetas, Safari le saca a la lista su rol. */}
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
      <ul role="list" aria-label="Oído en redes" className="mt-5 flex justify-center gap-3 sm:gap-5">
        {REDES.map(({ nombre, url }) => (
          <li key={nombre}>
            <a
              href={url}
              target="_blank"
              rel="me noopener noreferrer"
              aria-label={`Oído en ${nombre}`}
              title={nombre}
              className="inline-flex size-11 items-center justify-center rounded-lg text-white/75 transition-colors hover:text-white"
            >
              <IconoRed red={nombre} />
            </a>
          </li>
        ))}
      </ul>
      {/* Las páginas públicas (2026-12-13): le dan a Google las secciones que
          puede mostrar debajo del resultado. Arriba de lo legal, un poco más
          claras que él. */}
      <nav aria-label="Sobre Oído" className="mt-6 flex flex-wrap justify-center gap-x-2 text-sm font-semibold text-white/90">
        {PAGINAS_FIJAS.map((p) => (
          <Link key={p.ruta} href={p.ruta} className={legal}>
            {p.nombre}
          </Link>
        ))}
      </nav>
      {/* «Compartir» es un botón sin clases propias (lo comparte con la landing guardada): se viste desde acá. */}
      <nav aria-label="Pie" className={`mt-2 flex flex-wrap justify-center gap-x-2 text-sm text-white/75 [&>button]:cursor-pointer ${DEL_BOTON}`}>
        <CompartirLanding />
        <Link href="/terminos" className={legal}>
          Términos y condiciones
        </Link>
        <Link href="/privacidad" className={legal}>
          Privacidad
        </Link>
      </nav>
    </footer>
  );
}
