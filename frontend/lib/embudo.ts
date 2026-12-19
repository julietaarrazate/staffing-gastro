// El embudo de «Métricas» (`GET /admin/funnel`): los textos de cada paso y las
// cuentas de la barra. Las claves las manda el backend
// (`WORKER_FUNNEL_KEYS` y `EMPLOYER_FUNNEL_KEYS` en `admin/application/services.py`).

import type { FunnelStep } from "@/lib/types";

export type RolEmbudo = "workers" | "employers";

const PASOS: Record<RolEmbudo, Record<string, string>> = {
  workers: {
    signups: "Altas",
    email_confirmed: "Email confirmado",
    profile_complete: "Perfil completo (zona y oficio)",
    first_application: "Primera postulación",
    first_shift_confirmed: "Primer turno confirmado",
  },
  employers: {
    signups: "Altas",
    email_confirmed: "Email confirmado",
    profile_created: "Perfil de comercio creado",
    first_shift_published: "Primer turno publicado",
    first_shift_covered: "Primer turno cubierto",
  },
};

/** Las filas de verificación, aparte del embudo. */
const VERIFICACION: Record<RolEmbudo, Record<string, string>> = {
  workers: {
    identity_submitted: "Identidad enviada",
    identity_verified: "Identidad verificada",
  },
  employers: {
    verification_submitted: "Verificación enviada",
    verified: "Comercio verificado",
  },
};

/** Título chico de la rama de verificación de cada rol. */
export const TITULO_VERIFICACION: Record<RolEmbudo, string> = {
  workers: "Verificación (no es requisito para postularse)",
  employers: "Verificación (no es requisito para publicar)",
};

export function etiquetaPaso(rol: RolEmbudo, key: string): string {
  return PASOS[rol][key] ?? VERIFICACION[rol][key] ?? key;
}

/** Ancho de la barra de un paso, de 0 a 100, proporcional a las altas (el
 * primer paso). Sin altas, sin barra; un paso con gente nunca queda invisible. */
export function anchoBarra(count: number, altas: number): number {
  if (altas <= 0 || count <= 0) return 0;
  return Math.max(2, Math.min(100, (count / altas) * 100));
}

/** «67 %» o «—» cuando no hay con qué calcularlo. */
export function textoPct(p: number | null): string {
  return p === null ? "—" : `${Math.round(p)} %`;
}

/** Lo que se lee de corrido para quien usa un lector de pantalla. En la rama
 * de verificación, el «paso» de referencia es el perfil completo o creado. */
export function resumenPaso(
  rol: RolEmbudo,
  paso: FunnelStep,
  indice: number,
  rama: "embudo" | "verificacion" = "embudo"
): string {
  const base = `${etiquetaPaso(rol, paso.key)}: ${paso.count}`;
  if (rama === "embudo" && indice === 0) return base;
  return `${base}, ${textoPct(paso.pct_of_previous)} ${rama === "verificacion" ? textoBase(rol) : "del paso anterior"} y ${textoPct(paso.pct_of_signups)} de las altas`;
}

/** «de quienes completaron el perfil» / «de quienes crearon el perfil». */
export function textoBase(rol: RolEmbudo): string {
  return rol === "workers" ? "de quienes completaron el perfil" : "de quienes crearon el perfil";
}
