import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeftIcon } from "@/components/icons";
import IndiceLegal from "@/components/legal/IndiceLegal";
import { LEGAL_LAST_UPDATED } from "@/lib/legal";

/**
 * La cáscara de `/terminos` y `/privacidad` con el diseño de la app (dirección
 * suave, ADR-0028): el cielo corto con la vuelta y el título, y el texto en
 * la hoja; en la compu, con el índice lateral fijo.
 *
 * Hasta el 2026-11-26 las dos páginas tenían el aspecto de antes (fondo
 * papel, una tarjeta y el título con la letra de la landing). Se llegaba a
 * ellas desde la landing; ahora el cartel «Actualizamos los Términos» manda
 * ahí desde adentro de la app y el salto de estilo se notaba (Julieta). El
 * texto no cambia.
 */
export default function PaginaLegal({
  titulo,
  otra,
  children,
}: {
  titulo: string;
  /** El link del pie a la otra página legal. */
  otra: { href: string; pregunta: string; nombre: string };
  children: ReactNode;
}) {
  // ADR-0032: desde `md` el cielo es una franja de borde a borde y la hoja mide
  // la grilla; desde `lg`, el índice ocupa 3 columnas y el texto, a 640 px de
  // ancho de lectura, arranca en la cuarta.
  return (
    <div className="estilo-suave pagina-compu pantalla-compu lienzo-compu mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col md:min-h-[calc(100dvh-var(--chrome-top))]">
      {/* ADR-0033 (2026-12-08): desde `lg` el cielo es el encabezado de una fila sobre el
          lienzo (`.cielo-compu`: la vuelta, el título y la fecha), la hoja deja de serlo
          (`.hoja-tarjetas`) y quedan dos tarjetas en la grilla: el índice (3 columnas, pegado
          arriba) y el texto (9, a ancho de lectura). Sólo la disposición: el texto no cambia. */}
      <div className="app-cielo cielo-limpio cielo-franja cielo-compu px-4 pb-12 pt-4 md:pt-5">
        <Link href="/" aria-label="Volver al inicio" className="boton-vidrio vuelta-compu legal-vuelta h-11 w-11">
          <ChevronLeftIcon size={18} />
        </Link>
        <h1 className="titulo-pantalla encabezado-compu-titulo mt-4 break-words">{titulo}</h1>
        <p className="encabezado-compu-bajada mt-1 text-sm font-medium">{LEGAL_LAST_UPDATED}</p>
      </div>
      <div className="hoja hoja-grilla hoja-tarjetas -mt-7 flex-1 px-4 pb-8 pt-6 md:flex-none md:px-8 md:pb-10 md:pt-8">
        <div className="md:grid md:grid-cols-8 md:gap-6 lg:grid-cols-12 lg:gap-5">
          <IndiceLegal />
          <div
            id="cuerpo-legal"
            className="legal-cuerpo-compu min-w-0 md:col-span-8 md:max-w-[40rem] lg:col-span-9 lg:col-start-4 lg:max-w-none"
          >
            {children}
            <p className="mt-10 text-sm text-ink-soft">
              {otra.pregunta}{" "}
              <Link href={otra.href} className="font-semibold text-primary-text underline underline-offset-2">
                {otra.nombre}
              </Link>
              ?
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
