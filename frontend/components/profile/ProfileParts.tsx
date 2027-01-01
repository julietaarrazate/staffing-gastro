"use client";

import Link from "next/link";
import { formatDecimal1, plural } from "@/lib/format";
import { formatRating, hasRating } from "@/lib/reputation";
import { ChevronLeftIcon, ChevronRightIcon, StarIcon } from "@/components/icons";
import { useEsCompu } from "@/lib/use-es-compu";

/**
 * Piezas compartidas por las tres pantallas del perfil (`/profile`,
 * `/profile/edit`, `/profile/settings`). Antes vivían adentro de
 * `app/profile/page.tsx`, que era la única pantalla; al separar la edición y
 * los ajustes (sobrecarga visual, 2026-09-30) las tres las necesitan.
 */

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="px-1 text-xs font-semibold font-mono uppercase tracking-wide text-ink-mute">
      {children}
    </p>
  );
}

/** Encabezado de las subpantallas: volver al perfil + título. */
export function SubpageHeader({ title }: { title: string }) {
  return (
    <>
      <Link
        href="/profile"
        className="inline-flex items-center gap-1 text-sm font-semibold text-ink-mute hover:text-ink"
      >
        <ChevronLeftIcon size={16} /> Perfil
      </Link>
      <h1 className="mt-3 font-display text-h1 font-semibold tracking-tight text-ink">{title}</h1>
    </>
  );
}

/* ---- La dirección suave (ADR-0028): las usan el Perfil de quien trabaja y el
   del comercio, sus subpantallas y las fichas públicas (`FichaSuave`). ---- */

/** Un grupo de filas sobre una tecla blanca con sombra difusa (`.perfil-filas`
 * en `globals.css`). Con `as="dl"` agrupa datos; si no, accesos. */
export function FilasSuaves({
  children,
  as: Tag = "div",
  enTarjeta = false,
}: {
  children: React.ReactNode;
  as?: "div" | "dl";
  /** ADR-0033: las filas van dentro de una `.tarjeta-compu` (sin tecla propia). */
  enTarjeta?: boolean;
}) {
  return <Tag className={`perfil-filas${enTarjeta ? " perfil-filas-compu" : ""}`}>{children}</Tag>;
}

const FILA_SUAVE_BASE =
  "flex min-h-[54px] w-full items-center justify-between gap-3 py-2.5 pl-4 pr-3.5 text-left text-fila font-semibold";
const FILA_SUAVE_CLASS = `${FILA_SUAVE_BASE} text-ink`;

/** Una fila tocable, sin ícono de color: el texto y la flecha. Con `href` es
 * un link; con `onClick`, un botón. `peligro`: la letra en el rojo de texto,
 * para una acción que no se deshace («Eliminar mi cuenta»); sigue siendo una
 * fila, no un botón relleno. */
export function FilaSuave({
  children,
  href,
  onClick,
  peligro = false,
}: {
  children: React.ReactNode;
  href?: string;
  onClick?: () => void;
  peligro?: boolean;
}) {
  const content = (
    <>
      <span className="min-w-0">{children}</span>
      <ChevronRightIcon size={18} className="shrink-0 text-ink-mute" aria-hidden />
    </>
  );
  if (href) {
    return (
      <Link href={href} className={FILA_SUAVE_CLASS}>
        {content}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={peligro ? `${FILA_SUAVE_BASE} text-danger-text` : FILA_SUAVE_CLASS}
    >
      {content}
    </button>
  );
}

/** Las cinco estrellas de una nota, en ámbar (`text-rating`, desde el
 * 2026-11-28: las estrellas son uno de los lugares del ámbar en la captura de
 * referencia de Julieta; antes iban en el azul de los links). Sólo se leen: la
 * nota va en `aria-label`. */
export function Estrellas({ valor, size = 16 }: { valor: number; size?: number }) {
  const llenas = Math.round(valor);
  return (
    <span
      role="img"
      // La nota tal cual, no las estrellas llenas: 4,5 se dibuja con cinco.
      aria-label={`${formatDecimal1(valor).replace(",0", "")} de 5 estrellas`}
      className="flex items-center gap-0.5 text-rating"
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <StarIcon key={n} size={size} filled={n <= llenas} className={n <= llenas ? "" : "opacity-30"} />
      ))}
    </span>
  );
}

/** Un dato en su fila: el nombre a la izquierda, el valor a la derecha. Con
 * `largo` el valor es texto libre (un horario, una dirección, los idiomas):
 * ocupa lo que queda y pasa a otro renglón en vez de empujar el nombre. */
export function DatoSuave({
  nombre,
  valor,
  detalle,
  largo = false,
}: {
  nombre: string;
  valor: string;
  detalle?: string;
  largo?: boolean;
}) {
  return (
    // `flex-wrap`: con la letra grande (200 %) el valor baja a su renglón en
    // vez de pisar al nombre; con la de siempre las dos cosas caben y no se nota.
    <div className="flex min-h-[54px] flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5">
      <dt className={`${largo ? "shrink-0" : "min-w-0 flex-[1_1_6rem]"} text-fila font-semibold text-ink`}>
        {nombre}
        {detalle && <span className="block text-caption font-normal text-ink-soft">{detalle}</span>}
      </dt>
      <dd
        className={
          largo
            ? "ml-auto min-w-0 flex-[1_1_5rem] break-words text-right text-fila font-semibold text-ink"
            : "ml-auto shrink-0 text-base font-extrabold tabular-nums text-ink"
        }
      >
        {valor}
      </dd>
    </div>
  );
}

/**
 * La reputación en grande, que se ve igual en el perfil propio y en la ficha
 * pública: la nota como número enorme con sus estrellas y, al lado, cuántos
 * turnos y un dato más (puntualidad o pago a tiempo); sin nota, la cantidad de
 * turnos ocupa el lugar del número. Sin historia no dibuja el número sino
 * `vacio`. Nunca muestra ceros ni estrellas vacías.
 */
export function ReputacionGrande({
  rating,
  cantidad,
  singular,
  varios,
  detalle,
  conHistoria,
  vacio = null,
  mostrarCantidad = true,
}: {
  rating: number;
  /** Turnos hechos o publicados. */
  cantidad: number;
  singular: string;
  varios: string;
  /** «puntualidad 95%», «pago a tiempo 90%»: sólo si hay datos. */
  detalle?: string | null;
  conHistoria: boolean;
  vacio?: React.ReactNode;
  /** false: con nota pero sin turnos (sólo la ficha) no se escribe «0 turnos». */
  mostrarCantidad?: boolean;
}) {
  if (!conHistoria) return <>{vacio}</>;
  if (hasRating(rating)) {
    const linea = [mostrarCantidad ? plural(cantidad, singular, varios) : null, detalle]
      .filter(Boolean)
      .join(" · ");
    return (
      <div className="flex flex-wrap items-end gap-x-3.5 gap-y-1">
        <p className="perfil-numero">
          <span className="sr-only">Calificación: </span>
          {formatRating(rating)}
        </p>
        <div className="min-w-0 flex-[1_1_9rem] pb-1">
          <Estrellas valor={rating} size={17} />
          {linea && <p className="mt-1 text-sm text-ink-soft">{linea}</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-end gap-x-3.5 gap-y-1">
      <p className="perfil-numero">{cantidad}</p>
      <div className="min-w-0 flex-[1_1_9rem] pb-1">
        <p className="text-fila font-semibold text-ink">{cantidad === 1 ? singular : varios}</p>
        {detalle && <p className="mt-0.5 text-sm text-ink-soft">{detalle}</p>}
      </div>
    </div>
  );
}

/**
 * La cáscara de una subpantalla del perfil (`/profile/edit`,
 * `/profile/settings`) con la dirección suave (2026-11-20): el cielo corto y
 * liso con la vuelta al perfil en un botón de vidrio y el título en letra
 * normal, y debajo la hoja con el contenido. Reemplaza a `SubpageHeader` en
 * esas dos pantallas.
 */
const VOLVER_AL_PERFIL = { href: "/profile", label: "Volver al perfil" };

export function SubpaginaSuave({
  title,
  bajada,
  ancha = false,
  enBarra = false,
  tarjetas = false,
  cola,
  enRenglon = false,
  lectura = false,
  formulario = false,
  volver = VOLVER_AL_PERFIL,
  datos,
  datosLabel,
  debajo,
  children,
}: {
  title: string;
  /** Algo más sobre el cielo, debajo de la bajada (una barra de estado). */
  debajo?: React.ReactNode;
  /** Una pantalla de lectura (soporte): en la compu, la columna de leer mide
   *  640 px a la izquierda de la grilla. */
  lectura?: boolean;
  /** Un formulario o una lista de ajustes: en la compu, la columna mide 640 px
   *  a la izquierda de la grilla (no centrada bajo un marco). */
  formulario?: boolean;
  /** A dónde lleva la vuelta del cielo; por defecto, al perfil. */
  volver?: { href: string; label: string };
  /** Lo que va al costado en la compu (desde `lg`), sólo con `formulario` o
   *  `lectura`: una ayuda corta o los datos del ticket. En el celular y la
   *  tablet queda arriba de la columna principal. */
  datos?: React.ReactNode;
  /** El nombre del costado para los lectores de pantalla (es un landmark). */
  datosLabel?: string;
  /** Una línea debajo del título, sobre el cielo. */
  bajada?: string;
  /** Para una pantalla con grilla (Mi plan, Favoritos): desde `md` el cielo va
   *  de borde a borde y la hoja mide la grilla de la compu (ADR-0032). */
  ancha?: boolean;
  /** Una sección que ya está en la barra de arriba (Mi plan, Favoritos): en la
   *  compu (desde `md`) el cielo no lleva la vuelta «‹», que sobra (ADR-0032,
   *  revisión del 2026-11-30, R5). En el celular sigue. */
  enBarra?: boolean;
  /** ADR-0033: desde `lg` la pantalla es el lienzo con el encabezado de una fila
   *  (sin cielo ni hoja) y lo de adentro va en tarjetas. Para una pantalla con
   *  `ancha` y `enBarra` (Mi plan); el celular y la tablet siguen igual. */
  tarjetas?: boolean;
  /** ADR-0033: con `tarjetas`, lo que va a la derecha del encabezado de una fila
   *  (una acción secundaria, p. ej. «Buscar personal»). Sólo desde `lg`. */
  cola?: React.ReactNode;
  /** En el celular, la vuelta y el título en el mismo renglón («Editar
   *  perfil»): lo de abajo entra sin desplazar. */
  enRenglon?: boolean;
  children: React.ReactNode;
}) {
  // ADR-0032: el formulario y la lectura pasan a la grilla de la compu (cielo
  // de borde a borde, hoja de la grilla, 640 px a la izquierda y el costado a
  // la derecha). El resto de las subpantallas siguen en su marco hasta su PR.
  const grilla = formulario || lectura;
  const compu = useEsCompu();
  return (
    <div
      className={`estilo-suave mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col ${
        ancha || grilla ? "pagina-compu md:min-h-0" : "md:min-h-[calc(100dvh-var(--chrome-top))] md:max-w-xl md:px-4 md:pt-4"
      } ${tarjetas ? "pantalla-compu lienzo-compu lg:min-h-[calc(100dvh-var(--chrome-top))]" : ""}`}
    >
      <div
        className={`app-cielo cielo-limpio px-4 pb-12 pt-4 ${enBarra ? "md:pt-6" : "md:pt-5"} ${ancha || grilla ? "cielo-franja" : "md:rounded-t-[28px] md:px-6"} ${tarjetas ? `cielo-compu${enBarra ? " cielo-compu-solo" : " cielo-compu-vuelta"}` : ""} ${enRenglon && !compu ? "flex flex-wrap items-center gap-x-3" : ""}`}
      >
        <Link
          href={volver.href}
          aria-label={volver.label}
          // ADR-0033: en la compu la vuelta es un botón blanco con borde, en la primera columna.
          className={
            tarjetas && compu && !enBarra
              ? "vuelta-compu boton-compu boton-compu-sec"
              : `boton-vidrio h-11 w-11 ${enBarra ? "md:hidden!" : ""}`
          }
        >
          <ChevronLeftIcon size={18} />
        </Link>
        <h1 className={`titulo-pantalla ${enRenglon && !compu ? "min-w-0 flex-[1_1_9rem] text-h1!" : "mt-4"} break-words ${enBarra ? "md:mt-0" : ""} ${tarjetas ? "encabezado-compu-titulo" : ""}`}>{title}</h1>
        {bajada && <p className={`mt-1 break-words text-sm font-medium ${tarjetas ? "encabezado-compu-bajada" : ""}`}>{bajada}</p>}
        {debajo}
        {tarjetas && cola && <div className="cola-compu hidden lg:flex">{cola}</div>}
      </div>
      {/* Mismo relleno de la hoja en las tres variantes (ADR-0032): 16 px en el
          celular y 24 desde `md`. */}
      <div
        className={`hoja -mt-7 flex-1 px-4 pb-8 pt-6 md:px-6 ${ancha || grilla ? "md:flex-none hoja-grilla" : ""} ${tarjetas ? "hoja-tarjetas" : ""}`}
      >
        {grilla ? (
          <div
            className={`md:grid md:grid-cols-8 md:gap-6 lg:grid-cols-12 ${tarjetas ? "lg:gap-5 2xl:gap-5" : "2xl:gap-8"}`}
          >
            {/* El costado va primero en el DOM para que en el celular y la tablet
                quede arriba, como siempre; desde `lg` se acomoda a la derecha. */}
            {datos && (
              <aside
                aria-label={datosLabel}
                className={`min-w-0 md:col-span-8 md:max-w-[40rem] lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:max-w-none ${tarjetas ? "tarjeta-compu lg:flex lg:flex-col" : ""}`}
              >
                {datos}
              </aside>
            )}
            <div
              data-testid="columna-principal"
              className={`min-w-0 md:col-span-8 md:max-w-[40rem] lg:col-start-1 lg:row-start-1 ${
                tarjetas ? `lg:max-w-none ${datos ? "lg:col-span-8" : "lg:col-span-12"}` : "lg:col-span-7"
              }`}
            >
              {children}
            </div>
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
