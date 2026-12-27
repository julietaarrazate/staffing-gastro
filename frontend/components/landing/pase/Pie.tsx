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
 * el arco de arriba de las letras, como en la referencia del diseñador.
 * Primero, el isotipo, la marca con el rubro y la ciudad (lo que un buscador
 * usa para ubicar la página), los derechos y el aviso de que lo que se ve es
 * inventado (Julieta, 2026-12-27: las tarjetas dicen «Identidad verificada» y
 * muestran un puntaje); después, las cuatro redes con el
 * ícono real de cada una, compartir y lo legal (las páginas públicas pasaron
 * al menú de arriba el 2026-12-15, a prueba). En celular y tablet va todo
 * centrado (Julieta, 2026-12-13: «así se ve más prolijo»); en la compu, lo
 * primero contra el margen izquierdo y lo demás contra el derecho (Julieta,
 * 2026-12-24). Las redes son las de `lib/redes.ts`, las
 * mismas de los datos estructurados; abren en otra pestaña y `rel="me"` dice
 * que la cuenta es de este sitio. Cada ícono mide 44 px para el dedo y lleva
 * el nombre de la red para el lector de pantalla.
 */
const legal = "inline-flex min-h-11 items-center px-2 underline-offset-4 hover:underline";
const DEL_BOTON =
  "[&>button]:inline-flex [&>button]:min-h-11 [&>button]:items-center [&>button]:px-2 [&>button]:underline-offset-4 [&>button:hover]:underline";

export default function Pie() {
  return (
    <footer data-nav="tomate" data-pase-detras className="relative z-10 overflow-hidden bg-pase-tomate px-(--pase-margen) pt-16 text-center text-black sm:pt-20 lg:text-left">
      <div className="lg:flex lg:items-end lg:justify-between lg:gap-10">
        <div>
          {/* Mientras este se ve, el encabezado guarda el suyo (`data-pase-logo`), igual que al inicio. */}
          <div data-pase-logo className="mx-auto w-24 lg:mx-0">
            <Isotipo color="#fff" className="h-auto w-full" />
          </div>
          <p className="mt-6 text-sm sm:text-base">Personal gastronómico en Buenos Aires</p>
          <p className="mt-4 text-sm leading-snug sm:text-base">
            © 2026 Oído
            <br />
            Todos los derechos reservados.
          </p>
          <p className="mt-4 text-sm leading-snug sm:text-base">Las personas, los locales y los pagos que ves son de ejemplo.</p>
        </div>
        <div className="lg:-mb-3">
          {/* `role="list"` explícito: sin viñetas, Safari le saca a la lista su rol. */}
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
          <ul role="list" aria-label="Oído en redes" className="mt-6 flex justify-center gap-1 sm:gap-2 lg:-mr-2.5 lg:justify-end">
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
          <nav aria-label="Pie" className={`mt-4 flex flex-wrap justify-center text-xs text-black sm:gap-x-2 sm:text-sm lg:-mr-2 lg:justify-end [&>button]:cursor-pointer ${DEL_BOTON}`}>
            <CompartirLanding />
            <Link href="/terminos" className={legal}>
              Términos y condiciones
            </Link>
            <Link href="/privacidad" className={legal}>
              Privacidad
            </Link>
          </nav>
        </div>
      </div>
      {/* El «oído» gigante: de adorno, de borde a borde y cortado bien abajo; asoman el pin, el palo de la «d» y el arco de las letras.
          El recorte (`clip-path`) corta abajo y a los lados, pero deja aire arriba para que el pin caiga y salte sin cortarse. */}
      <div aria-hidden className="pase-pie-gigante pointer-events-none -mx-(--pase-margen) mt-10 overflow-x-clip sm:mt-12">
        <PinVivo className="relative left-1/2 aspect-[720/133] min-h-0 w-[104%] -translate-x-1/2 [clip-path:inset(-60%_0_0_0)]">
          <Isotipo decorativo ondas color="#000" className="h-auto w-full overflow-visible" />
        </PinVivo>
      </div>
    </footer>
  );
}
