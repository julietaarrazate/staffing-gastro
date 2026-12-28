/**
 * Cliente del buscador de direcciones GRATIS para el alta del comercio desde
 * el mapa (ADR-0006). Usamos **Nominatim** (OpenStreetMap) — nada de Google
 * Places, que cobra por búsqueda.
 *
 * Política de uso de Nominatim (https://operations.osmfoundation.org/policies/nominatim/):
 * no autocompletar, máximo 1 pedido por segundo e identificarse. Cómo lo
 * respetamos:
 * - **Se busca cuando la persona lo pide** (el botón «Buscar» o la tecla del
 *   teclado, en `MapAddressPicker`), nunca mientras escribe. Hasta el
 *   2026-12-28 se buscaba a cada pausa al escribir, que es justo lo que la
 *   política no permite: si nos cortaban, nadie encontraba su dirección.
 * - **Piso entre pedidos**: `lastRequestAt` fuerza `NOMINATIM_MIN_INTERVAL_MS`
 *   entre pedidos salientes de este navegador.
 * - **Tiempo máximo**: si no contesta en `TIEMPO_MAXIMO_MS`, se corta y la
 *   pantalla ofrece cargar la dirección a mano.
 * - **Identificación**: el navegador no deja setear `User-Agent` desde
 *   `fetch`; manda solo el `Referer` (nuestro dominio), que es la vía que
 *   Nominatim documenta para apps sin backend propio de por medio.
 *
 * **Por ahora sólo Capital** (Abril, 2026-12-28: la beta abre en CABA). El
 * pedido va acotado al rectángulo de la ciudad y se descarta lo que caiga
 * afuera. Quien tiene el local en otro lado sigue pudiendo usar su ubicación
 * actual o cargar la dirección a mano.
 */

import { PROVINCES, shortProvince } from "@/lib/locations";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const NOMINATIM_MIN_INTERVAL_MS = 1100;
const MIN_QUERY_LENGTH = 3;
const TIEMPO_MAXIMO_MS = 8000;

/** Cuántas direcciones se ofrecen para elegir: pocas y cortas. */
export const MAX_RESULTADOS = 3;
/** Cuántas se le piden al servicio: de más, porque la misma calle vuelve
 *  partida en tramos y algunas caen fuera de la ciudad. */
const PEDIDAS = 10;

/** El rectángulo que encierra a la Ciudad de Buenos Aires, con un margen:
 *  oeste, norte, este, sur. Incluye bordes del conurbano, que se descartan
 *  después por el código de la jurisdicción. */
const RECTANGULO_CABA = "-58.5400,-34.5200,-58.3300,-34.7100";
const CODIGO_CABA = "AR-C";

const CABA = PROVINCES[0];
const SIGLA_CABA = shortProvince(CABA.name);

let lastRequestAt = 0;

export interface GeocodeResult {
  /** Calle y altura: «Thames 1810». */
  address: string;
  /** El barrio, como lo guarda la app: «Palermo, CABA». */
  city: string;
  latitude: number;
  longitude: number;
}

/** Error de red o de disponibilidad del buscador (no "sin resultados", que es un estado válido). */
export class GeocoderError extends Error {}

export interface NominatimAddress {
  road?: string;
  pedestrian?: string;
  footway?: string;
  house_number?: string;
  neighbourhood?: string;
  quarter?: string;
  city?: string;
  town?: string;
  village?: string;
  suburb?: string;
  city_district?: string;
  county?: string;
  state?: string;
  "ISO3166-2-lvl4"?: string;
}

interface NominatimResult {
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: NominatimAddress;
}

function llano(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** ¿Es una dirección de la Ciudad de Buenos Aires? Manda el código de la
 *  jurisdicción; si el servicio no lo trae, el nombre. */
export function esDeCaba(address: NominatimAddress | undefined): boolean {
  if (!address) return false;
  const codigo = address["ISO3166-2-lvl4"];
  if (codigo) return codigo === CODIGO_CABA;
  return llano(address.state ?? "").includes("autonoma");
}

/**
 * La calle con su altura: «Thames 1810». Se arma con los campos estructurados
 * (`display_name` viene con la altura primero y termina en toda la jerarquía).
 * Sin calle estructurada, el primer tramo de `display_name`.
 */
export function calleYAltura(
  displayName: string | undefined,
  address?: NominatimAddress
): string {
  const road = address?.road || address?.pedestrian || address?.footway || "";
  if (road) return address?.house_number ? `${road} ${address.house_number}` : road;
  return (displayName ?? "").split(",")[0].trim();
}

function barrioMasCercano(lat: number, lng: number): string {
  let mejor = CABA.localities[0];
  let menor = Infinity;
  for (const barrio of CABA.localities) {
    const d = (barrio.lat - lat) ** 2 + (barrio.lng - lng) ** 2;
    if (d < menor) {
      menor = d;
      mejor = barrio;
    }
  }
  return mejor.name;
}

/**
 * El barrio de una dirección de Capital, como lo guarda la app («Palermo,
 * CABA»): el que nombra el servicio, si está en la lista de barrios de
 * `lib/locations.ts`. Si no lo nombra o no lo reconocemos, la comuna, que es
 * un dato cierto; y si tampoco viene, el barrio cuyo centro queda más cerca
 * del punto (en un borde puede errar: el campo queda editable).
 */
export function barrioDeCaba(
  address: NominatimAddress | undefined,
  lat: number,
  lng: number
): string {
  for (const nombre of [address?.suburb, address?.neighbourhood, address?.quarter]) {
    if (!nombre) continue;
    const barrio = CABA.localities.find((b) => llano(b.name) === llano(nombre));
    if (barrio) return `${barrio.name}, ${SIGLA_CABA}`;
  }
  if (address?.city_district) return `${address.city_district}, ${SIGLA_CABA}`;
  return `${barrioMasCercano(lat, lng)}, ${SIGLA_CABA}`;
}

/** De lo que devolvió el servicio a lo que se ofrece: sólo Capital, sin
 *  repetidos (la misma calle vuelve partida en tramos) y pocas. */
export function resultadosDeCaba(data: unknown): GeocodeResult[] {
  if (!Array.isArray(data)) return [];
  const vistos = new Set<string>();
  const resultados: GeocodeResult[] = [];
  for (const raw of data as NominatimResult[]) {
    if (raw.lat == null || raw.lon == null || !esDeCaba(raw.address)) continue;
    const latitude = Number(raw.lat);
    const longitude = Number(raw.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
    const address = calleYAltura(raw.display_name, raw.address);
    if (!address) continue;
    const city = barrioDeCaba(raw.address, latitude, longitude);
    const clave = `${llano(address)}|${llano(city)}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    resultados.push({ address, city, latitude, longitude });
    if (resultados.length === MAX_RESULTADOS) break;
  }
  return resultados;
}

/**
 * Busca una dirección de Capital. Devuelve `[]` si el texto es muy corto o si
 * no hubo resultados (estado válido, no error). Lanza `GeocoderError` si el
 * servicio no contesta, contesta mal o tarda demasiado: quien llama ofrece
 * cargar la dirección a mano.
 */
export async function searchAddress(
  query: string,
  signal?: AbortSignal
): Promise<GeocodeResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < MIN_QUERY_LENGTH) return [];

  const wait = NOMINATIM_MIN_INTERVAL_MS - (Date.now() - lastRequestAt);
  if (wait > 0) {
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  lastRequestAt = Date.now();

  const params = new URLSearchParams({
    format: "jsonv2",
    addressdetails: "1",
    countrycodes: "ar",
    "accept-language": "es",
    viewbox: RECTANGULO_CABA,
    bounded: "1",
    limit: String(PEDIDAS),
    q: trimmed,
  });

  // Tiempo máximo propio, encadenado con la cancelación de quien llama.
  const corte = new AbortController();
  let tardoDemasiado = false;
  const reloj = setTimeout(() => {
    tardoDemasiado = true;
    corte.abort();
  }, TIEMPO_MAXIMO_MS);
  const cancelar = () => corte.abort();
  signal?.addEventListener("abort", cancelar);

  try {
    let response: Response;
    try {
      response = await fetch(`${NOMINATIM_URL}?${params.toString()}`, {
        signal: corte.signal,
        headers: { Accept: "application/json" },
      });
    } catch (err) {
      if (tardoDemasiado) {
        throw new GeocoderError("El buscador de direcciones tardó demasiado.");
      }
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      throw new GeocoderError("No pudimos conectarnos al buscador de direcciones.");
    }

    if (!response.ok) {
      throw new GeocoderError("El buscador de direcciones no está disponible en este momento.");
    }

    let data: unknown;
    try {
      data = await response.json();
    } catch {
      if (tardoDemasiado) {
        throw new GeocoderError("El buscador de direcciones tardó demasiado.");
      }
      throw new GeocoderError("El buscador de direcciones devolvió una respuesta inválida.");
    }
    return resultadosDeCaba(data);
  } finally {
    clearTimeout(reloj);
    signal?.removeEventListener("abort", cancelar);
  }
}
