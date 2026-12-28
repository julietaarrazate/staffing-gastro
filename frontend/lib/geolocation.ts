/**
 * La posición del teléfono, una vez.
 *
 * Dos intentos (repaso de geolocalización, 2026-12-28). El primero pide
 * precisión alta y una posición recién tomada. Si falla por algo que no sea
 * el permiso (sin señal bajo techo, o se agotó el tiempo), el segundo acepta
 * la posición por wifi o antenas y una de hace hasta un minuto: es lo que
 * suele haber adentro de un local, y alcanza para ubicarse. Pero sólo si el
 * teléfono dice que el error es de menos de 200 metros: la de una antena sola
 * puede caer a un kilómetro, y con eso la llegada se rechazaría «por estar
 * lejos» a quien está en la puerta, o el punto de un local quedaría corrido.
 * Esa posición no sirve: se dice que no se encontró.
 *
 * El mensaje dice lo que pasó. Antes toda falla decía «Activá los permisos»,
 * también con el permiso dado, y mandaba a la persona a buscar un ajuste que
 * no tenía nada mal.
 */

const PERMISO_NEGADO = 1; // GeolocationPositionError.PERMISSION_DENIED

/** Error máximo, en metros, que se le acepta a la posición del segundo intento. */
const ERROR_MAXIMO_M = 200;

const MENSAJE_PERMISO = "No pudimos acceder a tu ubicación. Activá los permisos de ubicación.";
const MENSAJE_SIN_SENAL =
  "No encontramos tu ubicación. Probá de nuevo cerca de una ventana o al aire libre.";

/** `accuracy`: el error que el teléfono informa para esa posición, en metros
 *  enteros, si lo dice. Al marcar la llegada el servidor lo suma al radio del
 *  local, con tope: adentro de un local el teléfono se ubica con 50 a 200 m de
 *  error y quien está en la puerta figuraba «lejos». */
export type Posicion = { latitude: number; longitude: number; accuracy?: number };

function pedir(opciones: PositionOptions, errorMaximoM?: number): Promise<Posicion> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const errorM = position.coords.accuracy;
        if (errorMaximoM !== undefined && typeof errorM === "number" && errorM > errorMaximoM) {
          reject(new Error("posición imprecisa"));
          return;
        }
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          ...(typeof errorM === "number" && Number.isFinite(errorM) && errorM >= 0
            ? { accuracy: Math.round(errorM) }
            : {}),
        });
      },
      (error) => reject(error),
      opciones
    );
  });
}

function permisoNegado(error: unknown): boolean {
  return (error as { code?: number } | null)?.code === PERMISO_NEGADO;
}

/** ¿El error de `getCurrentPosition` es que falta el permiso de ubicación (y
 *  no que el teléfono no logró ubicarse)? */
export function faltaElPermiso(error: unknown): boolean {
  return error instanceof Error && error.message === MENSAJE_PERMISO;
}

export async function getCurrentPosition(): Promise<Posicion> {
  if (!navigator.geolocation) {
    throw new Error("Tu navegador no soporta geolocalización");
  }
  try {
    return await pedir({ enableHighAccuracy: true, timeout: 10_000 });
  } catch (error) {
    if (permisoNegado(error)) throw new Error(MENSAJE_PERMISO);
  }
  try {
    return await pedir(
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
      ERROR_MAXIMO_M
    );
  } catch (error) {
    throw new Error(permisoNegado(error) ? MENSAJE_PERMISO : MENSAJE_SIN_SENAL);
  }
}
