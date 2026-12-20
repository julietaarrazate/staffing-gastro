"use client";

/**
 * Onboarding del usuario recién registrado, distinto por rol.
 *
 * Trabajador: tres pasos, zona, oficio y "contanos más" (foto + años de
 * experiencia, los dos opcionales). Antes, al registrarse caía en `/profile`
 * — un formulario largo con foto, bio, años de experiencia, disponibilidad
 * y ubicación, todo junto y sin explicar para qué sirve nada. El feed
 * necesita sólo DÓNDE está (rankea por distancia) y QUÉ sabe hacer (filtra
 * por oficio) para dejar de mostrar turnos irrelevantes — completarlos de
 * entrada sigue siendo lo esperado, pero "Dejar para después" (paso 1,
 * mismo pedido de Julieta que el "Omitir por ahora" del comercio, ver
 * abajo) permite salir sin cargarlos: el feed no se rompe sin ellos
 * (`skills=[]`/sin ubicación ya se tratan como "sin filtro" del lado del
 * backend, no como error), sólo queda sin personalizar hasta que el
 * trabajador complete el perfil. El tercer paso (pedido explícito de
 * Julieta: el onboarding quedaba "muy breve") suma la foto y la
 * experiencia sin bloquear el avance si se saltean — un perfil con menos
 * datos igual entra al feed, sólo que un comercio lo ve con menos
 * contexto al postularse.
 *
 * Comercio: dos pasos, nombre y ubicación (auditoría de producto 2026-08-10,
 * C4). Antes caía directo en `/shifts` sin haber cargado nada — el nombre
 * quedaba vacío (los candidatos veían "Un comercio cerca tuyo" en vez del
 * nombre real) y la ubicación nunca se pedía de entrada, así que cada turno
 * se publicaba como si el comercio recién apareciera. Mismo criterio que el
 * trabajador: el logo es opcional y se puede saltear (alta fricción, no es
 * indispensable para publicar el primer turno). El nombre sí es obligatorio
 * (única exigencia real del backend); la ubicación se puede "Cargar después"
 * desde el paso 2 y completar el perfil solo se guarda con lo que haya.
 *
 * Si eligió un plan en los precios de la landing ("Empezar con Básico",
 * 2026-10-30, `lib/plan-elegido.ts`), termina en "Mi plan"
 * (`/subscription?plan=<code>`) con ese plan resaltado. Si no:
 *
 * Termina en `/shifts` (el panel, con "+ Publicar"/"+ Evento" ya visibles),
 * no en `/shifts/new` directo — probado en vivo por Julieta con una cuenta
 * invitada: el botón "Publicar mi primer turno" empujaba a publicar sin
 * pensar si hacía falta (arriesgando gastar un turno del plan free en una
 * prueba), y "Volver" sólo daba vueltas entre los dos pasos del onboarding
 * sin ninguna salida real hacia la app (docs/STATUS.md 2026-08-11).
 *
 * "Omitir por ahora" en el paso 1 (nombre): mismo pedido de Julieta, un paso
 * más allá — poder saltear el onboarding completo, no sólo la ubicación.
 * Guarda un nombre placeholder ("Mi comercio", editable después desde el
 * perfil) en vez de dejar el perfil sin nombre — evita reintroducir el bug
 * que el `name` obligatorio ya había arreglado (ver párrafo de arriba).
 *
 * Decisión de producto compartida: no se pide foto/logo a propósito en el
 * primer paso obligatorio. Sacarse o subir una foto es la fricción más alta
 * del alta y es donde más gente abandona.
 */

import dynamic from "next/dynamic";
import { Suspense, useEffect, useState } from "react";
import { usePasoUrl } from "@/lib/use-paso-url";
import { PREFIJO_BORRADOR, borrarSesion, guardarSesion, leerSesion } from "@/lib/almacen-sesion";
import { useRouter, useSearchParams } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { GUEST_EMPLOYER_EMAIL, GUEST_WORKER_EMAIL, saveProfilePart } from "@/lib/worker-profile";
import { useAuth } from "@/lib/auth-context";
import { getErrorMessage } from "@/lib/errors";
import { destinoTrasBienvenida } from "@/lib/plan-elegido";
import { loginHref, safeNext } from "@/lib/safe-next";
import {
  SKILL_LABELS,
  WORKER_SKILLS,
  type WorkerSkill,
  type WorkerProfile,
  type CompanyProfile,
} from "@/lib/types";
import LocationPicker, { type LocationSelection } from "@/components/LocationPicker";
import type { MapAddressSelection } from "@/components/map/MapAddressPicker";
import ImageUpload from "@/components/ImageUpload";
import PantallaAcceso from "@/components/acceso/PantallaAcceso";
import { Button, TextField } from "@/components/ui";
import { CheckIcon, MapPinIcon } from "@/components/icons";
import { LIMITES } from "@/lib/limites";
import { tomarAvisoMail } from "@/lib/aviso-mail";
import { medir } from "@/lib/analitica";
import AvisoMail from "@/components/acceso/AvisoMail";

// maplibre pesa ~286 KB comprimidos: se carga recién cuando se muestra el
// mapa, no con la página (medido 2026-10-22, ver historial).
const MapAddressPicker = dynamic(() => import("@/components/map/MapAddressPicker"), {
  ssr: false,
  loading: () => (
    <div className="flex flex-col gap-3">
      <div className="h-12 w-full animate-pulse rounded-[var(--radius-input)] bg-surface" />
      <div className="h-64 w-full animate-pulse rounded-[var(--radius-card)] bg-surface" />
    </div>
  ),
});

export default function BienvenidaPage() {
  // `useSearchParams` pide un `Suspense` para que la página se arme igual.
  return (
    <Suspense>
      <Bienvenida />
    </Suspense>
  );
}

function Bienvenida() {
  const { token, user, loading: authLoading, reconnecting } = useAuth();
  const router = useRouter();
  // `?next=`: a dónde volver al terminar (el turno compartido desde el que
  // se registró). Viene de la dirección: sólo se usa si es una ruta interna.
  // Va por la dirección y no por el almacenamiento: no hay nada que limpiar.
  const next = safeNext(useSearchParams().get("next"));

  useEffect(() => {
    // Con el servidor dormido hay sesión por confirmar: no se manda al ingreso.
    if (authLoading || reconnecting) return;
    if (!token) router.replace(loginHref({ next }));
  }, [authLoading, reconnecting, token, router, next]);

  if (authLoading || !token || !user) return null;
  if (user.role === "employer") return <EmployerOnboarding next={next} />;
  return <WorkerOnboarding next={next} />;
}

/** Envoltorio común de los dos onboardings: el cielo arriba con el «oído», los
 * pasos tachados y la pregunta del paso, y la hoja con el paso (la dirección
 * suave, ADR-0028, 2026-11-21; antes, el cielo con el «oído» sobre el lienzo y
 * la pregunta en brocha adentro de cada paso). */
function Shell({
  pasos,
  titulo,
  bajada,
  children,
}: {
  pasos: { active: number; labels: readonly string[] };
  titulo: string;
  bajada: string;
  children: React.ReactNode;
}) {
  // Tras el alta con email: aviso (una sola vez) del mail de
  // confirmación (U042). No afirma que llegó: el alta no lo sabe.
  const { user } = useAuth();
  const [avisoMail, setAvisoMail] = useState(false);
  useEffect(() => {
    if (tomarAvisoMail()) setAvisoMail(true);
  }, []);
  return (
    <PantallaAcceso
      titulo={titulo}
      bajada={bajada}
      pasos={pasos}
      columnas="4-8"
      aviso={avisoMail && user?.email ? <AvisoMail email={user.email} /> : null}
    >
      {children}
    </PantallaAcceso>
  );
}

/** «Volver», «Dejar para después», «Omitir por ahora»: texto quieto debajo de
 * la acción principal. */
const SALIDA_QUIETA =
  "min-h-[48px] w-full rounded-2xl font-semibold text-ink-soft transition active:scale-[0.98] disabled:opacity-60";

const PASOS_TRABAJADOR = ["zona", "oficio", "detalles"] as const;
const CLAVE_TRABAJADOR = `${PREFIJO_BORRADOR}bienvenida-trabajador`;
const CLAVE_COMERCIO = `${PREFIJO_BORRADOR}bienvenida-comercio`;

/** La pregunta de cada paso (va en el cielo) y su bajada. */
const TEXTOS_TRABAJADOR: Record<(typeof PASOS_TRABAJADOR)[number], [string, string]> = {
  zona: [
    "¿Dónde querés trabajar?",
    "Te mostramos primero los turnos más cerca tuyo. Podés cambiarlo cuando quieras desde tu perfil. Y si un día estás en otro barrio, prendé «Disponible ahora»: ves los turnos de donde estás y los comercios de la zona te ven cerca.",
  ],
  oficio: [
    "¿Qué sabés hacer?",
    "Elegí todo lo que puedas cubrir. Cuantos más elijas, más turnos vas a ver.",
  ],
  detalles: [
    "Contanos más de vos",
    "Opcional, pero un perfil completo consigue turnos más rápido. Lo podés cargar después si preferís arrancar ya.",
  ],
};

interface BorradorTrabajador {
  location: LocationSelection | null;
  skills: WorkerSkill[];
  photoUrl: string | null;
  years: string;
}

interface BorradorComercio {
  name: string;
  logoUrl: string | null;
  address: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
}

/** Lo que cargó esta cuenta antes de recargar (`null` si es de otra o no hay). */
function leerBorradorBienvenida<T>(clave: string, userId: string | undefined): T | null {
  const b = leerSesion<T & { owner?: string | null }>(clave);
  return b && b.owner === (userId ?? null) ? b : null;
}

function WorkerOnboarding({ next }: { next: string | null }) {
  const { token, user } = useAuth();
  const router = useRouter();

  // Lo cargado sobrevive a una recarga (sessionStorage, por cuenta); el paso va
  // en la dirección. Se borra al terminar y al cerrar sesión.
  const [guardado] = useState(() => leerBorradorBienvenida<BorradorTrabajador>(CLAVE_TRABAJADOR, user?.id));
  const [location, setLocation] = useState<LocationSelection | null>(guardado?.location ?? null);
  const [skills, setSkills] = useState<WorkerSkill[]>(guardado?.skills ?? []);
  const [photoUrl, setPhotoUrl] = useState<string | null>(guardado?.photoUrl ?? null);
  // Texto crudo, no número: arrancar en 0 dejaba un "0" pegado en el campo
  // que el teclado numérico de Android no siempre reemplazaba solo al
  // escribir encima (quedaba "05" en vez de "5") — reporte real de Julieta,
  // "sacalo que la gente ponga los años". Vacío de entrada, con "0" sólo
  // como placeholder; se convierte a número recién al mandar el form.
  const [yearsExperienceInput, setYearsExperienceInput] = useState(guardado?.years ?? "");
  const [saving, setSaving] = useState(false);
  const [skippingAll, setSkippingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { paso: step, irA, volverA } = usePasoUrl(PASOS_TRABAJADOR, [
    location !== null,
    skills.length > 0,
  ]);
  useEffect(() => {
    guardarSesion(CLAVE_TRABAJADOR, {
      owner: user?.id ?? null,
      location,
      skills,
      photoUrl,
      years: yearsExperienceInput,
    } satisfies BorradorTrabajador & { owner: string | null });
  }, [user?.id, location, skills, photoUrl, yearsExperienceInput]);

  function toggleSkill(skill: WorkerSkill) {
    setSkills((prev) =>
      prev.includes(skill) ? prev.filter((s) => s !== skill) : [...prev, skill]
    );
  }

  // `withDetails=false` es lo que usa `skipAll()`: guarda un perfil vacío
  // (sin zona, sin oficio) en vez de bloquear la salida del onboarding
  // hasta completar los dos — pedido real de Julieta ("un botón dejar
  // para después por si no quieren llenar en el momento"). No rompe el
  // feed: `skills=[]` y sin ubicación ya se tratan como "sin filtro/sin
  // orden por cercanía" del lado del backend (`get_my_worker_skills`,
  // `shift/api/dependencies.py`), no como error.
  async function save(withDetails: boolean): Promise<boolean> {
    if (!token) return false;
    setError(null);
    // El perfil todavía no existe (el usuario se acaba de registrar), pero si
    // entró dos veces al onboarding puede existir (POST da 409). En ese caso
    // NO se reemplaza el perfil con este payload corto: se guarda sólo lo que
    // el asistente capturó, encima del perfil que ya está (`saveProfilePart`),
    // y «Dejar para después» no escribe nada.
    const payload = {
      photo_url: withDetails ? photoUrl : null,
      city: withDetails ? (location?.city ?? null) : null,
      skills: withDetails ? skills : [],
      years_experience: withDetails ? Number(yearsExperienceInput) || 0 : 0,
      latitude: withDetails ? (location?.latitude ?? null) : null,
      longitude: withDetails ? (location?.longitude ?? null) : null,
      is_available: true,
    };
    try {
      try {
        await api.post<WorkerProfile>("/workers/me/profile", payload, token);
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 409) throw err;
        if (user?.email === GUEST_WORKER_EMAIL) {
          // La cuenta invitada es una sola compartida por rol: cada ingreso con
          // PIN arranca de cero a propósito, así que acá sí se reemplaza el
          // perfil entero (el probador anterior no le deja sus datos al siguiente).
          await api.put<WorkerProfile>("/workers/me/profile", payload, token);
        } else if (withDetails) {
          await saveProfilePart(token, {
            ...(photoUrl ? { photo_url: photoUrl } : {}),
            city: location?.city ?? null,
            latitude: location?.latitude ?? null,
            longitude: location?.longitude ?? null,
            skills,
            // Opcional: vacío no pisa los años que ya tenía el perfil.
            ...(yearsExperienceInput.trim()
              ? { years_experience: Number(yearsExperienceInput) || 0 }
              : {}),
          });
        }
      }
      return true;
    } catch (err) {
      setError(getErrorMessage(err, "No pudimos guardar tus datos. Probá de nuevo."));
      return false;
    }
  }

  async function finish() {
    // `photo_url`/`years_experience` son opcionales — un trabajador que
    // saltea el paso "Contanos más" igual entra al feed, sólo que el
    // comercio lo ve con menos contexto al postularse.
    if (!location || skills.length === 0) return;
    setSaving(true);
    if (await save(true)) {
      medir("perfil_completo", { rol: "worker" });
      borrarSesion(CLAVE_TRABAJADOR);
      router.replace(next ?? "/feed");
    }
    else setSaving(false);
  }

  // Salida completa del onboarding desde el paso 1, sin zona ni oficio
  // todavía (mismo criterio que `skipAll` del comercio, unas líneas más
  // abajo en este archivo): el feed queda sin filtrar/sin ordenar por
  // cercanía hasta que complete el perfil, pero no se lo deja trabado acá.
  async function skipAll() {
    setSkippingAll(true);
    if (await save(false)) {
      borrarSesion(CLAVE_TRABAJADOR);
      router.replace(next ?? "/feed");
    }
    else setSkippingAll(false);
  }

  const stepIndex = step === "zona" ? 0 : step === "oficio" ? 1 : 2;
  const [titulo, bajada] = TEXTOS_TRABAJADOR[step];

  return (
    <Shell pasos={{ active: stepIndex, labels: ["Zona", "Oficio", "Tus datos"] }} titulo={titulo} bajada={bajada}>
      {step === "zona" ? (
        <section className="flex flex-1 flex-col">
          <LocationPicker onSelect={setLocation} />

          {location && (
            // Celeste, no naranja: confirma una ubicación ya verificada, el
            // mismo rol de "confianza" que cumple el celeste en el resto de
            // la app (ADR-0011) — el naranja sigue siendo sólo de acción.
            <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-ink/70">
              <MapPinIcon size={16} className="text-cielo-text" />
              {location.city}
            </p>
          )}

          <div className="mt-auto flex flex-col gap-2 pt-8">
            <Button
              fullWidth
              disabled={!location}
              motivoApagado={!location ? <span data-testid="falta-para-seguir">Elegí tu barrio para seguir.</span> : null}
              onClick={() => irA("oficio")}
            >
              Continuar
            </Button>
            <button type="button" disabled={skippingAll} onClick={skipAll} className={SALIDA_QUIETA}>
              {skippingAll ? "Guardando…" : "Dejar para después"}
            </button>
          </div>
        </section>
      ) : step === "oficio" ? (
        <section className="flex flex-1 flex-col">
          <div className="flex flex-wrap gap-2">
            {WORKER_SKILLS.map((skill) => {
              const active = skills.includes(skill);
              return (
                <button
                  key={skill}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleSkill(skill)}
                  // Un chip suave de 44 px; el elegido va en azul hondo (como
                  // en «Editar perfil»): el único ámbar es «Continuar».
                  className={`chip-suave chip-filtro${active ? " chip-elegido" : ""}`}
                >
                  {active && <CheckIcon size={15} />}
                  {SKILL_LABELS[skill]}
                </button>
              );
            })}
          </div>

          <div className="mt-auto flex flex-col gap-2 pt-8">
            <Button
              fullWidth
              disabled={skills.length === 0}
              motivoApagado={skills.length === 0 ? <span data-testid="falta-para-seguir">Elegí al menos un puesto para seguir.</span> : null}
              onClick={() => irA("detalles")}
            >
              Continuar
            </Button>
            <button type="button" onClick={() => volverA("zona")} className={SALIDA_QUIETA}>
              Volver
            </button>
          </div>
        </section>
      ) : (
        <section className="flex flex-1 flex-col">
          <div className="flex justify-center">
            <ImageUpload
              value={photoUrl}
              onChange={setPhotoUrl}
              fallbackLabel={user?.full_name ?? ""}
            />
          </div>

          <div className="mt-6">
            <TextField
              label="Años de experiencia"
              type="number"
              inputMode="numeric"
              placeholder="0"
              min={LIMITES.aniosExperienciaMin}
              max={LIMITES.aniosExperienciaMax}
              step={1}
              value={yearsExperienceInput}
              onChange={(v) => setYearsExperienceInput(v.replace(/[^0-9]/g, "").slice(0, 2))}
            />
          </div>

          {error && <p className="mt-4 text-sm text-danger-text">{error}</p>}

          <div className="mt-auto flex flex-col gap-2 pt-8">
            <Button fullWidth loading={saving} onClick={finish}>
              Ver turnos cerca mío
            </Button>
            <button type="button" onClick={() => volverA("oficio")} className={SALIDA_QUIETA}>
              Volver
            </button>
          </div>
        </section>
      )}
    </Shell>
  );
}

const PASOS_COMERCIO = ["nombre", "ubicacion"] as const;

const TEXTOS_COMERCIO: Record<(typeof PASOS_COMERCIO)[number], [string, string]> = {
  nombre: ["¿Cómo se llama tu comercio?", "Es lo primero que ven los candidatos cuando les llega tu turno."],
  ubicacion: [
    "¿Dónde está?",
    "Los turnos que publiques van a mostrar esta dirección, y les ordena la cercanía a los trabajadores.",
  ],
};

function EmployerOnboarding({ next }: { next: string | null }) {
  const { token, user } = useAuth();
  const router = useRouter();

  const [guardado] = useState(() => leerBorradorBienvenida<BorradorComercio>(CLAVE_COMERCIO, user?.id));
  const [name, setName] = useState(guardado?.name ?? "");
  const [logoUrl, setLogoUrl] = useState<string | null>(guardado?.logoUrl ?? null);
  const [address, setAddress] = useState(guardado?.address ?? "");
  const [city, setCity] = useState(guardado?.city ?? "");
  const [latitude, setLatitude] = useState<number | null>(guardado?.latitude ?? null);
  const [longitude, setLongitude] = useState<number | null>(guardado?.longitude ?? null);
  const { paso: step, irA, volverA } = usePasoUrl(PASOS_COMERCIO, [name.trim() !== ""]);
  useEffect(() => {
    guardarSesion(CLAVE_COMERCIO, {
      owner: user?.id ?? null,
      name,
      logoUrl,
      address,
      city,
      latitude,
      longitude,
    } satisfies BorradorComercio & { owner: string | null });
  }, [user?.id, name, logoUrl, address, city, latitude, longitude]);
  const [useManualPicker, setUseManualPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [skippingAll, setSkippingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // `latitude`/`longitude` son opcionales en el backend (sólo `name` es
  // obligatorio) — permite terminar sin ubicación en vez de dejar al
  // comercio sin salida del onboarding si no la quiere cargar ahora
  // (Julieta, prueba en vivo: "volver atrás te hace volver a cómo se llama
  // tu comercio, pero no va a la app"). `nameOverride` existe sólo para
  // `skipAll()`: necesita mandar un nombre placeholder sin esperar a que el
  // estado de `name` se actualice. Devuelve `false` si falló, para que cada
  // botón decida cómo reaccionar sin duplicar el guardado.
  async function save(
    withLocation: boolean,
    nameOverride?: string,
    soloSiNoExiste = false
  ): Promise<boolean> {
    const finalName = (nameOverride ?? name).trim();
    if (!token || !finalName) return false;
    setError(null);
    const payload = {
      name: finalName,
      logo_url: logoUrl,
      address: withLocation ? address || null : null,
      city: withLocation ? city || null : null,
      latitude: withLocation ? latitude : null,
      longitude: withLocation ? longitude : null,
    };
    try {
      // El perfil todavía no existe (el usuario se acaba de registrar), pero
      // si entró dos veces al onboarding puede existir (POST da 409). En ese
      // caso NO se lo reemplaza con este payload corto: «Omitir por ahora»
      // (`soloSiNoExiste`) no escribe nada, y lo demás se guarda encima del
      // perfil que ya está (nombre, logo y, si se cargó, la ubicación).
      try {
        await api.post<CompanyProfile>("/companies/me/profile", payload, token);
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 409) throw err;
        if (user?.email === GUEST_EMPLOYER_EMAIL) {
          // Cuenta invitada compartida: cada ingreso con PIN arranca de cero.
          // Rubro, descripción, capacidad y horarios en null explícito: la
          // edición es parcial, y acá sí se quiere vaciarlos.
          await api.put<CompanyProfile>(
            "/companies/me/profile",
            { ...payload, category: null, description: null, capacity: null, opening_hours: null },
            token
          );
        } else if (!soloSiNoExiste) {
          const actual = await api.get<CompanyProfile>("/companies/me/profile", token);
          await api.put<CompanyProfile>(
            "/companies/me/profile",
            {
              name: payload.name,
              logo_url: logoUrl ?? actual.logo_url,
              category: actual.category,
              description: actual.description,
              capacity: actual.capacity,
              opening_hours: actual.opening_hours,
              address: withLocation ? payload.address : actual.address,
              city: withLocation ? payload.city : actual.city,
              latitude: withLocation ? payload.latitude : actual.latitude,
              longitude: withLocation ? payload.longitude : actual.longitude,
            },
            token
          );
        }
      }
      return true;
    } catch (err) {
      setError(getErrorMessage(err, "No pudimos guardar tus datos. Probá de nuevo."));
      return false;
    }
  }

  // Termina el onboarding sin forzar la publicación de un turno — antes
  // mandaba directo a /shifts/new ("Publicar mi primer turno"), empujando a
  // publicar sin pensar si hace falta (y gastar un turno del plan free sólo
  // por curiosidad). El panel (/shifts) ya tiene "+ Publicar"/"+ Evento" bien
  // visibles para cuando el comercio decida que sí lo necesita.
  async function finish() {
    if (latitude === null || longitude === null) return;
    setSaving(true);
    if (await save(true)) {
      medir("perfil_completo", { rol: "employer" });
      borrarSesion(CLAVE_COMERCIO);
      router.replace(destinoTrasBienvenida(next ?? "/shifts", token));
    }
    else setSaving(false);
  }

  async function skipLocation() {
    setSkipping(true);
    if (await save(false)) {
      borrarSesion(CLAVE_COMERCIO);
      router.replace(destinoTrasBienvenida(next ?? "/shifts", token));
    }
    else setSkipping(false);
  }

  // Salida completa del onboarding desde el paso 1, sin cargar nada todavía
  // (Julieta: "tenés que poder omitir el paso del onboarding si querés").
  // Guarda un nombre placeholder editable ("Mi comercio") en vez de dejar el
  // perfil sin nombre — evita reintroducir el bug que el onboarding en sí
  // había arreglado (candidatos viendo "Un comercio cerca tuyo" en vez de un
  // nombre real, ver docstring del archivo).
  async function skipAll() {
    setSkippingAll(true);
    if (await save(false, name.trim() || "Mi comercio", true)) {
      borrarSesion(CLAVE_COMERCIO);
      router.replace(destinoTrasBienvenida(next ?? "/shifts", token));
    }
    else setSkippingAll(false);
  }

  const [titulo, bajada] = TEXTOS_COMERCIO[step];

  return (
    <Shell pasos={{ active: step === "nombre" ? 0 : 1, labels: ["Tu comercio", "Ubicación"] }} titulo={titulo} bajada={bajada}>
      {step === "nombre" ? (
        <section className="flex flex-1 flex-col">
          <div className="flex justify-center">
            <ImageUpload
              value={logoUrl}
              onChange={setLogoUrl}
              fallbackLabel={name || "C"}
              shape="square"
            />
          </div>

          <div className="mt-6">
            <TextField
              label="Nombre del comercio"
              value={name}
              onChange={setName}
              placeholder="Ej: Bar El Patio"
              maxLength={255}
            />
          </div>

          {error && <p className="mt-4 text-sm text-danger-text">{error}</p>}

          <div className="mt-auto flex flex-col gap-2 pt-8">
            <Button
              fullWidth
              disabled={!name.trim()}
              motivoApagado={!name.trim() ? <span data-testid="falta-para-seguir">Escribí el nombre de tu comercio para seguir.</span> : null}
              onClick={() => irA("ubicacion")}
            >
              Continuar
            </Button>
            <button type="button" disabled={skippingAll} onClick={skipAll} className={SALIDA_QUIETA}>
              {skippingAll ? "Guardando…" : "Omitir por ahora"}
            </button>
          </div>
        </section>
      ) : (
        <section className="flex flex-1 flex-col">
          {useManualPicker ? (
            <div className="flex flex-col gap-2">
              <LocationPicker
                initialCity={city}
                onSelect={(loc: LocationSelection) => {
                  setCity(loc.city);
                  setLatitude(loc.latitude);
                  setLongitude(loc.longitude);
                }}
              />
              <button
                type="button"
                onClick={() => setUseManualPicker(false)}
                className="inline-flex min-h-11 w-fit items-center text-sm font-semibold text-primary-text"
              >
                Volver a buscar en el mapa
              </button>
            </div>
          ) : (
            <MapAddressPicker
              initial={{ address, city, latitude: latitude ?? undefined, longitude: longitude ?? undefined }}
              onChange={(loc: MapAddressSelection) => {
                setAddress(loc.address);
                setCity(loc.city);
                setLatitude(loc.latitude);
                setLongitude(loc.longitude);
              }}
              onFallback={() => setUseManualPicker(true)}
            />
          )}

          {city && (
            // Mismo criterio que el paso de zona del trabajador: celeste de
            // confianza, no naranja de acción.
            <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-ink/70">
              <MapPinIcon size={16} className="text-cielo-text" />
              {city}
            </p>
          )}

          {error && <p className="mt-4 text-sm text-danger-text">{error}</p>}

          <div className="mt-auto flex flex-col gap-2 pt-8">
            <Button
              fullWidth
              disabled={latitude === null || longitude === null}
              motivoApagado={latitude === null || longitude === null ? <span data-testid="falta-para-seguir">Elegí la dirección en el mapa para terminar.</span> : null}
              loading={saving}
              onClick={finish}
            >
              Terminar
            </Button>
            <button type="button" disabled={skipping} onClick={skipLocation} className={SALIDA_QUIETA}>
              {skipping ? "Guardando…" : "Cargar la ubicación después"}
            </button>
            <button type="button" onClick={() => volverA("nombre")} className={SALIDA_QUIETA}>
              Volver
            </button>
          </div>
        </section>
      )}
    </Shell>
  );
}
