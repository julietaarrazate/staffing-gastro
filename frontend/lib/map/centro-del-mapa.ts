import { turnosParaEncuadrar } from "@/lib/map/encuadre";

/**
 * Dónde abre un mapa: UN solo criterio para todas las pantallas con mapa
 * grande (Mapa y Buscar de quien trabaja, Buscar personas del comercio, el
 * mapa del admin). Antes cada pantalla decidía por su cuenta y aparecían
 * puntos inventados: el comercio sin dirección veía Retiro, quien negaba la
 * ubicación veía el Obelisco con el punto azul como si estuviera ahí
 * (recorrida previa a la beta, Julieta, 2026-12-20).
 *
 * La cadena de referencia, por rol (la primera que haya gana):
 *
 * - **Trabajador:** su ubicación actual con permiso (el GPS o «Estoy acá»,
 *   que no salen del dispositivo) → «Disponible ahora» vigente (la posición
 *   que la persona compartió, ADR-0043) → la zona de su perfil → vista amplia
 *   de CABA sin punto.
 * - **Comercio:** la dirección del local → su ubicación actual con permiso →
 *   vista amplia de CABA sin punto (la pantalla avisa que cargue el local).
 * - **Admin:** su ubicación actual con permiso → vista amplia de CABA sin punto.
 *
 * Cada fuente es `[lat, lng]` si la hay, `null` si se sabe que no la hay y
 * `undefined` si todavía no se sabe (el GPS no respondió, el perfil no
 * llegó). Mientras una fuente que podría ganar está sin saberse, la vista es
 * `esperando`: el mapa muestra CABA de lejos, sin punto, y no encuadra nada
 * (si encuadrara, la llegada de la referencia real ya no lo movería).
 *
 * La vista amplia de CABA NO es «tu ubicación»: no lleva el punto azul ni el
 * anillo de cercanía, ni se miden distancias desde ella.
 */

export type Coordenadas = [number, number];
/** Una fuente de la cadena: coordenadas, `null` (no hay) o `undefined` (todavía no se sabe). */
export type Fuente = Coordenadas | null | undefined;

export type RolDelMapa = "worker" | "employer" | "admin";
export type DesdeDonde = "ubicacion" | "disponible" | "perfil" | "local";

export interface FuentesDelCentro {
  /** El GPS del dispositivo con permiso, o «Estoy acá» de esta pestaña. */
  ubicacion?: Fuente;
  /** «Disponible ahora» vigente (sólo trabajador). */
  disponible?: Fuente;
  /** La zona del perfil (sólo trabajador). */
  perfil?: Fuente;
  /** La dirección del local (sólo comercio). */
  local?: Fuente;
}

/** Centro de la vista amplia: el medio de CABA. Nunca se muestra como un punto. */
export const CENTRO_CABA: Coordenadas = [-34.6037, -58.3816];
/**
 * Cuánto se espera la respuesta del GPS antes de seguir la cadena sin él. El
 * navegador puede no contestar nunca (el cartel de permiso sin responder): sin
 * este tope la vista quedaba `esperando` para siempre. Si el GPS llega
 * después, la referencia cambia y el mapa vuelve a encuadrar.
 */
export const ESPERA_GPS_MS = 8000;

/** Zoom de la vista amplia: entra la ciudad entera. */
export const ZOOM_AMPLIO = 11;
/** Zoom alrededor de una referencia real, cuando no hay nada para encuadrar. */
export const ZOOM_REFERENCIA = 14;

export type VistaDelMapa =
  | { estado: "esperando"; desde: null; centro: Coordenadas; zoom: number; conPunto: false }
  | { estado: "referencia"; desde: DesdeDonde; centro: Coordenadas; zoom: number; conPunto: true }
  | { estado: "amplia"; desde: null; centro: Coordenadas; zoom: number; conPunto: false };

/** El orden de la cadena para cada rol. */
export const CADENA_POR_ROL: Record<RolDelMapa, readonly DesdeDonde[]> = {
  worker: ["ubicacion", "disponible", "perfil"],
  employer: ["local", "ubicacion"],
  admin: ["ubicacion"],
};

const ESPERANDO: VistaDelMapa = { estado: "esperando", desde: null, centro: CENTRO_CABA, zoom: ZOOM_AMPLIO, conPunto: false };
const AMPLIA: VistaDelMapa = { estado: "amplia", desde: null, centro: CENTRO_CABA, zoom: ZOOM_AMPLIO, conPunto: false };

function esCoordenada(v: Fuente): v is Coordenadas {
  return Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1]);
}

/** Dónde abre el mapa para este rol con estas fuentes (ver la cadena arriba). */
export function centroDelMapa(rol: RolDelMapa, fuentes: FuentesDelCentro): VistaDelMapa {
  for (const desde of CADENA_POR_ROL[rol]) {
    const valor = fuentes[desde];
    if (valor === undefined) return ESPERANDO;
    if (esCoordenada(valor)) {
      return { estado: "referencia", desde, centro: valor, zoom: ZOOM_REFERENCIA, conPunto: true };
    }
  }
  return AMPLIA;
}

/** Un par de coordenadas sueltas (`latitude`/`longitude` de la API) como fuente. */
export function fuenteDe(
  lugar: { latitude?: number | null; longitude?: number | null } | null | undefined
): Fuente {
  if (lugar === undefined) return undefined;
  if (lugar === null || lugar.latitude == null || lugar.longitude == null) return null;
  return [lugar.latitude, lugar.longitude];
}

/** El punto desde el que se miden distancias: sólo una referencia real. */
export function origenDeLaVista(vista: VistaDelMapa): Coordenadas | null {
  return vista.estado === "referencia" ? vista.centro : null;
}

/**
 * Qué encuadrar al abrir, si hay resultados (turnos o personas): la referencia
 * y los más cercanos a ella (hasta tres, dentro de 15 km; `encuadre.ts`). En
 * la vista amplia, los más cercanos al centro de CABA, sin punto propio.
 * Vacío si no hay nada cerca o si todavía se espera la referencia: el mapa se
 * queda en `vista.centro` con `vista.zoom`.
 *
 * `todos`: entran todos los resultados, no sólo tres. Es lo de «Buscar
 * personas»: el título dice cuántas personas hay y el mapa tiene que
 * mostrarlas a todas; son pocas marcas, porque la gente de la zona va junta en
 * un círculo por barrio (Abril, 2026-12-28). Con una referencia real tampoco
 * rige el corte de 15 km: la búsqueda ya trae su radio (hasta 100 km) y todo
 * lo que devuelve está adentro. En la vista amplia, sin punto propio, el corte
 * sigue (si no, encuadraría el país).
 */
export function puntosDelEncuadre(
  vista: VistaDelMapa,
  resultados: { latitude?: number | null; longitude?: number | null }[],
  { todos = false }: { todos?: boolean } = {}
): Coordenadas[] {
  if (vista.estado === "esperando") return [];
  const cercanos = todos
    ? turnosParaEncuadrar(resultados, vista.centro, {
        cuantos: Infinity,
        ...(vista.estado === "referencia" ? { radioKm: Infinity } : {}),
      })
    : turnosParaEncuadrar(resultados, vista.centro);
  if (cercanos.length === 0) return [];
  return vista.conPunto ? [vista.centro, ...cercanos] : cercanos;
}
