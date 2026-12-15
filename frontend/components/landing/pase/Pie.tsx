import Link from "next/link";
import { PAGINAS_FIJAS } from "@/lib/paginas-publicas";
import { REDES } from "@/lib/redes";
import CompartirLanding from "../CompartirLanding";
import { IconoRed } from "./iconos";
import Isotipo from "./Isotipo";

/**
 * El pie, sobre el tomate y con el «oído» gigante en negro asomando desde
 * abajo, con su pin (prueba del 2026-12-15, a pedido del diseñador). El
 * gigante es un detalle, no se ve entero: asoman el pin, el palo de la «d» y
 * el arco de arriba de las letras, como en la referencia del diseñador. Todo
 * centrado (Julieta, 2026-12-13: «así se ve más prolijo»): el
 * isotipo, la marca con el rubro y la ciudad (lo que un buscador usa para
 * ubicar la página), las cuatro redes con el ícono real de cada una y, al
 * final, las páginas públicas (`lib/paginas-publicas.ts`), compartir y lo
 * legal. Las redes son las de `lib/redes.ts`, las
 * mismas de los datos estructurados; abren en otra pestaña y `rel="me"` dice
 * que la cuenta es de este sitio. Cada ícono mide 44 px para el dedo y lleva
 * el nombre de la red para el lector de pantalla.
 */
const legal = "inline-flex min-h-11 items-center px-2 underline-offset-4 hover:underline";
const DEL_BOTON =
  "[&>button]:inline-flex [&>button]:min-h-11 [&>button]:items-center [&>button]:px-2 [&>button]:underline-offset-4 [&>button:hover]:underline";

export default function Pie() {
  return (
    <footer data-nav="tomate" data-pase-detras className="relative z-10 overflow-hidden bg-pase-tomate px-4 pt-16 text-center text-black sm:px-6 sm:pt-20 lg:px-10">
      <Isotipo color="#fff" className="mx-auto h-auto w-24" />
      <p className="mt-6 text-sm sm:text-base">Personal gastronómico en Buenos Aires</p>
      <p className="mt-4 text-sm leading-snug sm:text-base">
        © 2026 Oído
        <br />
        Todos los derechos reservados.
      </p>
      {/* `role="list"` explícito: sin viñetas, Safari le saca a la lista su rol. */}
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
      <ul role="list" aria-label="Oído en redes" className="mt-6 flex justify-center gap-1 sm:gap-2">
        {REDES.map(({ nombre, url }) => (
          <li key={nombre}>
            <a
              href={url}
              target="_blank"
              rel="me noopener noreferrer"
              aria-label={`Oído en ${nombre}`}
              title={nombre}
              className="inline-flex size-11 items-center justify-center rounded-lg text-black transition-transform duration-300 hover:scale-110 motion-reduce:transition-none"
            >
              <IconoRed red={nombre} />
            </a>
          </li>
        ))}
      </ul>
      {/* Las páginas públicas (2026-12-13): le dan a Google las secciones que
          puede mostrar debajo del resultado. Arriba de lo legal, un poco más
          claras que él. */}
      <nav aria-label="Sobre Oído" className="mx-auto mt-6 grid max-w-xs grid-cols-2 justify-items-center gap-x-2 text-sm font-semibold text-black sm:flex sm:max-w-none sm:flex-wrap sm:justify-center">
        {PAGINAS_FIJAS.map((p) => (
          <Link key={p.ruta} href={p.ruta} className={legal}>
            {p.nombre}
          </Link>
        ))}
      </nav>
      {/* «Compartir» es un botón sin clases propias (lo comparte con la landing guardada): se viste desde acá. */}
      <nav aria-label="Pie" className={`mt-2 flex flex-wrap justify-center text-xs text-black sm:gap-x-2 sm:text-sm [&>button]:cursor-pointer ${DEL_BOTON}`}>
        <CompartirLanding />
        <Link href="/terminos" className={legal}>
          Términos y condiciones
        </Link>
        <Link href="/privacidad" className={legal}>
          Privacidad
        </Link>
      </nav>
      {/* El «oído» gigante: de adorno, de borde a borde y cortado bien abajo; asoman el pin, el palo de la «d» y el arco de las letras. */}
      <div aria-hidden className="pase-pie-gigante -mx-4 mt-10 overflow-hidden sm:-mx-6 sm:mt-12 lg:-mx-10">
        <div className="relative left-1/2 aspect-[720/135] w-[104%] -translate-x-1/2 overflow-hidden">
          <Isotipo decorativo color="#000" className="h-auto w-full" />
        </div>
      </div>
    </footer>
  );
}
