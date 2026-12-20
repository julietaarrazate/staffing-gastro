"use client";

// «Cómo habilitarlo»: el único texto que explica por qué el micrófono o los
// avisos no andan y qué hacer (lib/capacidades.ts). Va en lugar de un botón que
// no va a funcionar. Sin acento de color: no es la acción de la pantalla, es
// ayuda; sin culpar a la persona ni usar jerga.

import {
  sePuedeUsar,
  textoDeCapacidad,
  type Capacidad,
  type CapacidadLeida,
} from "@/lib/capacidades";

// Para que las pruebas encuentren cada explicación sin depender del texto.
const TESTID: Record<string, string> = {
  "microfono:sin_soporte": "dictado-sin-soporte",
  "microfono:denegado": "dictado-error",
  "microfono:sin_conexion": "dictado-sin-conexion",
};

interface Props {
  capacidad: Capacidad;
  /** Lo que devuelve `useCapacidad`. */
  lectura: Pick<CapacidadLeida, "estado" | "plataforma" | "instalada">;
  /** Cierra la frase del micrófono: «escribilo», «escribí el pedido»… */
  alternativa?: string;
  className?: string;
  testId?: string;
}

export default function ComoHabilitarlo({
  capacidad,
  lectura: { estado, plataforma, instalada },
  alternativa,
  className = "text-xs text-ink-soft",
  testId,
}: Props) {
  if (sePuedeUsar(estado)) return null;
  const texto = textoDeCapacidad(capacidad, estado, plataforma, instalada, alternativa);
  if (!texto) return null;
  return (
    <p
      role="status"
      data-testid={testId ?? TESTID[`${capacidad}:${estado}`] ?? "como-habilitarlo"}
      data-capacidad={capacidad}
      data-estado={estado}
      className={className}
    >
      {texto.titulo && <strong className="font-semibold text-ink">{texto.titulo} </strong>}
      {texto.cuerpo}
    </p>
  );
}
