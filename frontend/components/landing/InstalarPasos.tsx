"use client";

import type { ReactNode } from "react";
import { IosShareIcon, MoreVerticalIcon } from "./iconos";
import { useInstalar } from "@/lib/instalar";

/**
 * Cómo instalar Oído en el celular, para la pregunta frecuente "¿Cómo instalo Oído en mi
 * celular?" (hasta el 2026-10-13 era una sección propia; Julieta la pasó a
 * las preguntas para no cortar la página).
 *
 * 2026-12-13 (Julieta: "un instructivo cortito para cada sistema operativo:
 * Android, desde Chrome, los tres puntitos, instalar; iPhone, con Safari, y
 * chau. Breve, intuitivo, fácil; no algo enorme"): un renglón por celular,
 * primero el del aparato que mira, con el ícono que hay que tocar. En
 * Android, si el navegador lo ofrece, un botón instala directo. Ya
 * instalada, dice eso. Los avisos no se piden acá: la app los ofrece después
 * de la primera acción que importa (lib/push-prompt-context.tsx).
 */
export default function InstalarPasos() {
  const { plataforma, instalada, puedeInstalarDirecto, instalar } = useInstalar();
  if (instalada) {
    return <p className="pb-5 text-body text-ink-soft lg:text-lg">Ya tenés Oído instalada en este aparato.</p>;
  }

  const android = (
    <Renglon key="android" so="Android">
      En <strong className="font-semibold">Chrome</strong>, tocá <Icono><MoreVerticalIcon size={16} /></Icono> y elegí{" "}
      <Eleccion>Instalar app</Eleccion>
      {puedeInstalarDirecto && (
        <button
          type="button"
          data-cta="instalar"
          onClick={() => void instalar()}
          className="mt-3 flex h-12 items-center justify-center rounded-[var(--radius-btn)] bg-night px-6 text-base font-semibold text-white transition duration-200 active:scale-[0.96] hover:brightness-150"
        >
          Instalar Oído
        </button>
      )}
    </Renglon>
  );
  const iphone = (
    <Renglon key="iphone" so="iPhone">
      En <strong className="font-semibold">Safari</strong>, tocá <Icono><IosShareIcon size={16} /></Icono> Compartir y elegí{" "}
      <Eleccion>Agregar a inicio</Eleccion>
    </Renglon>
  );

  // Cierra con el festejo, no con una instrucción más (Julieta, 2026-12-13).
  return (
    <div className="pb-6">
      <dl className="grid gap-3">{plataforma === "iphone" ? [iphone, android] : [android, iphone]}</dl>
      <p className="mt-4 text-body font-semibold text-ink lg:text-lg">¡Listo! Ya tenés Oído en tu celular.</p>
    </div>
  );
}

function Renglon({ so, children }: { so: string; children: ReactNode }) {
  return (
    <div className="rounded-[var(--radius-card)] bg-card p-4 ring-1 ring-line">
      <dt className="font-semibold text-ink">{so}</dt>
      <dd className="mt-1 text-body text-ink-soft lg:text-lg">{children}</dd>
    </div>
  );
}

/** Lo que hay que elegir, con su punto: baja entero al renglón de abajo y sólo se parte si ni así entra (letra al doble). */
function Eleccion({ children }: { children: ReactNode }) {
  return (
    <span className="inline-block">
      <strong className="font-semibold">{children}</strong>.
    </span>
  );
}

/** El ícono tal como se ve en el teléfono, dentro de la frase. */
function Icono({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden
      className="mx-0.5 inline-grid size-7 translate-y-[0.35em] place-items-center rounded-[var(--radius-chip)] bg-surface text-primary-text ring-1 ring-line"
    >
      {children}
    </span>
  );
}
