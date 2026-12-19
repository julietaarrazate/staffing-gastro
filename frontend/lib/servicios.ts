// «Servicios» del panel de admin: uso y cupo de cada servicio externo y lo
// que vence (ADR-0030). Los cortes del semáforo los decide el backend
// (`admin/domain/servicios.py`); acá sólo se les pone texto.

export type Semaforo = "verde" | "amarillo" | "rojo" | "sin_dato" | "a_mano";

export type Medicion = {
  nombre: string;
  porcentaje: number;
  detalle: string;
  al_tope: string;
  semaforo: Semaforo;
};

export type Servicio = {
  clave: string;
  nombre: string;
  para_que: string;
  plan: string;
  panel_url: string;
  medido: boolean;
  que_mirar: string;
  semaforo: Semaforo;
  mediciones: Medicion[];
};

export type Vencimiento = {
  id: string;
  servicio: string;
  concepto: string;
  /** `AAAA-MM-DD`, día de Argentina. */
  vence: string;
  nota: string | null;
  dias: number;
  semaforo: Semaforo;
};

export type Servicios = {
  aviso_porcentaje: number;
  critico_porcentaje: number;
  servicios: Servicio[];
  vencimientos: Vencimiento[];
};

/** El semáforo nunca va sólo en color: siempre con estas palabras. */
export function textoDeUso(semaforo: Semaforo): string {
  switch (semaforo) {
    case "verde":
      return "Bien";
    case "amarillo":
      return "Cerca del tope";
    case "rojo":
      return "Al límite";
    case "a_mano":
      return "Se mira a mano";
    default:
      return "Sin dato";
  }
}

export function cuandoVence(dias: number): string {
  if (dias < -1) return `Venció hace ${-dias} días`;
  if (dias === -1) return "Venció ayer";
  if (dias === 0) return "Vence hoy";
  if (dias === 1) return "Vence mañana";
  return `Vence en ${dias} días`;
}

/** `2027-01-18` → `18/01/2027`, sin pasar por `Date` (no hay hora ni zona). */
export function fechaCorta(vence: string): string {
  const [anio, mes, dia] = vence.split("-");
  return `${dia}/${mes}/${anio}`;
}

/** El ancho de la barra: 100 como máximo, y un mínimo que se vea. */
export function anchoDeBarra(porcentaje: number): number {
  if (porcentaje <= 0) return 0;
  return Math.min(100, Math.max(2, porcentaje));
}
