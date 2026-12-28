"use client";

import { useId, type ReactNode } from "react";
import { CheckIcon } from "@/components/icons";
import { cn } from "@/lib/cn";

type Variant = "primary" | "dark" | "secondary" | "danger" | "surface" | "ghost";
type Size = "sm" | "md" | "lg";

const VARIANTS: Record<Variant, string> = {
  // Ámbar de marca con texto OSCURO: ink sobre #d97706 da 6.61 (AA holgado); el
  // blanco sobre ámbar da 2.86 y no llega ni al mínimo de texto grande.
  // Desactivado va gris azulado (`surface` + tinta apagada), no ámbar al 50%:
  // sobre el lienzo oscuro el ámbar transparente se leía marrón (2026-10-19).
  // Con el relieve del filete desde el 2026-11-18 (`.boton-relieve`, ADR-0027):
  // borde azul hondo y sombra dura, en lugar del resplandor ámbar. Julieta lo
  // vio plano al lado de «Publicar turno», que ya tenía relieve, y el plano
  // era el que desentonaba. El desactivado (sin borde ni relieve, con un
  // filete) lo resuelve `.boton-relieve:disabled`.
  // Desde el 2026-12-14 (ADR-0039) el principal de la app es tomate, plano y
  // con letra blanca: lo pone `.boton-relieve` en el bloque «El adentro de la
  // app con la estética de "Pase"» de `globals.css`. Las clases de acá son
  // las de `/historia`, que conserva el ámbar con relieve.
  primary:
    "boton-relieve bg-primary text-night hover:brightness-[1.04] disabled:bg-surface disabled:text-ink-mute disabled:opacity-100",
  // "dark" / énfasis neutro de marca (#111).
  dark: "bg-night text-white hover:brightness-150",
  // Verde y rojo, planos desde el 2026-11-19 (dirección «con relieve»): el
  // resplandor de color era una sombra difusa más, y el relieve queda sólo
  // para el principal. El relleno es el tono fuerte (`-strong`): con el de
  // siempre la letra blanca daba 3,3 y 3,8.
  secondary: "bg-success-strong text-white hover:brightness-[1.08]",
  danger: "bg-danger-strong text-white hover:brightness-[1.08]",
  // El secundario: blanco, con filete y plano, recto como el principal
  // (`.btn-liso` de la prueba de la app «con relieve», 2026-11-19).
  // Desactivados como el de `primary`: sin opacidad (a opacity-50 la tinta sobre
  // la tarjeta blanca quedaba tenue en claro), fondo `surface` y tinta apagada.
  // `boton-secundario`: el gancho de la dirección suave dentro de una hoja o un
  // diálogo (`.ventana-suave`), donde pasa a «quieto».
  surface:
    "boton-secundario bg-card text-ink ring-1 ring-line hover:bg-surface disabled:bg-surface disabled:text-ink-mute disabled:opacity-100",
  ghost: "bg-transparent text-ink/80 hover:bg-surface disabled:text-ink-mute disabled:opacity-100",
};

// Touch targets >= 44px (accesibilidad móvil).
const SIZES: Record<Size, string> = {
  sm: "min-h-[40px] px-4 text-sm gap-1.5",
  md: "min-h-[48px] px-5 text-body gap-2",
  lg: "min-h-[56px] px-6 text-base gap-2.5",
};

/**
 * Las clases del botón secundario para lo que no puede ser un `Button` (un
 * `Link`, un `<a>` de descarga): blanco, recto, con filete y plano. Quien lo
 * usa le suma el relleno y el tamaño de letra.
 */
export const BOTON_LISO =
  "inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--radius-relieve)] bg-card font-semibold text-ink ring-1 ring-line transition hover:bg-surface active:scale-95";

export default function Button({
  children,
  onClick,
  type = "button",
  variant = "primary",
  size = "md",
  fullWidth = false,
  disabled = false,
  loading = false,
  textoCargando,
  listo,
  avisa = true,
  leftIcon,
  rightIcon,
  className,
  form,
  "aria-label": ariaLabel,
  "aria-describedby": describedBy,
  motivoApagado,
  alTocarApagado,
}: {
  children?: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  variant?: Variant;
  size?: Size;
  fullWidth?: boolean;
  disabled?: boolean;
  loading?: boolean;
  /** Lo que dice mientras manda («Guardando…»). Sin esto muestra sólo el
   *  giro. En un botón chico de una fila, sin texto: la palabra más larga
   *  correría lo de al lado. */
  textoCargando?: string;
  /** Lo que dice cuando salió bien («Copiado», «Guardado»), con un tilde y en
   *  negro. Vacío o `null` = todavía no. Con `useListo` se apaga solo. */
  listo?: string | null;
  /** `false` si el aviso de `listo` al lector de pantalla ya lo da la pantalla. */
  avisa?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  className?: string;
  /** El `id` de un `<form>` al que pertenece el botón aunque no esté adentro:
   *  ADR-0033, «Guardar cambios» va en el encabezado de la pantalla, fuera del
   *  formulario. */
  form?: string;
  "aria-label"?: string;
  /** El `id` del texto que explica el botón, cuando ese texto ya está en la
   *  pantalla en otro lugar (p. ej. el motivo del pie de «Publicar turno» en la
   *  compu, que va a la izquierda). Si podés, usá `motivoApagado`. */
  "aria-describedby"?: string;
  /**
   * Por qué el botón está apagado. Un botón principal nunca queda gris sin
   * decir qué falta (recorrida previa a la beta, 2026-12-20): mientras está
   * `disabled` (y no `loading`), el motivo se ve debajo del botón y queda
   * atado con `aria-describedby`. `null` = hoy no hay motivo que mostrar
   * (el botón está habilitado o se apaga sólo un instante, mientras manda).
   * El guardián de diseño (`e2e/guardian-diseno.spec.ts`) falla si un botón
   * principal apagado no tiene su motivo.
   */
  motivoApagado?: ReactNode;
  /** El botón apagado igual contesta: se ve y se anuncia apagado
   *  (`aria-disabled`), y al tocarlo corre esto (llevar a lo que falta) en vez
   *  de `onClick`. No usar en un `type="submit"`. */
  alTocarApagado?: () => void;
}) {
  const idMotivo = useId();
  const apagado = disabled || loading;
  const responde = disabled && !loading && alTocarApagado !== undefined;
  const conMotivo = motivoApagado !== undefined;
  const mostrarMotivo = conMotivo && disabled && !loading && motivoApagado !== null && motivoApagado !== "";
  const describe = [mostrarMotivo ? idMotivo : null, describedBy].filter(Boolean).join(" ") || undefined;
  // Con motivo, las clases de ubicación de `className` pasan al envoltorio (ver abajo).
  const { ubicacion, resto } = conMotivo ? separarUbicacion(className) : { ubicacion: "", resto: className };
  const anchoTotal = fullWidth || ubicacion.split(" ").includes("w-full");
  const contesto = Boolean(listo) && !loading;
  const contenido = (
    <>
      {leftIcon}
      {children}
      {rightIcon}
    </>
  );
  const giro = <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent" />;
  // Lo que dice en vez de lo de siempre: mandando, o listo.
  const enVez = loading ? (
    <>
      {giro}
      {/* Sin palabra, el botón perdería su nombre: el giro no tiene texto
          (auditoría de producto/UI 2026-08-09). */}
      {textoCargando ?? <span className="sr-only">Cargando…</span>}
    </>
  ) : contesto ? (
    <>
      <CheckIcon size={18} strokeWidth={2.6} className="shrink-0" />
      {listo}
    </>
  ) : null;
  const elBoton = (
    <button
      type={type}
      form={form}
      onClick={responde ? alTocarApagado : onClick}
      disabled={apagado && !responde}
      aria-disabled={responde || undefined}
      data-apagado-responde={responde ? "" : undefined}
      aria-busy={loading}
      aria-label={contesto ? undefined : ariaLabel}
      aria-describedby={describe}
      data-listo={contesto ? "" : undefined}
      className={cn(
        // Todos rectos, con el radio del principal (`--radius-relieve`, 10 px):
        // al lado del principal, un secundario de 6 px se veía de otra familia.
        // `boton`: el gancho de la dirección suave (ADR-0028), que adentro de
        // `.estilo-suave` los redondea, y el de cómo se hunde al tocarlo.
        "boton inline-flex items-center justify-center rounded-[var(--radius-relieve)] font-semibold outline-none disabled:opacity-50 disabled:pointer-events-none",
        contesto ? "boton-listo" : VARIANTS[variant],
        SIZES[size],
        (fullWidth || (conMotivo && anchoTotal)) && "w-full",
        resto
      )}
    >
      {enVez ? (
        // Lo de antes queda abajo, invisible: el botón no se achica ni corre lo de al lado.
        <span className="inline-grid place-items-center">
          <span aria-hidden="true" className="invisible col-start-1 row-start-1 inline-flex items-center justify-center gap-2">
            {contenido}
          </span>
          <span className="col-start-1 row-start-1 inline-flex items-center justify-center gap-2">{enVez}</span>
        </span>
      ) : (
        contenido
      )}
    </button>
  );
  // Un lector de pantalla no lee el cambio adentro de un botón: lo dice al lado.
  const boton =
    listo === undefined || !avisa ? (
      elBoton
    ) : (
      <>
        {elBoton}
        <span role="status" className="sr-only">
          {contesto ? listo : ""}
        </span>
      </>
    );
  if (!conMotivo) return boton;
  // Con motivo, el botón va siempre dentro del mismo envoltorio (aunque esté
  // habilitado): así no se vuelve a montar ni pierde el foco al habilitarse.
  // Las clases de ubicación que llegan en `className` (márgenes, ancho,
  // `flex-1`, `self-*`) son del envoltorio, que es lo que ocupa el lugar; si
  // ocupa todo el ancho es `flex` (no `inline-flex`, que deja el hueco de la
  // línea de base) y el botón lo llena.
  return (
    <span className={cn(anchoTotal ? "flex w-full" : "inline-flex", "flex-col gap-1.5", ubicacion)}>
      {boton}
      {mostrarMotivo && (
        <span id={idMotivo} data-motivo-apagado="" className="text-center text-sm text-ink-soft">
          {motivoApagado}
        </span>
      )}
    </span>
  );
}

/** Las clases de ubicación (van al envoltorio del motivo) separadas del resto. */
const UBICACION = /^(?:-?m[trblxy]?-\S+|w-full|flex-1|flex-none|shrink-0|grow|self-\S+|justify-self-\S+|ml-auto|mr-auto|mx-auto|col-span-\S+|order-\S+)$/;
function separarUbicacion(className?: string) {
  const clases = (className ?? "").split(/\s+/).filter(Boolean);
  return {
    ubicacion: clases.filter((c) => UBICACION.test(c)).join(" "),
    resto: clases.filter((c) => !UBICACION.test(c)).join(" ") || undefined,
  };
}
