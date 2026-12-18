"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/api";
import { getErrorMessage, isNotFound } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import { SKILL_LABELS, WORKER_SKILLS, WorkerProfile, WorkerSkill } from "@/lib/types";
import LocationPicker, { LocationSelection } from "@/components/LocationPicker";
import CvUpload, { CvValue, NO_CV } from "@/components/CvUpload";
import { openCv } from "@/lib/cv";
import { saveProfilePart, WorkerProfileInput } from "@/lib/worker-profile";
import { Button, ErrorBanner, Skeleton, TextField, Toggle } from "@/components/ui";
import { normalizeUserLink } from "@/lib/safe-url";
import { LIMITES } from "@/lib/limites";
import { useEsCompu } from "@/lib/use-es-compu";

/**
 * Encabezado de sección con ícono de acento (mismo patrón que los
 * `StatTile` de `WorkerGameCard`, escalado a label): sin esto, todo el
 * formulario quedaba en un solo gris monocromo, sin nada del lenguaje de
 * color de la tarjeta de arriba — reporte real de Julieta con captura,
 * "que se vea con color lo que va con color". Sólo dos secciones lo usan
 * (Ubicación, Años de experiencia): son las dos con un acento YA
 * establecido en otro lado (el naranja de "Tu zona" acá abajo, el celeste
 * del mismo dato en el stat tile de WorkerGameCard) — no se inventa color
 * nuevo para el resto.
 */
/** El nombre de un grupo del formulario. Con la dirección suave (2026-11-20)
 * va sin el ícono de color que llevaba antes. */
function FieldHeading({ children, titulo = false }: { children: React.ReactNode; titulo?: boolean }) {
  // `titulo` (ADR-0033): el nombre de una tarjeta, no el de un campo.
  return <p className={`${titulo ? "tarjeta-compu-titulo " : ""}text-sm font-semibold text-ink`}>{children}</p>;
}

/** "Español, Inglés" → ["Español", "Inglés"] (limpia vacíos y espacios). */
/** Vacío o no numérico = 0 (el backend no acepta null); se respeta el tope. */
export function parseYears(text: string): number {
  const n = parseInt(text, 10);
  if (Number.isNaN(n)) return LIMITES.aniosExperienciaMin;
  return Math.min(LIMITES.aniosExperienciaMax, Math.max(LIMITES.aniosExperienciaMin, n));
}

function parseList(text: string): string[] {
  return text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * ¿El CV del formulario es el mismo que se cargó? Si lo es, al guardar no se
 * mandan sus campos: `saveProfilePart` pone el que tiene el servidor en ese
 * momento. Así un formulario abierto desde antes no repone un CV que la
 * persona ya cambió o sacó en otro lado (revisión del 2026-11-19: el perfil
 * quedaba apuntando a un archivo borrado). Y sólo el guardado tiene link.
 */
function sameCv(cv: CvValue, saved: CvValue): boolean {
  return (
    (cv.file?.public_id ?? null) === (saved.file?.public_id ?? null) &&
    cv.url.trim() === saved.url.trim() &&
    cv.fileName === saved.fileName
  );
}

/** Lo que el formulario edita (sin el CV, que se compara con `sameCv`). */
type FormFields = Pick<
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

function fieldsOf(p: WorkerProfile): FormFields {
  return {
    city: p.city ?? null,
    bio: p.bio?.trim() || null,
    skills: p.skills,
    years_experience: p.years_experience,
    languages: p.languages ?? [],
    certifications: p.certifications ?? [],
    latitude: p.latitude ?? null,
    longitude: p.longitude ?? null,
    is_available: p.is_available,
  };
}

/**
 * Sólo lo que la persona tocó respecto de lo que cargó el formulario. El
 * resto no se manda: `saveProfilePart` pone lo que tiene el servidor, así un
 * formulario abierto desde antes no revierte «Disponible» o la zona cambiados
 * desde el Inicio o el Mapa (ESC-03, 2026-11-19). La zona va junta: ciudad y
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

const FORM_ID = "form-perfil-trabajador";

export default function WorkerProfileForm({
  encabezado = null,
}: {
  /** ADR-0033: desde `lg`, el lugar del encabezado de la pantalla donde va
   *  «Guardar cambios» (con el aviso de error o de «guardado»). Sin él, o en el
   *  celular y la tablet, el botón va al pie del formulario. */
  encabezado?: HTMLElement | null;
}) {
  const { token } = useAuth();
  const compu = useEsCompu();
  const [exists, setExists] = useState(false);
  const [city, setCity] = useState("");
  const [skills, setSkills] = useState<WorkerSkill[]>([]);
  // Texto, no número: así el campo se puede vaciar y no queda «07» (U052). El
  // backend exige un entero 0-80 (default 0), por eso vacío se guarda como 0.
  const [yearsExperience, setYearsExperience] = useState("0");
  const [bio, setBio] = useState("");
  // Idiomas y certificaciones se editan como texto separado por comas y se
  // guardan como lista (el modelo/API ya los soporta; el form no los exponía).
  const [languagesText, setLanguagesText] = useState("");
  const [certificationsText, setCertificationsText] = useState("");
  const [cv, setCv] = useState<CvValue>(NO_CV);
  // El CV tal como está guardado, y de qué perfil: sólo ése se puede abrir
  // (con un link que vence, ADR-0021). Uno recién subido, después de guardar.
  const [savedCv, setSavedCv] = useState<CvValue>(NO_CV);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [isAvailable, setIsAvailable] = useState(true);
  // Lo que se cargó (o se guardó por última vez): contra eso se arma el diff.
  const [loadedFields, setLoadedFields] = useState<FormFields | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const rememberSaved = useCallback((p: WorkerProfile) => {
    const stored: CvValue = {
      file: p.cv_file ?? null,
      url: p.cv_url ?? "",
      fileName: p.cv_filename ?? null,
    };
    setCv(stored);
    setSavedCv(stored);
    setProfileId(p.id);
  }, []);

  // Llena el formulario y lo «cargado» con lo que tiene el servidor: al abrir y
  // después de guardar, así la pantalla muestra lo que quedó (p. ej. una zona
  // cambiada en otro lado) y el próximo guardado compara contra esa verdad.
  const applyProfile = useCallback(
    (p: WorkerProfile) => {
      setCity(p.city ?? "");
      setSkills(p.skills);
      setYearsExperience(String(p.years_experience));
      setBio(p.bio ?? "");
      setLanguagesText((p.languages ?? []).join(", "));
      setCertificationsText((p.certifications ?? []).join(", "));
      rememberSaved(p);
      setLatitude(p.latitude ?? null);
      setLongitude(p.longitude ?? null);
      setIsAvailable(p.is_available);
      setLoadedFields(fieldsOf(p));
    },
    [rememberSaved]
  );

  const load = useCallback(() => {
    if (!token) return;
    setLoading(true);
    setLoadError(null);
    api
      .get<WorkerProfile>("/workers/me/profile", token)
      .then((p) => {
        setExists(true);
        applyProfile(p);
      })
      .catch((err) => {
        // Sólo un 404 real significa "todavía no hay perfil". Cualquier otro
        // error (red, 5xx) NO puede interpretarse como eso: si lo hiciéramos,
        // el próximo submit haría POST y pisaría un perfil existente.
        if (isNotFound(err)) {
          setExists(false);
        } else {
          setLoadError(getErrorMessage(err, "No pudimos cargar tu perfil"));
        }
      })
      .finally(() => setLoading(false));
  }, [token, applyProfile]);

  useEffect(() => {
    load();
  }, [load]);

  function toggleSkill(skill: WorkerSkill) {
    setSkills((prev) =>
      prev.includes(skill) ? prev.filter((s) => s !== skill) : [...prev, skill]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    // El archivo subido va como referencia (protegido); el link pegado,
    // aparte. Sólo si la persona tocó el CV en este formulario (`sameCv`).
    const cvFields = {
      cv_file: cv.file,
      cv_url: cv.file ? null : normalizeUserLink(cv.url),
      cv_filename: cv.file || cv.url.trim() ? cv.fileName : null,
    };
    const current: FormFields = {
      city: city || null,
      bio: bio.trim() || null,
      skills,
      years_experience: parseYears(yearsExperience),
      languages: parseList(languagesText),
      certifications: parseList(certificationsText),
      latitude,
      longitude,
      is_available: isAvailable,
    };
    // Perfil existente: sólo lo tocado (y el CV si cambió). Perfil nuevo: todo.
    const changes: Partial<WorkerProfileInput> = {
      ...(exists && loadedFields ? changedFields(current, loadedFields) : current),
      ...(exists && sameCv(cv, savedCv) ? {} : cvFields),
    };
    setSubmitting(true);
    try {
      if (exists) {
        // El endpoint reemplaza, no parchea, y la foto se sube desde otro
        // componente (el hero de `WorkerGameCard`). `saveProfilePart` relee el
        // perfil justo antes de guardar y pone los cambios del formulario
        // encima: así guardar el formulario no revierte una foto cambiada
        // después de abrirlo.
        applyProfile(await saveProfilePart(token, changes));
      } else {
        // Todavía no hay perfil: no hay nada que preservar.
        const payload: WorkerProfileInput = {
          ...current,
          ...cvFields,
          photo_url: null,
          birth_date: null,
        };
        applyProfile(await api.post<WorkerProfile>("/workers/me/profile", payload, token));
      }
      setExists(true);
      setSaved(true);
    } catch (err) {
      setError(getErrorMessage(err, "No se pudo guardar el perfil"));
    } finally {
      setSubmitting(false);
    }
  }

  // ADR-0033: al terminar de guardar (con error o con «Perfil guardado») el aviso vive en el
  // encabezado; si la página está desplazada, se lo trae a la vista. Sólo en la compu.
  useEffect(() => {
    if (compu && encabezado && (saved || error)) encabezado.scrollIntoView({ block: "nearest" });
  }, [compu, encabezado, saved, error]);

  if (loading) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-20 w-20 rounded-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (loadError) {
    return <ErrorBanner message={loadError} onRetry={load} />;
  }

  // El aviso y el botón de guardar: al pie del formulario, o (ADR-0033, desde
  // `lg`) en el encabezado de la pantalla. El mismo botón, el mismo manejador.
  const alEncabezado = compu && encabezado;
  const guardar = (
    <>
      {error && (
        <p role="alert" className="aviso-guardar-compu break-words text-sm text-danger-text">
          {error}
        </p>
      )}
      {saved && (
        <p className="aviso-guardar-compu text-sm font-medium text-success-text">Perfil guardado</p>
      )}
      <Button
        type="submit"
        form={FORM_ID}
        loading={submitting}
        disabled={submitting}
        className={alEncabezado ? "boton-compu boton-compu-ambar" : undefined}
      >
        {exists ? "Guardar cambios" : "Crear perfil"}
      </Button>
    </>
  );

  // Las cinco tarjetas del formulario. En el celular y la tablet van una debajo de
  // la otra, en este orden; desde `lg` (ADR-0033, 2026-12-08, maqueta
  // `compu-tarjetas/editar-perfil.html`) se acomodan en dos columnas: «Habilidades»,
  // «Sobre mí» y «Disponible» (8 columnas) y «Ubicación» y «CV» (4). Son las
  // mismas piezas con los mismos manejadores; sólo cambia dónde se ponen.
  const tarjetaUbicacion = (
    <div key="ubicacion" className="perfil-zona-compu tarjeta-compu">
      {/* La foto no se edita acá: se sube tocando el avatar del hero de
          `WorkerGameCard`, arriba en la misma pantalla, junto al nombre.
          Tener además un "Subir foto" en este formulario era el mismo dato
          pedido dos veces en una pantalla que ya se titula "Perfil". */}
      {/* No es un `<label>`: el selector de abajo es un widget compuesto
          (cascada provincia/localidad), no un único control asociable —
          jsx-a11y/label-has-associated-control, TECH_DEBT.md F4. */}
      <FieldHeading titulo>
        Ubicación
      </FieldHeading>
      <p className="mt-0.5 text-caption text-ink-soft">
        Tu zona define qué turnos ves en el Inicio y de cuáles te avisamos.
      </p>
      <div className="mt-2">
        <LocationPicker
          initialCity={city}
          onSelect={(loc: LocationSelection) => {
            setCity(loc.city);
            setLatitude(loc.latitude);
            setLongitude(loc.longitude);
          }}
        />
      </div>
      {city && (
        <p className="mt-2 text-sm font-medium text-ink-soft">
          Tu zona: <span className="text-primary-text">{city}</span>
        </p>
      )}
    </div>
  );

  const bloqueAnios = (
    <div key="anios" className="flex flex-col gap-1.5 lg:mt-auto lg:border-t lg:border-line lg:pt-[18px]">
      <FieldHeading>
        Años de experiencia
      </FieldHeading>
      <TextField
        ariaLabel="Años de experiencia"
        type="number"
        inputMode="numeric"
        min={LIMITES.aniosExperienciaMin}
        max={LIMITES.aniosExperienciaMax}
        step={1}
        value={yearsExperience}
        onChange={(v) => setYearsExperience(v.replace(/\D/g, "").replace(/^0+(?=\d)/, ""))}
        className="lg:max-w-[260px]"
      />
    </div>
  );

  const bloqueHabilidades = (
    <div key="habilidades" className="lg:mb-[22px]">
      {/* No es un `<label>`: es un grupo de botones toggle, no un único
          control — `role="group"` + `aria-labelledby` es el patrón
          correcto para que un lector de pantalla anuncie el conjunto
          (jsx-a11y/label-has-associated-control, TECH_DEBT.md F4). */}
      <p id="worker-skills-heading" className="tarjeta-compu-titulo block text-sm font-semibold text-ink">
        Habilidades
      </p>
      <div role="group" aria-labelledby="worker-skills-heading" className="mt-2 flex flex-wrap gap-2">
        {WORKER_SKILLS.map((skill) => {
          const active = skills.includes(skill);
          return (
            <button
              type="button"
              key={skill}
              aria-pressed={active}
              onClick={() => toggleSkill(skill)}
              // Un chip suave de 44 px; el elegido va en azul hondo (antes,
              // ámbar): el único ámbar de la pantalla es «Guardar cambios».
              className={`chip-suave chip-filtro${active ? " chip-elegido" : ""}`}
            >
              {SKILL_LABELS[skill]}
            </button>
          );
        })}
      </div>
    </div>
  );

  // En la compu, las habilidades arriba y los años abajo; en el celular, al revés.
  const tarjetaHabilidades = (
    <div key="tarjeta-habilidades" className="tarjeta-compu flex flex-col gap-6 lg:gap-0">
      {compu ? (
        <>
          {bloqueHabilidades}
          {bloqueAnios}
        </>
      ) : (
        <>
          {bloqueAnios}
          {bloqueHabilidades}
        </>
      )}
    </div>
  );

  // Perfil profesional: lo que el comercio ve para decidir a quién contratar. El
  // modelo/API ya soportaba estos campos; antes el form no los dejaba cargar, así
  // que el perfil se veía pobre aunque hubiera datos para mostrar.
  const tarjetaSobreMi = (
    <div key="sobre-mi" className="tarjeta-compu flex flex-col gap-6">
      <div>
        <label htmlFor="worker-bio" className="tarjeta-compu-titulo block text-sm font-semibold text-ink">
          Sobre mí
        </label>
        <p className="mt-0.5 text-caption text-ink-soft">
          Contá tu experiencia en una o dos líneas — es lo primero que lee el comercio.
        </p>
        <textarea
          id="worker-bio"
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          rows={3}
          maxLength={LIMITES.bio}
          placeholder="Ej: Mozo con 5 años en cafeterías de especialidad, experiencia en barra y salón."
          className="campo mt-2 w-full rounded-[var(--radius-input)] bg-surface px-3.5 py-2.5 text-sm text-ink outline-none ring-1 ring-line lg:min-h-[104px]"
        />
      </div>

      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-2 lg:gap-4">
        <TextField
          label="Idiomas"
          value={languagesText}
          onChange={setLanguagesText}
          placeholder="Ej: Español, Inglés"
        />

        <TextField
          label="Certificaciones"
          value={certificationsText}
          onChange={setCertificationsText}
          placeholder="Ej: Manipulación de alimentos, Carnet de manipulador"
        />
      </div>
    </div>
  );

  const tarjetaCv = (
    <div key="cv" className="tarjeta-compu perfil-cv-compu">
      <CvUpload
        value={cv}
        token={token}
        onChange={setCv}
        onOpen={
          profileId && (cv.file || cv.url) && sameCv(cv, savedCv)
            ? () => openCv(profileId, token)
            : undefined
        }
      />
    </div>
  );

  const tarjetaDisponible = (
    <div key="disponible" className="tarjeta-compu tarjeta-compu-toggle flex flex-col">
      <Toggle
        label="Disponible para tomar turnos"
        checked={isAvailable}
        onChange={setIsAvailable}
      />
    </div>
  );

  return (
    <form
      id={FORM_ID}
      onSubmit={handleSubmit}
      className="flex flex-col gap-6 lg:grid lg:grid-cols-12 lg:gap-5"
    >
      {compu ? (
        <>
          <div className="perfil-columna-compu lg:col-span-8">
            {tarjetaHabilidades}
            {tarjetaSobreMi}
            {tarjetaDisponible}
          </div>
          <div className="perfil-columna-compu lg:col-span-4">
            {tarjetaUbicacion}
            {tarjetaCv}
          </div>
        </>
      ) : (
        <>
          {tarjetaUbicacion}
          {tarjetaHabilidades}
          {tarjetaSobreMi}
          {tarjetaCv}
          {tarjetaDisponible}
        </>
      )}

      {alEncabezado ? (
        createPortal(guardar, encabezado)
      ) : (
        <div className="flex flex-col gap-6">{guardar}</div>
      )}
    </form>
  );
}
