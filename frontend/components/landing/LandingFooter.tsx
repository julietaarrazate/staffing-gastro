import Link from "next/link";
import { PAGINAS_FIJAS } from "@/lib/paginas-publicas";
import Filete from "./Filete";
import BancoDeNubes from "./Nubes";
import CompartirLanding from "./CompartirLanding";

/**
 * El final. Cierra el panel de cielo que empieza en «¿Te falta alguien hoy?»
 * (`.landing-cierre` arriba, `.landing-firma` abajo): la palabra «oído»
 * fileteada, **entera** y con sus adornos de cuerpo (la misma `firma` de la
 * pantalla de bienvenida), apoyada sobre un banco de nubes como el del
 * inicio; y sobre las nubes, una fila con las páginas públicas y otra con lo
 * legal y el ©.
 *
 * 2026-11-18, segunda vuelta (Julieta: "queda raro ese oído cortado y abajo
 * una tarjeta llena de cosas, quizás con términos y privacidad es
 * suficiente"). Antes la palabra iba gigante y cortada por el borde, y
 * debajo había un panel aparte con seis links (azul hondo en la primera
 * vuelta del híbrido, blanco antes). Los otros caminos (Precios, Para
 * trabajar, Preguntas, Ingresar) ya están en el encabezado y en la página.
 * El Sol de Mayo se fue en la primera vuelta; sigue en `Filete.tsx`.
 */
export default function LandingFooter() {
  return (
    <footer className="landing-firma">
      <BancoDeNubes id="landing-final" className="landing-firma-nubes" />
      <Filete palabra="oído" tam="marca" className="landing-firma-palabra" />
      <div className="landing-pie-fila">
        {/* Las páginas públicas (2026-12-13): una fila discreta arriba de lo
            legal. Le dan a Google las secciones que puede mostrar debajo del
            resultado, y a quien llega, una explicación sin entrar a la app. */}
        <nav aria-label="Sobre Oído" className="landing-pie-secciones flex flex-wrap justify-center gap-x-5 gap-y-0">
          {PAGINAS_FIJAS.map((p) => (
            <Link key={p.ruta} href={p.ruta}>
              {p.nombre}
            </Link>
          ))}
        </nav>
        <nav aria-label="Pie" className="flex flex-wrap justify-center gap-x-5 gap-y-1">
          {/* Un link directo para pasar la página (Julieta, 2026-11-18): acá,
              con lo legal, para que esté sin llamar la atención. */}
          <CompartirLanding />
          <Link href="/terminos">Términos y condiciones</Link>
          <Link href="/privacidad">Privacidad</Link>
        </nav>
        {/* La marca, el rubro y la ciudad: lo que un buscador usa para ubicar
            la página (Julieta, 2026-11-18). El nombre de la titular está en
            Términos y Privacidad (`lib/legal.ts`), no acá. */}
        {/* En el celular no entra en un renglón: se parte en el punto, que
            ahí se esconde, y no en medio de la frase. */}
        <p className="flex flex-col items-center gap-x-1.5 min-[400px]:flex-row">
          <span>© 2026 Oído</span>
          <span aria-hidden className="hidden min-[400px]:inline">
            ·
          </span>
          <span>Personal gastronómico en Buenos Aires</span>
        </p>
      </div>
    </footer>
  );
}
