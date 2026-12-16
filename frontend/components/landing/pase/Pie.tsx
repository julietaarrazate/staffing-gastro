import Link from "next/link";
import { REDES } from "@/lib/redes";
import CompartirLanding from "../CompartirLanding";
import { IconoRed } from "./iconos";
import Isotipo from "./Isotipo";
import PinVivo from "./PinVivo";

/**
 * El pie, sobre el tomate y con el «oído» gigante en negro asomando desde
 * abajo, con su pin (prueba del 2026-12-15, a pedido del diseñador). El
 * gigante es un detalle, no se ve entero: asoman el pin, el palo de la «d» y
 * el arco de arriba de las letras, como en la referencia del diseñador. Todo
 * centrado (Julieta, 2026-12-13: «así se ve más prolijo»): el
 * isotipo, la marca con el rubro y la ciudad (lo que un buscador usa para
 * ubicar la página), las cuatro redes con el ícono real de cada una y, al
 * final, compartir y lo legal (las páginas públicas pasaron al menú de arriba
 * el 2026-12-15, a prueba). Las redes son las de `lib/redes.ts`, las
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
      {/* Mientras este se ve, el encabezado guarda el suyo (`data-pase-logo`), igual que al inicio. */}
      <div data-pase-logo className="mx-auto w-24">
        <Isotipo color="#fff" className="h-auto w-full" />
      </div>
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
      {/* «Compartir» es un botón sin clases propias (lo comparte con la landing guardada): se viste desde acá. */}
      <nav aria-label="Pie" className={`mt-4 flex flex-wrap justify-center text-xs text-black sm:gap-x-2 sm:text-sm [&>button]:cursor-pointer ${DEL_BOTON}`}>
        <CompartirLanding />
        <Link href="/terminos" className={legal}>
          Términos y condiciones
        </Link>
        <Link href="/privacidad" className={legal}>
          Privacidad
        </Link>
      </nav>
      {/* El «oído» gigante: de adorno, de borde a borde y cortado bien abajo; asoman el pin, el palo de la «d» y el arco de las letras.
          La caja deja aire arriba (40 de los 720 del dibujo) para que el pin caiga sin cortarse; ese aire se monta sobre el margen. */}
      <div aria-hidden className="pase-pie-gigante pointer-events-none -mx-4 mt-10 overflow-hidden sm:-mx-6 sm:mt-12 lg:-mx-10">
        <PinVivo className="relative left-1/2 -mt-[5.78%] aspect-[720/175] w-[104%] -translate-x-1/2 overflow-hidden pt-[5.78%]">
          <Isotipo decorativo ondas color="#000" className="h-auto w-full overflow-visible" />
        </PinVivo>
      </div>
    </footer>
  );
}
