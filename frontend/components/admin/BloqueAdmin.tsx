// Las piezas de la Administración en el celular y la tablet, con la estética
// del almanaque de «Servicios». Julieta eligió las pantallas una por una sobre
// la página «hoy / propuesta» (2026-12-27) y pidió bajar el contraste: un solo
// negro por pantalla, el del bloque; lo demás es papel.
// En la compu (desde `lg`) siguen las tarjetas de la ADR-0033.

import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { BloqueNegro, Cifra, Cifras, CuadroPapel } from "@/components/ui";
import type { NavItem } from "@/components/admin/secciones";
import CabeceraQueSeAchica, { type CifraDelBloque } from "@/components/admin/CabeceraQueSeAchica";
import { cn } from "@/lib/cn";
import estilos from "./bloque.module.css";

/** El bloque de arriba: el nombre en tiza, una línea, las cifras y, abajo, el selector o la hoja. */
export default function BloqueAdmin({
  titulo,
  bajada,
  cifras = [],
  children,
}: {
  /** En tiza. El título de la pantalla ya está en la cabecera: acá es dibujo. */
  titulo: string;
  bajada?: ReactNode;
  /** `null` = todavía no se sabe o no cargó: se dibuja «—», nunca un cero. */
  cifras?: CifraDelBloque[];
  children?: ReactNode;
}) {
  return (
    <CabeceraQueSeAchica titulo={titulo} cifras={cifras}>
      <BloqueNegro titulo={<span aria-hidden="true">{titulo}</span>} data-testid="bloque-admin">
        {bajada && <p className={estilos.bajada}>{bajada}</p>}
        {cifras.length > 0 && (
          <Cifras>
            {cifras.map((c) => (
              <Cifra key={c.rotulo} valor={c.valor ?? "—"} rotulo={c.rotulo} />
            ))}
          </Cifras>
        )}
        {children && <div className={estilos.pie}>{children}</div>}
      </BloqueNegro>
    </CabeceraQueSeAchica>
  );
}

/** La hoja apoyada sobre el bloque, con el canto de papel. */
export function HojaEnBloque({ children }: { children: ReactNode }) {
  return <div className={estilos.papel}>{children}</div>;
}

/** Una tarjeta de papel. */
export function TarjetaPapel({ className, children, ...resto }: ComponentProps<"div">) {
  return (
    <div className={cn(estilos.tarjeta, className)} {...resto}>
      {children}
    </div>
  );
}

/** La misma tarjeta, para lo que no es un `div`. */
export const TARJETA_PAPEL = estilos.tarjeta;

/** Varias cifras en una sola tarjeta. */
export function CifrasPapel({ cifras }: { cifras: readonly (readonly [etiqueta: string, valor: ReactNode])[] }) {
  return (
    <dl className={cn(estilos.tarjeta, estilos.cifrasPapel)}>
      {cifras.map(([etiqueta, valor]) => (
        <div key={etiqueta}>
          <dt>{etiqueta}</dt>
          <dd>{valor}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Una etiqueta chica; con `punto`, lo que pide atención. */
export function Etiqueta({ punto = false, children }: { punto?: boolean; children: ReactNode }) {
  return (
    <span className={estilos.etiqueta} data-punto={punto || undefined}>
      {children}
    </span>
  );
}

/** Un filtro suelto que se prende y se apaga. */
export function Filtro({ puesto, onCambiar, children }: { puesto: boolean; onCambiar: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={puesto} onClick={onCambiar} className={estilos.filtro}>
      {children}
    </button>
  );
}

/** Los estados de una lista, cada uno con cuántos hay. */
export function Estados({
  opciones,
  elegido,
  onElegir,
  etiqueta,
}: {
  opciones: { valor: string; rotulo: string; cuenta: number }[];
  elegido: string;
  onElegir: (valor: string) => void;
  etiqueta: string;
}) {
  return (
    <div role="group" aria-label={etiqueta} className={estilos.estados}>
      {opciones.map((o) => (
        <button
          key={o.valor}
          type="button"
          aria-pressed={o.valor === elegido}
          onClick={() => onElegir(o.valor)}
          className={estilos.estado}
        >
          {o.rotulo} <b>{o.cuenta}</b>
        </button>
      ))}
    </div>
  );
}

/** El buscador adentro del bloque. */
export const BUSCADOR = estilos.buscador;

/** Las clases del botón redondo con volumen (un `button` o un `a` con `aria-label`). */
export const REDONDO = estilos.redondo;

/** La clase de un botón claro sobre la tarjeta (Aprobar, Rechazar). */
export const CLARO = estilos.claro;

/** Una sección del panel: su ícono, su nombre y, si espera algo, cuánto. */
export function Seccion({ item, badge }: { item: NavItem; badge: string | null }) {
  const { Icon } = item;
  return (
    <Link href={item.href} className={estilos.seccion}>
      <span>
        <CuadroPapel size="xl">
          <Icon size={24} />
        </CuadroPapel>
        {badge && (
          <span aria-hidden="true" className={estilos.globito}>
            {badge}
          </span>
        )}
      </span>
      <span className="max-w-full">
        {item.label}
        {badge && <span className="sr-only"> {badge}</span>}
      </span>
    </Link>
  );
}
