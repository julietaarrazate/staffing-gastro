/** Devuelve `AAAA-MM-DD` sólo si es una fecha que existe en el calendario
 * (`2026-02-31` o `2026-13-45` no); si no, `null`. */
export function fechaReal(valor: string | null): string | null {
  if (!valor || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
  const fecha = new Date(`${valor}T00:00:00Z`);
  if (Number.isNaN(fecha.getTime())) return null;
  return fecha.toISOString().slice(0, 10) === valor ? valor : null;
}
