// Los locales del comercio (ADR-0063): los tipos de la API y la lógica de las
// dos pantallas, «Tus locales» (`/profile/locales`) y «Para validar»
// (`/admin/locales`). La regla la decide el servidor; acá sólo se cuenta.

import { haversineKm } from "@/lib/map/geo";

export type EstadoLocal = "en_revision" | "validado" | "rechazado";

export interface Lugar {
  address: string;
  city: string;
  latitude: number;
  longitude: number;
}

export interface Local extends Lugar {
  id: string;
  name: string;
  is_main: boolean;
  status: EstadoLocal;
  rejection_reason: string | null;
}

/** Un local de la cola de administración (`GET /admin/locations/pending`). */
export interface LocalPendiente extends Lugar {
  id: string;
  company_user_id: string;
  company_name: string;
  business_verified: boolean;
  company_validated_locations: number;
  name: string;
  is_main: boolean;
  /** Desde cuándo está en revisión. */
  updated_at?: string | null;
}

export const MAX_NOMBRE_LOCAL = 60;
export const MAX_MOTIVO = 300;
const MIN_MOTIVO = 3;
/** El mismo corte que el servidor: a menos de esto el punto no es «otro lugar». */
const MISMO_PUNTO_KM = 0.03;

export const ESTADOS: Record<EstadoLocal, { rotulo: string; tono: "verde" | "ambar" | "rojo" }> = {
  validado: { rotulo: "Validado", tono: "verde" },
  en_revision: { rotulo: "En revisión", tono: "ambar" },
  rechazado: { rotulo: "Rechazado", tono: "rojo" },
};

export const MOTIVOS_DE_RECHAZO = [
  "No encontramos el local en esa dirección",
  "La dirección está incompleta",
  "El punto del mapa no coincide con la dirección",
] as const;

/** Cuántos hay en cada estado, en el orden en que se muestran; sin los que están en cero. */
export function cuentaPorEstado(locales: readonly Pick<Local, "status">[]) {
  return (["validado", "en_revision", "rechazado"] as const)
    .map((estado) => {
      const n = locales.filter((l) => l.status === estado).length;
      const rotulo =
        estado === "en_revision" ? "en revisión" : `${estado === "validado" ? "validado" : "rechazado"}${n === 1 ? "" : "s"}`;
      return { estado, n, rotulo };
    })
    .filter((c) => c.n > 0);
}

/** La línea de la fila «Tus locales» del perfil. */
export function resumenDeLocales(locales: readonly Pick<Local, "status">[]): string {
  if (locales.length === 0) return "Todavía no cargaste ninguno";
  if (locales.length === 1) return ESTADOS[locales[0].status].rotulo;
  return cuentaPorEstado(locales)
    .map((c) => `${c.n} ${c.rotulo}`)
    .join(" · ");
}

/** El barrio solo, para proponer el nombre del local: «Palermo, CABA» → «Palermo». */
export function barrioDe(city: string): string {
  return city.split(",")[0].trim().slice(0, MAX_NOMBRE_LOCAL);
}

const comparable = (texto: string) => texto.trim().split(/\s+/).join(" ").toLowerCase();

/** ¿Es otro lugar? Cambiar el nombre no lo es; correr el punto unos metros, tampoco. */
export function cambioElLugar(antes: Lugar, ahora: Lugar): boolean {
  if (comparable(antes.address) !== comparable(ahora.address) || comparable(antes.city) !== comparable(ahora.city)) {
    return true;
  }
  return haversineKm([antes.latitude, antes.longitude], [ahora.latitude, ahora.longitude]) > MISMO_PUNTO_KM;
}

/** Lo que falta para poder guardar un local; `null` = está completo. */
export function faltaParaGuardar(nombre: string, lugar: Partial<Lugar>): string | null {
  if (lugar.latitude === undefined || lugar.longitude === undefined) return "Buscá la dirección y elegila";
  if (!lugar.address?.trim()) return "Falta la dirección";
  if (!lugar.city?.trim()) return "Falta el barrio";
  if (!nombre.trim()) return "Ponele un nombre al local";
  return null;
}

export function motivoSirve(motivo: string): boolean {
  return motivo.trim().length >= MIN_MOTIVO;
}

/** El lugar tal como se mostró: es sobre lo que se decide. */
export function lugarRevisado({ address, city, latitude, longitude }: Lugar): Lugar {
  return { address, city, latitude, longitude };
}

/** Un enlace común a Google Maps para mirar si el local existe. No se llama a nada desde acá. */
export function enlaceDeBusqueda(local: Pick<LocalPendiente, "company_name" | "address" | "city">): string {
  const buscar = [local.company_name, local.address, local.city].join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(buscar)}`;
}

export function localesValidadosDe(n: number): string {
  if (n === 0) return "Es su primer local";
  return n === 1 ? "Ya tiene 1 local validado" : `Ya tiene ${n} locales validados`;
}

export function cuantosEsperan(total: number): string {
  return total === 1 ? "1 local espera" : `${total} locales esperan`;
}

export function cuantosEsperanLaConstancia(total: number): string {
  return total === 1 ? "1 espera la constancia" : `${total} esperan la constancia`;
}

/** Qué le falta a un comercio para que le validen un local, según el estado de
 *  su constancia (`negocio_verificado`). `null` = nada: ya está verificado. */
export function loQueFaltaDeLaConstancia(estado: string | undefined): string | null {
  if (estado === "verificada") return null;
  return estado === "pendiente" ? "Estamos revisando tu constancia" : "Falta subir tu constancia";
}
