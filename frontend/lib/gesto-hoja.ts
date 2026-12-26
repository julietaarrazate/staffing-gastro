// Las decisiones del gesto de pasar la hoja del almanaque con el dedo
// (`components/admin/AlmanaqueVencimientos.tsx`), sin DOM para poder probarlas.

/** Cuánto puede moverse el dedo (o el mouse) para que siga siendo un toque. */
export const TOQUE_PX = 10;
/** Qué parte del ancho hay que arrastrar para que la hoja pase al soltar. */
const UMBRAL = 0.25;
/** Un latigazo (px por milisegundo) pasa la hoja aunque el recorrido sea corto. */
const LATIGAZO = 0.5;
/** Lo mínimo que tiene que recorrer un latigazo: un roce rápido no cambia de mes. */
const LATIGAZO_MIN_PX = 24;

/** `null` mientras todavía puede ser un toque; después, hacia dónde va. En diagonal justa gana bajar la página. */
export function rumboDelGesto(dx: number, dy: number): "costado" | "vertical" | null {
  if (Math.hypot(dx, dy) < TOQUE_PX) return null;
  return Math.abs(dx) > Math.abs(dy) ? "costado" : "vertical";
}

/**
 * ¿Pasa la hoja al soltar? `avance` y `velocidad` van en el sentido del gesto:
 * positivos si el dedo sigue hacia donde arrancó, negativos si se arrepiente.
 */
export function pasaLaHoja(avance: number, velocidad: number, ancho: number): boolean {
  if (velocidad <= -LATIGAZO) return false;
  return avance >= ancho * UMBRAL || (velocidad >= LATIGAZO && avance >= LATIGAZO_MIN_PX);
}
