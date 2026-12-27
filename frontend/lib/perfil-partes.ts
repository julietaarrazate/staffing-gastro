/**
 * «Editar perfil» de quien trabaja, por partes: qué campos tiene cada una, qué
 * dice su renglón del resumen y qué se manda al guardarla. Sin React: lo usa
 * `components/WorkerProfileForm.tsx`.
 */
import type { CvValue } from "@/components/CvUpload";
import { plural } from "@/lib/format";
import { LIMITES } from "@/lib/limites";
import { SKILL_LABELS, type WorkerProfile, type WorkerSkill } from "@/lib/types";
import type { WorkerProfileInput } from "@/lib/worker-profile";

export type Parte = "zona" | "oficio" | "sobre" | "idiomas" | "cv";
/** Las partes que se escriben o se eligen; el CV se compara aparte. */
export type ParteDeTexto = Exclude<Parte, "cv">;

export const PARTES: readonly Parte[] = ["zona", "oficio", "sobre", "idiomas", "cv"];

export const TITULO_PARTE: Record<Parte, string> = {
  zona: "Zona",
  oficio: "Oficio",
  sobre: "Sobre mí",
  idiomas: "Idiomas y certificaciones",
  cv: "CV",
};

/** Lo que se edita, como está en los campos (texto crudo). */
export interface Valores {
  city: string;
  latitude: number | null;
  longitude: number | null;
  skills: WorkerSkill[];
  /** Texto, no número: así el campo se puede vaciar y no queda «07» (U052). */
  years: string;
  bio: string;
  /** Separados por comas; se guardan como lista. */
  languagesText: string;
  certificationsText: string;
}

export const CLAVES_DE_PARTE: Record<ParteDeTexto, readonly (keyof Valores)[]> = {
  zona: ["city", "latitude", "longitude"],
  oficio: ["skills", "years"],
  sobre: ["bio"],
  idiomas: ["languagesText", "certificationsText"],
};

/** Lo escrito en una parte y lo que había cuando se empezó a escribir. */
export interface BorradorParte {
  base: Partial<Valores>;
  valores: Partial<Valores>;
}

/** Lo que el perfil guarda además del CV y de la foto. */
export type FormFields = Pick<
  WorkerProfileInput,
  | "city"
  | "bio"
  | "skills"
  | "years_experience"
  | "languages"
  | "certifications"
  | "latitude"
  | "longitude"
  | "is_available"
>;

/** Vacío o no numérico = 0 (el backend no acepta null); se respeta el tope. */
export function parseYears(text: string): number {
  const n = parseInt(text, 10);
  if (Number.isNaN(n)) return LIMITES.aniosExperienciaMin;
  return Math.min(LIMITES.aniosExperienciaMax, Math.max(LIMITES.aniosExperienciaMin, n));
}

/** "Español, Inglés" → ["Español", "Inglés"] (limpia vacíos y espacios). */
function parseList(text: string): string[] {
  return text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Los campos tal como arrancan con lo que tiene el servidor (o vacíos). */
export function valoresDe(p: WorkerProfile | null): Valores {
  return {
    city: p?.city ?? "",
    latitude: p?.latitude ?? null,
    longitude: p?.longitude ?? null,
    skills: p?.skills ?? [],
    years: String(p?.years_experience ?? 0),
    bio: p?.bio ?? "",
    languagesText: (p?.languages ?? []).join(", "),
    certificationsText: (p?.certifications ?? []).join(", "),
  };
}

/** Los campos como los espera el servidor. */
export function camposDe(v: Valores, disponible: boolean): FormFields {
  return {
    city: v.city || null,
    bio: v.bio.trim() || null,
    skills: v.skills,
    years_experience: parseYears(v.years),
    languages: parseList(v.languagesText),
    certifications: parseList(v.certificationsText),
    latitude: v.latitude,
    longitude: v.longitude,
    is_available: disponible,
  };
}

/**
 * Sólo lo que la persona tocó respecto de lo que había cuando abrió. El resto
 * no se manda: `saveProfilePart` pone lo que tiene el servidor, así algo
 * abierto desde antes no revierte «Disponible» o la zona cambiados desde el
 * Inicio o el Mapa (ESC-03, 2026-11-19). La zona va junta: ciudad y
 * coordenadas cambian siempre en un mismo gesto del selector.
 */
export function changedFields(now: FormFields, loaded: FormFields): Partial<FormFields> {
  const out: Partial<FormFields> = {};
  const differs = (k: keyof FormFields) => JSON.stringify(now[k]) !== JSON.stringify(loaded[k]);
  for (const k of [
    "bio",
    "skills",
    "years_experience",
    "languages",
    "certifications",
    "is_available",
  ] as const) {
    if (differs(k)) (out as Record<string, unknown>)[k] = now[k];
  }
  if (differs("city") || differs("latitude") || differs("longitude")) {
    out.city = now.city;
    out.latitude = now.latitude;
    out.longitude = now.longitude;
  }
  return out;
}

/** Los cambios de una parte: lo que se manda al tocar su «Guardar». */
export function cambiosDe(borrador: BorradorParte | undefined): Partial<FormFields> {
  if (!borrador) return {};
  const vacio = valoresDe(null);
  return changedFields(
    camposDe({ ...vacio, ...borrador.valores }, true),
    camposDe({ ...vacio, ...borrador.base }, true)
  );
}

/**
 * Lo que queda de un borrador cuando el guardado salió bien. Se compara por
 * contenido (mientras viajaba se pudo cerrar y reabrir la parte, que arma otro
 * objeto): si dice lo mismo que se mandó, no queda nada; si la persona siguió
 * escribiendo, queda eso, contado desde lo recién guardado.
 */
export function despuesDeGuardar(
  actual: BorradorParte | undefined,
  enviado: BorradorParte | undefined
): BorradorParte | undefined {
  if (!actual || !enviado) return actual;
  const queda = { base: enviado.valores, valores: actual.valores };
  return Object.keys(cambiosDe(queda)).length > 0 ? queda : undefined;
}

/** ¿El servidor ya tiene todo lo que ese borrador cambiaba? */
export function yaGuardado(borrador: BorradorParte, p: WorkerProfile): boolean {
  const servidor = camposDe(valoresDe(p), true);
  return Object.entries(cambiosDe(borrador)).every(
    ([k, v]) => JSON.stringify(v) === JSON.stringify(servidor[k as keyof FormFields])
  );
}

function tomar(v: Valores, claves: readonly (keyof Valores)[]): Partial<Valores> {
  return Object.fromEntries(claves.map((k) => [k, v[k]])) as Partial<Valores>;
}

/**
 * La parte al abrirla: arranca con lo guardado. Si ya había algo escrito, se
 * conserva, y lo que la persona no tocó se pone al día con lo guardado.
 */
export function abrirBorrador(
  parte: ParteDeTexto,
  previo: BorradorParte | undefined,
  guardado: Valores
): BorradorParte {
  const claves = CLAVES_DE_PARTE[parte];
  if (!previo) return { base: tomar(guardado, claves), valores: tomar(guardado, claves) };
  const base: Record<string, unknown> = { ...previo.base };
  const valores: Record<string, unknown> = { ...previo.valores };
  // La zona se pone al día entera o nada: ciudad y coordenadas van juntas.
  const grupos = parte === "zona" ? [claves] : claves.map((k) => [k]);
  for (const grupo of grupos) {
    const sinTocar = grupo.every((k) => JSON.stringify(valores[k]) === JSON.stringify(base[k]));
    if (!sinTocar) continue;
    for (const k of grupo) {
      base[k] = guardado[k];
      valores[k] = guardado[k];
    }
  }
  return { base: base as Partial<Valores>, valores: valores as Partial<Valores> };
}

/**
 * ¿El CV del formulario es el mismo que se cargó? Si lo es, al guardar no se
 * mandan sus campos: `saveProfilePart` pone el que tiene el servidor en ese
 * momento. Así algo abierto desde antes no repone un CV que la persona ya
 * cambió o sacó en otro lado (revisión del 2026-11-19: el perfil quedaba
 * apuntando a un archivo borrado). Y sólo el guardado tiene link.
 */
export function sameCv(cv: CvValue, saved: CvValue): boolean {
  return (
    (cv.file?.public_id ?? null) === (saved.file?.public_id ?? null) &&
    cv.url.trim() === saved.url.trim() &&
    cv.fileName === saved.fileName
  );
}

export function cvDe(p: WorkerProfile | null): CvValue {
  return { file: p?.cv_file ?? null, url: p?.cv_url ?? "", fileName: p?.cv_filename ?? null };
}

export interface Renglon {
  /** Lo cargado, con palabras; si falta, lo dice. */
  texto: string;
  falta: boolean;
}

/** «Mozo/a», «Mozo/a y Bartender · 6 años», «Mozo/a · 4 años · 6 habilidades». */
function textoOficio(skills: WorkerSkill[], years: number): string {
  const anios = years > 0 ? plural(years, "año", "años") : null;
  if (skills.length === 2) {
    return [skills.map((s) => SKILL_LABELS[s]).join(" y "), anios].filter(Boolean).join(" · ");
  }
  return [
    SKILL_LABELS[skills[0]],
    anios,
    skills.length > 2 ? `${skills.length} habilidades` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Lo que dice el renglón de cada parte, con lo que tiene el servidor. */
export function renglonDe(parte: Parte, p: WorkerProfile | null): Renglon {
  const hay = (texto: string): Renglon => ({ texto, falta: false });
  const falta = (texto: string): Renglon => ({ texto, falta: true });
  switch (parte) {
    case "zona":
      return p?.city ? hay(p.city) : falta("Falta tu zona");
    case "oficio":
      return p && p.skills.length > 0
        ? hay(textoOficio(p.skills, p.years_experience))
        : falta("Falta elegir en qué trabajás");
    case "sobre": {
      const bio = p?.bio?.trim();
      return bio ? hay(bio) : falta("Falta contar tu experiencia");
    }
    case "idiomas": {
      const texto = [(p?.languages ?? []).join(", "), (p?.certifications ?? []).join(", ")]
        .filter(Boolean)
        .join(" · ");
      return texto ? hay(texto) : falta("Faltan tus idiomas y certificaciones");
    }
    case "cv": {
      const cv = cvDe(p);
      if (cv.file) return hay(cv.fileName ? `Cargado: ${cv.fileName}` : "Cargado");
      if (cv.url) return hay(cv.fileName ? `Cargado: ${cv.fileName}` : "Cargado como link");
      return falta("Falta tu CV");
    }
  }
}
