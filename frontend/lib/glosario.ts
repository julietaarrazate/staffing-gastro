/**
 * Glosario de palabras que no van en los textos que lee la gente (pedido de
 * Julieta, 2026-12-20). Todo el producto va en español rioplatense, entendible
 * para un mozo o el dueño de un bar sin que nadie se lo explique: nada de
 * inglés ni de jerga de oficina o de software.
 *
 * Lo hace cumplir `glosario.test.ts`, que recorre los textos visibles de
 * `app/`, `components/` y `lib/` y falla con archivo, línea y reemplazo.
 * Criterio y dudas: `docs/design-system/voz.md` → «Glosario».
 *
 * Para sumar una palabra: una entrada acá. Para permitirla en un lugar puntual,
 * una línea en `EXCEPCIONES_POR_ARCHIVO` de la prueba, con el motivo.
 */

export type EntradaGlosario = {
  /** Cómo se escribe, en todas sus formas (sin distinguir mayúsculas). */
  formas: string[];
  /** Qué decir en su lugar. */
  reemplazo: string;
};

export const GLOSARIO: EntradaGlosario[] = [
  { formas: ["check-in", "check in", "checkin"], reemplazo: "«marcar la llegada» o «la llegada»" },
  { formas: ["check-out", "check out", "checkout"], reemplazo: "«marcar la salida» o «la salida»" },
  { formas: ["dress code"], reemplazo: "«vestimenta»" },
  { formas: ["c/u"], reemplazo: "«por persona» o «cada uno»" },
  { formas: ["push"], reemplazo: "«avisos en el teléfono»" },
  { formas: ["feed"], reemplazo: "«Inicio» o «la lista de turnos»" },
  { formas: ["match", "matchear", "matcheo", "matcheaste", "matcheó"], reemplazo: "«elegir», «coincidir»" },
  { formas: ["onboarding"], reemplazo: "«primeros pasos» o «bienvenida»" },
  { formas: ["dashboard"], reemplazo: "«panel»" },
  { formas: ["rating", "ratings"], reemplazo: "«calificación»" },
  { formas: ["review", "reviews"], reemplazo: "«reseña» o «calificación»" },
  { formas: ["feedback"], reemplazo: "«opinión» o «comentarios»" },
  { formas: ["staff"], reemplazo: "«personal» o «equipo»" },
  { formas: ["ticket", "tickets"], reemplazo: "«consulta» (en un bar, «ticket» es la comanda o la factura)" },
  { formas: ["token"], reemplazo: "no nombrarlo: «el enlace está incompleto» o «el código»" },
  { formas: ["scroll"], reemplazo: "«la ruedita del mouse» o «deslizar»" },
  { formas: ["tips"], reemplazo: "«propinas» o «consejos»" },
  { formas: ["no-show", "no show"], reemplazo: "«ausencia» o «no se presentó»" },
  { formas: ["password"], reemplazo: "«contraseña»" },
  { formas: ["login", "log in", "logout", "log out", "sign in", "sign up"], reemplazo: "«entrar», «salir», «crear cuenta»" },
  { formas: ["settings"], reemplazo: "«ajustes»" },
  { formas: ["badge"], reemplazo: "«sello» o «insignia»" },
  { formas: ["skill", "skills"], reemplazo: "«lo que sabés hacer» o «experiencia»" },
  { formas: ["upload", "download"], reemplazo: "«subir» o «bajar»" },
  { formas: ["shift", "shifts"], reemplazo: "«turno»" },
  { formas: ["worker", "workers"], reemplazo: "«quien trabaja», «trabajador»" },
  { formas: ["employer", "employers"], reemplazo: "«el local», «comercio»" },
];

/** Marcas y nombres propios: se sacan del texto antes de buscar. */
export const MARCAS = ["Google Play", "Google", "WhatsApp", "Mercado Pago", "Instagram", "LinkedIn", "App Store"];

const ESCAPAR = /[.*+?^${}()|[\]\\/]/g;

function patron(formas: string[]): RegExp {
  const alternativas = formas.map((f) => f.replace(ESCAPAR, "\\$&").replace(/[ -]/g, "[\\s-]")).join("|");
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternativas})(?![\\p{L}\\p{N}])`, "iu");
}

const PATRONES = GLOSARIO.map((entrada) => ({ entrada, re: patron(entrada.formas) }));

export type Hallazgo = { palabra: string; reemplazo: string };

/** Las palabras del glosario que aparecen en un texto (una por entrada). */
export function buscarJerga(texto: string): Hallazgo[] {
  let limpio = texto;
  for (const marca of MARCAS) limpio = limpio.replaceAll(marca, " ");
  const hallazgos: Hallazgo[] = [];
  for (const { entrada, re } of PATRONES) {
    const m = re.exec(limpio);
    if (m) hallazgos.push({ palabra: m[0], reemplazo: entrada.reemplazo });
  }
  return hallazgos;
}
