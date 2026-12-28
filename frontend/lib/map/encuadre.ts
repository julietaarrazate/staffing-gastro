import { haversineKm } from "@/lib/map/geo";

/** Cuántos turnos cercanos entran en el encuadre de apertura. */
const TURNOS_EN_EL_ENCUADRE = 3;
/** Más lejos que esto no se encuadra: alejaría tanto que no se lee nada. */
const RADIO_ENCUADRE_KM = 15;

/**
 * Los turnos (o personas) más cercanos a `origen`, como `[lat, lng]`, para el
 * encuadre. `cuantos`: hasta cuántos entran (por defecto, tres); con
 * `Infinity`, todos los que estén dentro de `RADIO_ENCUADRE_KM`.
 */
export function turnosParaEncuadrar(
  shifts: { latitude?: number | null; longitude?: number | null }[],
  origen: [number, number],
  cuantos: number = TURNOS_EN_EL_ENCUADRE
): [number, number][] {
  return shifts
    .filter((s) => s.latitude != null && s.longitude != null)
    .map((s) => [s.latitude as number, s.longitude as number] as [number, number])
    .map((p) => ({ p, km: haversineKm(origen, p) }))
    .filter((x) => x.km <= RADIO_ENCUADRE_KM)
    .sort((a, b) => a.km - b.km)
    .slice(0, cuantos)
    .map((x) => x.p);
}
