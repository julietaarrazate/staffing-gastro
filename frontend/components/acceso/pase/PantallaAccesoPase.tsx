"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/cn";
import { useEsCompu } from "@/lib/use-es-compu";
import Isotipo from "@/components/landing/pase/Isotipo";
import { LETRAS_PASE } from "@/components/landing/pase/letras";
import { useBarraDelCelular } from "@/components/landing/pase/useBarraDelCelular";
import PantallaAcceso from "../PantallaAcceso";
import BarraAccesoPase from "./BarraAccesoPase";

/**
 * La cáscara de las pantallas de acceso (`/login`, `/register`, `/recuperar`,
 * `/restablecer`, `/verificar-email`) con la estética de la landing «Pase»
 * (ADR-0038, 2026-12-14): arriba el negro con la foto del riel de comandas,
 * el «oído» en blanco y el título en tiza con la raya tomate; debajo, la hoja
 * con el formulario. De día la hoja es el papel de la landing; de noche,
 * oscura. Es el primer paso para acercar la app a la landing: el resto de la
 * app sigue celeste, y la bienvenida conserva `../PantallaAcceso`.
 *
 * En la compu (desde `lg`) usa la misma grilla de tarjetas de
 * `PantallaAcceso` (ADR-0033): el título y la bajada sobre el lienzo, la
 * tarjeta del formulario y, al lado, la tarjeta negra con la foto y la frase
 * de Oído. Los tres puntos van sólo en «Crear cuenta»: quien vuelve a
 * ingresar ya sabe qué es.
 *
 * Los colores no se escriben en cada pieza: `.acceso-pase` (en
 * `app/globals.css`) cambia los mismos tokens que usa la app (`--color-ink`,
 * `--color-card`, `--suave-campo`…), así que los campos, las teclas, la
 * casilla y los botones compartidos se visten solos.
 *
 * Con sesión, «Confirmá tu email» se ve adentro de la app, entre sus barras:
 * ahí sigue con la cáscara celeste.
 */
export default function PantallaAccesoPase({
  titulo,
  bajada,
  columnas = "6-6",
  children,
}: {
  titulo: string;
  /** Una línea debajo del título. */
  bajada?: string;
  /** Cuántas de las 12 columnas ocupa cada tarjeta en la compu, la del formulario primero. */
  columnas?: "6-6" | "7-5";
  children: ReactNode;
}) {
  const { user } = useAuth();
  const pathname = usePathname();
  const esCompu = useEsCompu();
  const adentro = Boolean(user) && pathname === "/verificar-email";
  useBarraDelCelular(!adentro);
  if (adentro) {
    return (
      <PantallaAcceso titulo={titulo} bajada={bajada}>
        {children}
      </PantallaAcceso>
    );
  }

  // La raya va sólo debajo de la última palabra, como en la landing.
  const palabras = titulo.split(" ");
  const ultima = palabras.pop();
  return (
    <div className={cn(LETRAS_PASE, "acceso-pase")}>
      {/* La barra negra, sólo en la compu y sin sesión (con sesión va la de la app). */}
      {esCompu && !user && <BarraAccesoPase />}
      <div
        data-columnas={columnas}
        className={cn(
          "acceso acceso-compu mx-auto flex max-w-md flex-col md:mb-0 md:min-h-0 md:max-w-[28rem] md:px-4 md:pb-10 md:pt-8",
          // Sin sesión no hay encabezado en el celular; desde `lg`, la barra negra, de 61 px.
          "-mb-[var(--chrome-bottom)] min-h-[calc(100dvh-var(--chrome-top))] lg:mb-0 lg:min-h-[calc(100dvh-3.8125rem)]"
        )}
      >
        <div className="acceso-cielo acceso-pase-arriba px-5 pb-[3.25rem] pt-4 md:rounded-t-[24px] md:px-6 md:pt-6">
          <span className="acceso-pase-foto lg:hidden" aria-hidden />
          <Link href="/" aria-label="Inicio" className="inline-flex min-h-11 items-center rounded-lg lg:hidden">
            <Isotipo color="#ffffff" className="w-[5.25rem]" />
          </Link>
          <h1 className="acceso-pase-titulo break-words" data-largo={titulo.length > 14 ? "" : undefined}>
            {palabras.length > 0 && `${palabras.join(" ")} `}
            <span className="acceso-pase-raya">
              {ultima}
              <Raya />
            </span>
          </h1>
          {bajada && <p className="acceso-pase-bajada break-words">{bajada}</p>}
        </div>
        {/* La tarjeta de Oído, sólo en la compu y sin sesión. */}
        {!user && (
          <div className="acceso-lateral acceso-pase-lateral hidden lg:flex">
            <span className="acceso-pase-foto" aria-hidden />
            <p className="acceso-pase-frase">
              Turnos de gastronomía{" "}
              <span className="acceso-pase-raya">
                en CABA
                <Raya />
              </span>
            </p>
            {pathname === "/register" && (
              <ul className="acceso-pase-puntos">
                {PUNTOS.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="hoja acceso-hoja -mt-6 flex flex-1 flex-col px-5 pb-6 pt-6 md:px-6">
          <div className="flex flex-1 flex-col">{children}</div>
        </div>
      </div>
    </div>
  );
}

/** El subrayado a mano de la landing, en tomate. */
function Raya() {
  return (
    <svg viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden>
      <path
        d="M3 7 C 38 3, 74 9, 112 5 S 172 4, 197 7"
        fill="none"
        stroke="var(--color-pase-tomate)"
        strokeWidth="6"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** Lo que es Oído, sólo en la compu y sólo en «Crear cuenta». */
const PUNTOS = [
  "El comercio publica el turno en un minuto y elige a quién va.",
  "Quien trabaja elige el turno y sabe cuánto cobra antes de ir.",
  "Se ve quién tiene la identidad verificada.",
] as const;
