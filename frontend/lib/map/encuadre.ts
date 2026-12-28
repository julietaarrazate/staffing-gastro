import { haversineKm } from "@/lib/map/geo";

/** Cuántos turnos cercanos entran en el encuadre de apertura. */
const TURNOS_EN_EL_ENCUADRE = 3;
/** Más lejos que esto no se encuadra: alejaría tanto que no se lee nada. */
const RADIO_ENCUADRE_KM = 15;

/**
 * Los turnos (o personas) más cercanos a `origen`, como `[lat, lng]`, para el
 * encuadre. `cuantos`: hasta cuántos entran (por defecto, tres; `Infinity`,
 * todos). `radioKm`: hasta qué distancia (por defecto, 15 km; `Infinity`, sin
 * corte: para una búsqueda que ya trae su propio radio).
 */
export function turnosParaEncuadrar(
  shifts: { latitude?: number | null; longitude?: number | null }[],
  origen: [number, number],
  { cuantos = TURNOS_EN_EL_ENCUADRE, radioKm = RADIO_ENCUADRE_KM }: { cuantos?: number; radioKm?: number } = {}
): [number, number][] {
  return shifts
    .filter((s) => s.latitude != null && s.longitude != null)
    .map((s) => [s.latitude as number, s.longitude as number] as [number, number])
    .map((p) => ({ p, km: haversineKm(origen, p) }))
    .filter((x) => x.km <= radioKm)
    .sort((a, b) => a.km - b.km)
    .slice(0, cuantos)
    .map((x) => x.p);
}
