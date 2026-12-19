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
    identity_submitted: "Identidad enviada",
    identity_verified: "Identidad verificada",
    first_application: "Primera postulación",
    first_shift_confirmed: "Primer turno confirmado",
  },
  employers: {
    signups: "Altas",
    email_confirmed: "Email confirmado",
    profile_created: "Perfil de comercio creado",
    verification_submitted: "Verificación enviada",
    verified: "Comercio verificado",
    first_shift_published: "Primer turno publicado",
    first_shift_covered: "Primer turno cubierto",
  },
};

export function etiquetaPaso(rol: RolEmbudo, key: string): string {
  return PASOS[rol][key] ?? key;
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

/** Lo que se lee de corrido para quien usa un lector de pantalla. */
export function resumenPaso(rol: RolEmbudo, paso: FunnelStep, indice: number): string {
  const base = `${etiquetaPaso(rol, paso.key)}: ${paso.count}`;
  if (indice === 0) return base;
  return `${base}, ${textoPct(paso.pct_of_previous)} del paso anterior y ${textoPct(paso.pct_of_signups)} de las altas`;
}
