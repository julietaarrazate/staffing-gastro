// Las cuentas de «tirar para actualizar», sin React para probarlas sueltas.
// Los números son los de la demostración que aprobó Julieta (2026-12-27).

/** Lo más que baja la lista, por más que se siga tirando. */
export const TOPE_DEL_TIRON = 96;
/** Desde acá, soltar actualiza. */
export const TIRON_QUE_ACTUALIZA = 55;
/** Donde queda la lista mientras se actualiza. */
export const ALTO_ACTUALIZANDO = 52;

/** Cuánto baja la lista cuando el dedo bajó `dy`: la mitad, con tope. */
export function altoDelTiron(dy: number): number {
  return Math.min(TOPE_DEL_TIRON, Math.max(0, dy) * 0.5);
}

/** El primer movimiento decide: sólo hacia abajo y más vertical que de costado. */
export function esTiron(dx: number, dy: number): boolean {
  return dy > 0 && dy > Math.abs(dx);
}
