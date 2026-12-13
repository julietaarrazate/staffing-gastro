"use client";

import { useState, type ReactNode } from "react";
import { IosShareIcon, MoreVerticalIcon, SquarePlusIcon } from "./iconos";
import { useInstalar, type EstadoInstalar, type Plataforma } from "@/lib/instalar";

/**
 * Cómo instalar Oído en el celular, para la pregunta frecuente "¿Cómo la bajo
 * al celular?" (hasta el 2026-10-13 era una sección propia; Julieta la pasó a
 * las preguntas para no cortar la página).
 *
 * 2026-12-13 (Julieta: "que se separe, más didáctico, cómo instalarlo en
 * Android y cómo en iPhone; mostrar el paso del navegador, Safari en uno,
 * los tres puntitos en el otro"): en el celular, dos pestañas, iPhone y
 * Android, abierta la del aparato que mira (en la compu, Android, que es el
 * más común acá; lado a lado no entraban los dibujos). El primer paso nombra el navegador y cada paso lleva un dibujo
 * chico del celular con el lugar marcado (hechos acá, sin capturas de Apple
 * ni de Google). En Android, si el navegador lo ofrece, un botón instala
 * directo. Ya instalada, dice eso. Los avisos no se piden acá: la app los
 * ofrece después de la primera acción que importa (lib/push-prompt-context.tsx).
 */
export default function InstalarPasos() {
  const estado = useInstalar();
  if (estado.instalada) {
    return <p className="pb-5 text-body text-ink-soft lg:text-lg">Ya tenés Oído instalada en este aparato.</p>;
  }
  // `key`: la pestaña de arranque se decide recién al montar (el servidor no
  // sabe en qué aparato está), así que se vuelve a armar cuando se sabe.
  return (
    <div className="pb-6">
      <Pasos key={estado.plataforma ?? "sin-saber"} estado={estado} />
    </div>
  );
}

type Camino = "iphone" | "android";

function caminoInicial(plataforma: Plataforma | null): Camino {
  return plataforma === "iphone" ? "iphone" : "android";
}

function Pasos({ estado }: { estado: EstadoInstalar }) {
  const { plataforma, puedeInstalarDirecto, instalar } = estado;
  const [camino, setCamino] = useState<Camino>(caminoInicial(plataforma));

  const iphone: Paso[] = [
    {
      texto: (
        <>
          Abrí oido.com.ar en <strong className="font-semibold">Safari</strong>
        </>
      ),
      dibujo: "safari-barra",
    },
    {
      texto: (
        <>
          Tocá <Icono><IosShareIcon size={16} /></Icono> <strong className="font-semibold">Compartir</strong>, en la barra
          de abajo. Si no lo ves, está dentro de <strong className="font-semibold">···</strong>
        </>
      ),
      dibujo: "safari-compartir",
    },
    {
      texto: (
        <>
          Bajá y elegí <Icono><SquarePlusIcon size={16} /></Icono> <strong className="font-semibold">Agregar a inicio</strong>
        </>
      ),
      dibujo: "hoja-agregar",
    },
    {
      texto: (
        <>
          Tocá <strong className="font-semibold">Agregar</strong>, arriba a la derecha
        </>
      ),
      dibujo: "agregar",
    },
    { texto: <>Abrí Oído desde el ícono nuevo</>, dibujo: "inicio" },
  ];

  const android: Paso[] = puedeInstalarDirecto
    ? [
        {
          texto: (
            <button
              type="button"
              data-cta="instalar"
              onClick={() => void instalar()}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-[var(--radius-btn)] bg-night px-6 text-base font-semibold text-white transition duration-200 active:scale-[0.96] hover:brightness-150"
            >
              Instalar Oído
            </button>
          ),
        },
        { texto: <>Abrí Oído desde el ícono nuevo</>, dibujo: "inicio" },
      ]
    : [
        {
          texto: (
            <>
              Abrí oido.com.ar en <strong className="font-semibold">Chrome</strong>
            </>
          ),
          dibujo: "chrome-barra",
        },
        {
          texto: (
            <>
              Tocá <Icono><MoreVerticalIcon size={16} /></Icono> los tres puntitos, arriba a la derecha
            </>
          ),
          dibujo: "chrome-puntos",
        },
        {
          texto: (
            <>
              Elegí <strong className="font-semibold">Instalar app</strong> o{" "}
              <strong className="font-semibold">Agregar a la pantalla principal</strong>
            </>
          ),
          dibujo: "chrome-menu",
        },
        { texto: <>Abrí Oído desde el ícono nuevo</>, dibujo: "inicio" },
      ];

  const PESTANAS: { id: Camino; nombre: string }[] = [
    { id: "iphone", nombre: "iPhone" },
    { id: "android", nombre: "Android" },
  ];

  return (
    <div>
      <div role="tablist" aria-label="Tu celular" className="mb-4 grid grid-cols-2 gap-2 sm:max-w-sm">
        {PESTANAS.map((p) => {
          const elegida = camino === p.id;
          return (
            <button
              key={p.id}
              type="button"
              role="tab"
              id={`instalar-tab-${p.id}`}
              aria-selected={elegida}
              aria-controls={`instalar-panel-${p.id}`}
              onClick={() => setCamino(p.id)}
              className={`min-h-11 rounded-full text-base font-semibold ring-1 transition duration-200 ${
                elegida ? "bg-night text-white ring-night" : "bg-card text-ink ring-line"
              }`}
            >
              {p.nombre}
            </button>
          );
        })}
      </div>
      <div className="grid gap-4">
        <ListaPasos id="iphone" titulo="iPhone · desde Safari" pasos={iphone} visible={camino === "iphone"} />
        <ListaPasos id="android" titulo="Android · desde Chrome" pasos={android} visible={camino === "android"} />
        {plataforma === "compu" && (
          <p className="text-body text-ink-soft">Entrá a oido.com.ar desde el celular y seguí estos pasos.</p>
        )}
      </div>
    </div>
  );
}

type Dibujo =
  | "safari-barra"
  | "safari-compartir"
  | "hoja-agregar"
  | "agregar"
  | "chrome-barra"
  | "chrome-puntos"
  | "chrome-menu"
  | "inicio";

type Paso = { texto: ReactNode; dibujo?: Dibujo };

function ListaPasos({ id, titulo, pasos, visible }: { id: Camino; titulo: string; pasos: Paso[]; visible: boolean }) {
  return (
    <div
      role="tabpanel"
      id={`instalar-panel-${id}`}
      aria-labelledby={`instalar-tab-${id}`}
      hidden={!visible}
    >
      {/* La pestaña ya dice cuál es; el título queda para el lector de
          pantalla. */}
      <h3 className="sr-only">
        {titulo}
      </h3>
      <ol className="grid gap-3">
        {pasos.map((p, i) => (
          <li key={i} className="flex items-center gap-3 rounded-[var(--radius-card)] bg-card p-4 text-body text-ink ring-1 ring-line lg:text-lg">
            <span
              aria-hidden
              className="grid size-7 shrink-0 place-items-center rounded-full bg-night font-mono text-caption font-medium text-white"
            >
              {i + 1}
            </span>
            <span className="min-w-0 flex-1">{p.texto}</span>
            {p.dibujo && <Celu dibujo={p.dibujo} />}
          </li>
        ))}
      </ol>
    </div>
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

/**
 * Un celular chico, de líneas, con el lugar que hay que tocar marcado en el
 * color de acento. Esquemático a propósito: dice *dónde*, no copia la
 * pantalla de Apple ni la de Google.
 */
function Celu({ dibujo }: { dibujo: Dibujo }) {
  const marca = "var(--color-primary)";
  const linea = "var(--color-line)";
  return (
    <svg aria-hidden width="40" height="72" viewBox="0 0 40 72" className="shrink-0 text-ink-soft" fill="none">
      <rect x="1" y="1" width="38" height="70" rx="7" stroke="currentColor" strokeWidth="1.5" />
      {dibujo === "safari-barra" && (
        <>
          <Renglones y={14} />
          <rect x="6" y="58" width="28" height="7" rx="3.5" fill={marca} />
        </>
      )}
      {dibujo === "safari-compartir" && (
        <>
          <Renglones y={14} />
          <line x1="2" y1="54" x2="38" y2="54" stroke={linea} strokeWidth="1.5" />
          <circle cx="10" cy="62" r="1.6" fill="currentColor" />
          <circle cx="30" cy="62" r="1.6" fill="currentColor" />
          <circle cx="20" cy="62" r="5" fill={marca} />
        </>
      )}
      {dibujo === "hoja-agregar" && (
        <>
          <rect x="2" y="26" width="36" height="44" rx="5" fill="currentColor" opacity="0.08" />
          <rect x="7" y="33" width="26" height="4" rx="2" fill={linea} />
          <rect x="7" y="42" width="26" height="4" rx="2" fill={linea} />
          <rect x="5" y="50" width="30" height="7" rx="2" fill={marca} />
          <rect x="7" y="61" width="26" height="4" rx="2" fill={linea} />
        </>
      )}
      {dibujo === "agregar" && (
        <>
          <rect x="24" y="6" width="11" height="6" rx="3" fill={marca} />
          <rect x="12" y="24" width="16" height="16" rx="4" stroke="currentColor" strokeWidth="1.5" />
          <rect x="9" y="46" width="22" height="3" rx="1.5" fill={linea} />
        </>
      )}
      {dibujo === "chrome-barra" && (
        <>
          <rect x="5" y="6" width="24" height="7" rx="3.5" fill={marca} />
          <Renglones y={22} />
        </>
      )}
      {dibujo === "chrome-puntos" && (
        <>
          <rect x="5" y="6" width="22" height="7" rx="3.5" fill={linea} />
          <circle cx="33" cy="9.5" r="5" fill={marca} />
          <Renglones y={22} />
        </>
      )}
      {dibujo === "chrome-menu" && (
        <>
          <rect x="14" y="5" width="23" height="38" rx="3" fill="currentColor" opacity="0.08" />
          <rect x="17" y="10" width="17" height="3" rx="1.5" fill={linea} />
          <rect x="17" y="17" width="17" height="3" rx="1.5" fill={linea} />
          <rect x="15.5" y="23" width="20" height="7" rx="2" fill={marca} />
          <rect x="17" y="34" width="17" height="3" rx="1.5" fill={linea} />
        </>
      )}
      {dibujo === "inicio" && (
        <>
          {[0, 1, 2].map((f) =>
            [0, 1, 2].map((c) =>
              f === 1 && c === 1 ? null : (
                <rect key={`${f}-${c}`} x={7 + c * 10} y={12 + f * 11} width="7" height="7" rx="2" fill={linea} />
              ),
            ),
          )}
          <rect x="15" y="21" width="11" height="11" rx="3" fill={marca} />
        </>
      )}
    </svg>
  );
}

/** Texto de la página, de relleno, para que el celular no quede vacío. */
function Renglones({ y }: { y: number }) {
  const linea = "var(--color-line)";
  return (
    <>
      <rect x="6" y={y} width="28" height="3" rx="1.5" fill={linea} />
      <rect x="6" y={y + 7} width="22" height="3" rx="1.5" fill={linea} />
      <rect x="6" y={y + 14} width="25" height="3" rx="1.5" fill={linea} />
    </>
  );
}
