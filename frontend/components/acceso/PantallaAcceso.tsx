"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/cn";
import { useEsCompu } from "@/lib/use-es-compu";
import Logo from "@/components/Logo";
import { NubesCielo, PasosTachados } from "@/components/ui";

/**
 * La cáscara de las pantallas de acceso (`/login`, `/register`, `/recuperar`,
 * `/restablecer`, `/verificar-email`) y de la bienvenida con la dirección suave
 * (ADR-0028, 2026-11-21): arriba el cielo con el «oído» plano (el mismo del
 * Inicio) y el título de la pantalla en letra normal; debajo, la hoja con el
 * formulario. En la tablet, la hoja angosta y centrada sobre el cielo, como las
 * subpáginas del perfil. En el celular no cambia nada: lo de la compu va detrás
 * de `lg:`.
 *
 * En la compu (desde `lg`, ADR-0033, 2026-12-08) es una pantalla de tarjetas:
 * el lienzo, el encabezado de una fila (el título y la bajada, alineados al
 * logo de la barra) y dos tarjetas en la grilla de 12: la del formulario (la
 * hoja, hecha tarjeta) y la lateral. El cielo del celular pasa a
 * `display: contents` (su título y su bajada quedan sobre el lienzo; el logo y
 * las nubes se van, el logo vive en la barra). Es el mismo JSX: sólo cambia la
 * disposición.
 *
 * - `columnas`: cuántas de las 12 ocupa cada tarjeta, la del formulario primero
 *   («5-7»: Ingresar y sus hermanas; «7-5»: Crear cuenta; «4-8»: la
 *   bienvenida, donde el lateral va a la izquierda).
 * - `pasos`: la bienvenida pone sus pasos tachados entre el «oído» y el título
 *   (en la compu, como pastillas en la tarjeta lateral).
 * - `aviso`: lo que va arriba del paso (el aviso del mail de la bienvenida): en
 *   el celular, arriba de la hoja; en la compu, en la tarjeta lateral.
 * - Sin sesión no hay barra de abajo ni encabezado en el celular y la tablet
 *   (el «oído» del cielo lleva al inicio); en la compu, la barra de quien no
 *   inició sesión (`Navbar`). Con sesión (confirmar el email estando adentro)
 *   queda sobre la barra. La bienvenida nunca lleva barras de abajo.
 */
export default function PantallaAcceso({
  titulo,
  bajada,
  pasos,
  aviso,
  columnas = "5-7",
  children,
}: {
  titulo: string;
  /** Una línea debajo del título, sobre el cielo. */
  bajada?: string;
  pasos?: { active: number; labels: readonly string[] };
  aviso?: ReactNode;
  columnas?: "5-7" | "7-5" | "4-8";
  children: ReactNode;
}) {
  const { user } = useAuth();
  const pathname = usePathname();
  const esCompu = useEsCompu();
  const conBarra = Boolean(user) && pathname !== "/bienvenida";
  return (
    <div
      data-columnas={columnas}
      className={cn(
        "estilo-suave acceso acceso-compu lienzo-compu mx-auto flex max-w-md flex-col md:mb-0 md:min-h-0 md:max-w-[28rem] md:px-4 md:pb-10 md:pt-8",
        conBarra
          ? "min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] lg:min-h-[calc(100dvh-var(--chrome-top))]"
          : // Sin sesión no hay encabezado en el celular; desde `lg` lo hay (la barra de visitante, de 61 px).
            "-mb-[var(--chrome-bottom)] min-h-[calc(100dvh-var(--chrome-top))] lg:mb-0 lg:min-h-[calc(100dvh-3.8125rem)]"
      )}
    >
      <div className="app-cielo cielo-limpio acceso-cielo px-4 pb-12 pt-4 md:rounded-t-[28px] md:px-6 md:pt-6">
        {/* Una nube grande arriba a la derecha, detrás del «oído» y del título
            (en tinta se lee sobre el blanco de la nube); de noche no hay. Entera
            dentro del ancho: la auditoría de encuadre no deja nada fuera. */}
        <NubesCielo nubes={[{ forma: "a", ancho: 230, pos: { right: 0, top: -6 }, className: "lg:hidden" }]} />
        <Link href="/" aria-label="Inicio" className="inline-flex min-h-11 items-center rounded-lg lg:hidden">
          <Logo size={32} sobreCielo />
        </Link>
        {pasos && !esCompu && (
          <PasosTachados active={pasos.active} labels={pasos.labels} tono="cielo" className="mt-3" />
        )}
        <h1 className="titulo-pantalla encabezado-compu-titulo mt-4 break-words lg:mt-0">{titulo}</h1>
        {bajada && (
          <p className="encabezado-compu-bajada mt-1.5 break-words text-sm font-medium lg:text-base">{bajada}</p>
        )}
      </div>
      {/* La tarjeta lateral (sólo desde `lg`): la de Oído, o la de los pasos en la
          bienvenida. El DOM del celular es el de antes: la de Oído ya estaba (oculta) sin
          sesión; con sesión y la de los pasos se arman sólo en la compu. */}
      {(esCompu || (!user && !pasos)) && (
        <div className="acceso-lateral tarjeta-compu tarjeta-protagonista hidden lg:flex">
          {pasos ? <TarjetaPasos pasos={pasos} aviso={aviso} /> : <QueEsOido />}
        </div>
      )}
      <div className="hoja acceso-hoja -mt-7 flex flex-1 flex-col px-4 pb-8 pt-6 md:px-6">
        <div className="flex flex-1 flex-col">
          {!esCompu && aviso}
          {children}
        </div>
      </div>
    </div>
  );
}

/** La tarjeta lateral de la bienvenida: «Tu perfil en tres pasos» y, debajo, el aviso del mail si lo hay. */
function TarjetaPasos({
  pasos,
  aviso,
}: {
  pasos: { active: number; labels: readonly string[] };
  aviso: ReactNode;
}) {
  const { user } = useAuth();
  const nombres = ["uno", "dos", "tres", "cuatro"];
  return (
    <div className="acceso-pasos">
      <p className="tarjeta-compu-titulo">
        {user?.role === "employer" ? "Tu comercio" : "Tu perfil"} en {nombres[pasos.labels.length - 1] ?? pasos.labels.length} pasos
      </p>
      <PasosTachados active={pasos.active} labels={pasos.labels} tono="cielo" pastillas />
      {aviso && <div className="acceso-pasos-aviso">{aviso}</div>}
    </div>
  );
}

/** Lo que es Oído, sólo en la compu (en el celular el formulario va primero). */
const PUNTOS = [
  "El comercio publica el turno en un minuto y elige a quién va.",
  "Quien trabaja elige el turno y sabe cuánto cobra antes de ir.",
  "Se ve quién tiene la identidad verificada.",
] as const;

/** La tarjeta de Oído (ADR-0033): una sola pieza para las cinco pantallas de ingreso,
 * con la frase y las dos fotos de la landing. Ancha, el texto a la izquierda y las
 * fotos a la derecha; angosta, el texto arriba y las fotos abajo. */
function QueEsOido() {
  return (
    <div className="acceso-oido">
      <div className="acceso-oido-texto">
        <p className="acceso-oido-titulo">Turnos de gastronomía en CABA, en el momento.</p>
        <ul className="acceso-oido-puntos">
          {PUNTOS.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </div>
      <div className="acceso-oido-fotos" aria-hidden>
        {(["mozo3", "cocina1"] as const).map((f) => (
          <div key={f} className="acceso-oido-foto">
            <Image src={`/landing/${f}.webp`} alt="" fill sizes="150px" className="object-cover" />
          </div>
        ))}
      </div>
    </div>
  );
}
