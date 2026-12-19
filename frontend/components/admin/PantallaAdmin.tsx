"use client";

// La cáscara compartida de toda la Administración con la dirección suave
// (ADR-0028, 2026-11-21). El admin es una herramienta de trabajo con tablas y
// listas densas, así que NO lleva el cielo alto de las pantallas de la app:
// lleva el cielo corto y liso de las subpantallas (como `SubpaginaSuave`), con
// el título de la pantalla sobre el cielo, y debajo la hoja con la navegación
// del panel y el contenido. Cada pantalla pone su título con `AdminHeading`
// (que no dibuja nada: se lo cuenta a la cáscara); sin título, la cáscara usa
// el nombre de la sección.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useLayoutEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronLeftIcon, ShieldIcon } from "@/components/icons";
import { useEsCompu } from "@/lib/use-es-compu";

export type TituloAdmin = {
  title: string;
  subtitle?: string;
  /** Una vuelta a la lista (la ficha de una persona). */
  volver?: { href: string; label: string };
};

type Ctx = {
  setTitulo: (t: TituloAdmin | null) => void;
  /** ADR-0033: el hueco de la derecha del encabezado (desde `lg`) y el de la
   *  bajada, donde las pantallas ponen sus acciones y su estado. */
  colaEl: HTMLElement | null;
  bajadaEl: HTMLElement | null;
};
const TituloCtx = createContext<Ctx>({ setTitulo: () => {}, colaEl: null, bajadaEl: null });

/**
 * ADR-0033: lo que en el celular va en el cuerpo de la pantalla (los filtros,
 * «Actualizar», las pestañas) desde `lg` va a la derecha del encabezado de una
 * fila. Es el mismo elemento con los mismos manejadores: sólo cambia dónde se
 * dibuja. Fuera de la compu (o sin cáscara) queda donde lo puso la pantalla.
 */
export function AdminCola({ children }: { children: ReactNode }) {
  const { colaEl } = useContext(TituloCtx);
  const compu = useEsCompu();
  if (!compu) return <>{children}</>;
  return colaEl ? createPortal(children, colaEl) : null;
}

/** Lo mismo para una línea de estado que en la compu se suma a la bajada. */
export function AdminBajadaExtra({ children }: { children: ReactNode }) {
  const { bajadaEl } = useContext(TituloCtx);
  const compu = useEsCompu();
  if (!compu) return <>{children}</>;
  return bajadaEl ? createPortal(children, bajadaEl) : null;
}

/** Lo llama `AdminHeading`: dice qué título lleva el cielo mientras la pantalla está montada. */
export function useTituloAdmin(t: TituloAdmin) {
  const { setTitulo } = useContext(TituloCtx);
  const { title, subtitle } = t;
  const href = t.volver?.href;
  const label = t.volver?.label;
  useLayoutEffect(() => {
    setTitulo({ title, subtitle, volver: href && label ? { href, label } : undefined });
    return () => setTitulo(null);
  }, [setTitulo, title, subtitle, href, label]);
}

export function PantallaAdmin({
  tituloPorDefecto,
  menu,
  children,
}: {
  tituloPorDefecto: string;
  menu: ReactNode;
  children: ReactNode;
}) {
  const [titulo, setTitulo] = useState<TituloAdmin | null>(null);
  const [colaEl, setColaEl] = useState<HTMLElement | null>(null);
  const [bajadaEl, setBajadaEl] = useState<HTMLElement | null>(null);
  const ctx = useMemo(() => ({ setTitulo, colaEl, bajadaEl }), [colaEl, bajadaEl]);
  const t = titulo ?? { title: tituloPorDefecto };
  // Una pantalla de adentro (no la portada): en el celular lleva «‹ Panel».
  const enSeccion = usePathname() !== "/admin";
  // Sin menú (el alta de la verificación en dos pasos) el contenido ocupa todo.
  const conMenu = Boolean(menu);
  return (
    <TituloCtx.Provider value={ctx}>
      {/* ADR-0033: desde `lg` el lienzo con el encabezado de una fila y las
          tarjetas (clases de SubpaginaSuave `tarjetas`); el celular y la
          tablet siguen con el cielo y la hoja. */}
      <div className="estilo-suave admin-suave mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] w-full max-w-[72rem] flex-col md:min-h-[calc(100dvh-var(--chrome-top))] md:px-4 md:pt-4 pagina-compu pantalla-compu lienzo-compu lg:min-h-[calc(100dvh-var(--chrome-top))]">
        <div
          className={`app-cielo cielo-limpio cielo-franja cielo-compu admin-cabeza-compu ${t.volver ? "admin-cabeza-vuelta" : "cielo-compu-solo"} px-4 pb-11 pt-3 md:pb-12 md:pt-5 print:hidden`}
        >
          {/* Celular (Julieta, 2026-12-19): una sola línea. «‹ Panel» (o «‹ Personas»
              en una ficha) y el título; en la portada, «Administración · Hoy».
              Sin saludo ni bajada: lo útil empieza arriba. */}
          <div className="flex min-h-11 items-center gap-2 md:hidden">
            {t.volver || (enSeccion && conMenu) ? (
              <Link
                href={t.volver?.href ?? "/admin"}
                aria-label={t.volver?.label ?? "Volver al panel"}
                className="flex min-h-11 shrink-0 items-center gap-0.5 text-sm font-semibold"
              >
                <ChevronLeftIcon size={16} /> {t.volver ? t.volver.label.replace(/^Volver a /, "") : "Panel"}
              </Link>
            ) : (
              <p className="flex shrink-0 items-center gap-1.5 text-sm font-semibold">
                <ShieldIcon size={15} /> Administración
              </p>
            )}
            <span aria-hidden className="opacity-60">·</span>
            {/* Un solo `<h1>` en el DOM (el de la tablet y la compu): éste es el
                título del celular, como encabezado de nivel 1 sin repetir la etiqueta. */}
            <p role="heading" aria-level={1} className="min-w-0 break-words text-lg font-extrabold leading-tight">
              {t.title}
            </p>
          </div>
          {t.volver ? (
            <Link href={t.volver.href} aria-label={t.volver.label} className="boton-vidrio vuelta-compu admin-no-celular h-11 w-11">
              <ChevronLeftIcon size={18} />
            </Link>
          ) : (
            <p className="admin-no-celular flex items-center gap-1.5 text-sm font-semibold lg:hidden!">
              <ShieldIcon size={15} /> Administración
            </p>
          )}
          <h1 className="titulo-pantalla encabezado-compu-titulo admin-no-celular mt-3 break-words lg:mt-0">{t.title}</h1>
          {/* La ficha de una persona lleva su mail en la bajada: es dato, no
              explicación, y se ve también en el celular. */}
          {t.subtitle && (
            <p className={`encabezado-compu-bajada ${t.volver ? "" : "admin-no-celular"} mt-1 break-words text-sm font-medium`}>
              {t.subtitle}
              <span ref={setBajadaEl} aria-live="polite" className="hidden lg:inline" />
            </p>
          )}
          <div ref={setColaEl} className="cola-compu hidden lg:flex" />
        </div>
        <div className="hoja hoja-grilla hoja-tarjetas admin-hoja -mt-7 flex-1 md:flex-none px-4 pb-10 pt-4 md:px-6 md:pt-6 print:mt-0 print:shadow-none">
          <div className={`md:flex md:gap-8 ${conMenu ? "lg:grid lg:grid-cols-[232px_minmax(0,1fr)] lg:items-start lg:gap-5" : "lg:block"}`}>
            {menu}
            <div className="min-w-0 flex-1 lg:pl-0 2xl:pl-0">{children}</div>
          </div>
        </div>
      </div>
    </TituloCtx.Provider>
  );
}
