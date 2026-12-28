"use client";

import dynamic from "next/dynamic";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useRequireAuth } from "@/lib/use-require-auth";
import { useCompanyPlace } from "@/lib/company-place";
import { centroDelMapa, ESPERA_GPS_MS, type Fuente } from "@/lib/map/centro-del-mapa";
import Link from "next/link";
import { SKILL_LABELS, WORKER_SKILLS, WorkerMapResult, WorkerSkill, type Shift } from "@/lib/types";
import { Button, EmptyState, ErrorBanner, Skeleton } from "@/components/ui";
import { MapPinIcon, SearchIcon, UsersIcon } from "@/components/icons";
import PersonaCerca from "@/components/employer/PersonaCerca";
import { enDosGrupos, tituloDeGrupos } from "@/lib/personas-cerca";
import type { InvitacionDelTurno } from "@/lib/invitaciones";
import { familyOf } from "@/lib/panel-comercio";
import { formatShiftStartPhrase } from "@/lib/datetime";
import BottomSheet from "@/components/BottomSheet";

function WorkerRowSkeleton() {
  return (
    <div className="mapa-turno persona-fila flex gap-3 p-3" aria-hidden>
      <Skeleton className="persona-foto shrink-0 rounded-full" />
      <div className="flex-1 space-y-2 pt-1">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-3.5 w-1/3" />
        <Skeleton className="h-5 w-3/4 rounded-full" />
      </div>
    </div>
  );
}

const WorkerSearchMap = dynamic(() => import("@/components/WorkerSearchMap"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 animate-pulse bg-surface" />,
});

function isWorkerSkill(value: string | null): value is WorkerSkill {
  return value !== null && (WORKER_SKILLS as string[]).includes(value);
}

// Tamaño de página de `/matching/search` (el backend devuelve 50 por defecto y
// acepta hasta 100, con `offset`). La API no informa el total: si la página
// vino llena, puede haber más.
const PAGINA = 50;

const FILTERS_KEY = "oido.buscar.filtros";

function readSavedFilters(): { skill?: string; radiusKm?: number } {
  try {
    const raw = window.sessionStorage.getItem(FILTERS_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    const radiusKm = Number(data?.radiusKm);
    return {
      skill: typeof data?.skill === "string" ? data.skill : undefined,
      radiusKm: Number.isFinite(radiusKm) && radiusKm >= 1 && radiusKm <= 100 ? radiusKm : undefined,
    };
  } catch {
    return {};
  }
}

export default function SearchPage() {
  // useSearchParams exige un boundary de Suspense en build estático.
  return (
    <Suspense fallback={null}>
      <SearchGuard />
    </Suspense>
  );
}

// Comercio y admin: son los que el backend deja buscar (`EmployerOrAdminDep`).
// Hasta conocer el rol no se monta nada (así no sale ningún pedido de más).
// La guarda va por fuera: con otro rol la pantalla ni se monta (no pide la
// ubicación del navegador ni busca) mientras redirige a la home de su rol.
function SearchGuard() {
  const { allowed, user } = useRequireAuth({ roles: ["employer", "admin"] });
  if (!allowed) return null;
  if (!user) {
    return (
      <div data-testid="guarda-cargando" aria-busy className="estilo-suave mx-auto max-w-md space-y-3 px-4 pb-8 pt-4 md:max-w-5xl">
        <WorkerRowSkeleton />
        <WorkerRowSkeleton />
        <WorkerRowSkeleton />
      </div>
    );
  }
  return <SearchPageContent />;
}

function SearchPageContent() {
  const { user, token } = useRequireAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  // Desde dónde se busca y dónde abre el mapa: el criterio único de las
  // pantallas con mapa (`centroDelMapa`, `lib/map/centro-del-mapa.ts`).
  // Comercio: su local (U073) → donde está ahora, con permiso, y la pantalla
  // lo dice con todas las letras (Julieta, 2026-12-20: antes se veía Retiro, ni
  // ella ni el local) → CABA de lejos, sin punto, sin buscar y con «Completar
  // ubicación del local». Admin: donde está → CABA de lejos, sin punto, buscando
  // en la ciudad (antes, el Obelisco con el punto azul como si estuviera ahí).
  const isEmployer = user?.role === "employer";
  const {
    place: companyPlace,
    loaded: placeLoaded,
    error: placeError,
    sinPerfil: comercioSinPerfil,
    retry: retryPlace,
  } = useCompanyPlace(isEmployer ? token : null);
  // Lo que respondió el navegador: `undefined` mientras no se sabe, `null` si no hay.
  const [gps, setGps] = useState<Fuente>(undefined);
  const localLat = companyPlace?.latitude ?? null;
  const localLng = companyPlace?.longitude ?? null;
  const vista = useMemo(() => {
    const local: Fuente = !placeLoaded ? undefined : localLat != null && localLng != null ? [localLat, localLng] : null;
    return centroDelMapa(isEmployer ? "employer" : "admin", { local, ubicacion: gps });
  }, [isEmployer, placeLoaded, localLat, localLng, gps]);
  const origin: "esperando" | "local" | "sin-perfil" | "sin-local" | "error" | "cerca" | "aqui" | "amplia" = !user
    ? "esperando"
    : isEmployer && placeLoaded && comercioSinPerfil
      ? // Todavía no creó el perfil de su local: buscar personas lo pide
        // (auditoría antes de la beta, W1). No es un error que se arregle
        // reintentando: se dice y se lleva a crearlo.
        "sin-perfil"
      : isEmployer && placeLoaded && placeError
      ? "error"
      : vista.estado === "esperando"
        ? "esperando"
        : vista.desde === "local"
          ? "local"
          : vista.desde === "ubicacion"
            ? isEmployer
              ? "aqui"
              : "cerca"
            : isEmployer
              ? "sin-local"
              : "amplia";
  const comercioSinLocal = isEmployer && placeLoaded && !placeError && !companyPlace;
  // Buscar personas pide el mail confirmado (auditoría antes de la beta, W1).
  // El servidor contestaría 403 y se abriría el cartel de «Confirmá tu email»
  // apenas se entra: mejor no pedir y decirlo acá. La banda de arriba ya trae
  // «Reenviar mail».
  const sinConfirmar = isEmployer && !!user?.email_confirmation_required;
  // Quien no es comercio (el admin) y el comercio sin local le piden la ubicación al navegador.
  const pideUbicacion = !!user && (!isEmployer || comercioSinLocal);
  const center = vista.centro;
  // Precargable por URL (?skill=mozo): el asistente de IA (buscar_candidatos)
  // te trae directo con el filtro ya puesto.
  const [skill, setSkill] = useState<WorkerSkill | "">(() => {
    const fromUrl = searchParams.get("skill");
    return isWorkerSkill(fromUrl) ? fromUrl : "";
  });
  const [radiusKm, setRadiusKm] = useState(15);
  const [filtersRestored, setFiltersRestored] = useState(false);
  // «Invitar a mi turno» (ADR-0046): con `?turno=` cada persona trae
  // «Invitar» para ese turno; el comercio elige a mano a quién.
  const turnoId = isEmployer ? searchParams.get("turno") : null;
  const [turnoInvitar, setTurnoInvitar] = useState<Shift | null>(null);
  const [invitadas, setInvitadas] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!turnoId || !token) return;
    let cancelado = false;
    Promise.all([
      api.get<Shift>(`/shifts/${turnoId}`, token),
      api.get<InvitacionDelTurno[]>(`/shifts/${turnoId}/invitations`, token),
    ])
      .then(([turno, invitaciones]) => {
        if (cancelado) return;
        setTurnoInvitar(turno);
        setInvitadas(new Set(invitaciones.map((i) => i.worker_profile_id)));
      })
      .catch(() => {
        // Sin el turno, Buscar sigue como siempre (sin «Invitar»).
      });
    return () => {
      cancelado = true;
    };
  }, [turnoId, token]);
  const invitando = turnoInvitar && familyOf(turnoInvitar.status) === "buscando" ? turnoInvitar : null;
  useEffect(() => {
    if (!filtersRestored) return;
    try {
      window.sessionStorage.setItem(FILTERS_KEY, JSON.stringify({ skill, radiusKm }));
    } catch {
      // Sin almacenamiento: los filtros simplemente no se recuerdan.
    }
  }, [skill, radiusKm, filtersRestored]);

  // Los filtros sobreviven a entrar a un perfil y volver: viven en
  // sessionStorage (la URL ?skill= del asistente manda si viene).
  useEffect(() => {
    // Después de montar (no en el estado inicial) para no desfasar la
    // hidratación. Con ?skill= en la URL, el rol de la URL manda.
    const saved = readSavedFilters();
    if (saved.radiusKm) setRadiusKm(saved.radiusKm);
    if (!isWorkerSkill(searchParams.get("skill")) && isWorkerSkill(saved.skill ?? null)) {
      setSkill(saved.skill as WorkerSkill);
    }
    setFiltersRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [workers, setWorkers] = useState<WorkerMapResult[]>([]);
  // La última página vino llena: puede haber más personas que las que se ven.
  const [hayMas, setHayMas] = useState(false);
  const [cargandoMas, setCargandoMas] = useState(false);
  // Filas pedidas a la API hasta ahora (no el largo de la lista, que está
  // deduplicada): es el `offset` de la página siguiente.
  const pedidas = useRef(0);
  const [error, setError] = useState<string | null>(null);
  // Arranca en `true`: la búsqueda inicial se dispara en un efecto apenas hay
  // token/ubicación, así el sheet nunca llega a mostrar "0 trabajadores" antes
  // de que la primera búsqueda resuelva.
  const [loading, setLoading] = useState(true);
  // D4 (auditoría de producto/UI 2026-08-09): al montar se busca con
  // un centro y otra vez con otro (por ejemplo, si cambia la referencia) —
  // sin esto, si la respuesta del primero llega DESPUÉS que la del segundo
  // (variación de latencia normal), pisaba los resultados correctos.
  // Contador de secuencia: sólo la búsqueda más reciente puede escribir
  // estado; una respuesta vieja que llega tarde se descarta en silencio.
  const searchSeq = useRef(0);

  useEffect(() => {
    // El admin mide desde donde está; el comercio, desde su local, y sólo sin
    // local le pide la ubicación al navegador.
    if (!token || !pideUbicacion) return;
    if (!navigator.geolocation) {
      setGps(null);
      return;
    }
    // Si el navegador no contesta a tiempo se sigue sin ubicación; si contesta
    // después, igual manda.
    const espera = setTimeout(() => setGps((g) => (g === undefined ? null : g)), ESPERA_GPS_MS);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(espera);
        setGps([pos.coords.latitude, pos.coords.longitude]);
      },
      () => {
        clearTimeout(espera);
        setGps((g) => (g === undefined ? null : g));
      }
    );
    return () => clearTimeout(espera);
  }, [pideUbicacion, token]);

  function paramsDeBusqueda(offset: number) {
    const params = new URLSearchParams({
      latitude: String(center[0]),
      longitude: String(center[1]),
      radius_km: String(radiusKm),
      limit: String(PAGINA),
      offset: String(offset),
    });
    if (skill) params.set("skill", skill);
    return params;
  }

  async function verMas() {
    if (!token || cargandoMas) return;
    const seq = searchSeq.current;
    setCargandoMas(true);
    setError(null);
    try {
      const mas = await api.get<WorkerMapResult[]>(
        `/matching/search?${paramsDeBusqueda(pedidas.current).toString()}`,
        token
      );
      if (seq !== searchSeq.current) return;
      pedidas.current += mas.length;
      const vistos = new Set(workers.map((w) => w.profile_id));
      setWorkers([...workers, ...mas.filter((w) => !vistos.has(w.profile_id))]);
      setHayMas(mas.length >= PAGINA);
    } catch (err) {
      if (seq !== searchSeq.current) return;
      setError(getErrorMessage(err, "No se pudo buscar trabajadores"));
    } finally {
      setCargandoMas(false);
    }
  }

  async function search() {
    if (!token || !filtersRestored) return;
    if (sinConfirmar) {
      searchSeq.current++;
      setWorkers([]);
      setHayMas(false);
      setError(null);
      setLoading(false);
      return;
    }
    if (origin === "esperando" || origin === "sin-perfil" || origin === "sin-local" || origin === "error") {
      if (origin !== "esperando") {
        setWorkers([]);
        setHayMas(false);
        setLoading(false);
      }
      return;
    }
    const seq = ++searchSeq.current;
    setLoading(true);
    setError(null);
    try {
      const results = await api.get<WorkerMapResult[]>(
        `/matching/search?${paramsDeBusqueda(0).toString()}`,
        token
      );
      if (seq !== searchSeq.current) return;
      pedidas.current = results.length;
      setWorkers(results);
      setHayMas(results.length >= PAGINA);
    } catch (err) {
      if (seq !== searchSeq.current) return;
      // Sin resultados de los filtros nuevos no queda la lista de los viejos
      // (ni «Ver más» pidiendo con los filtros nuevos a partir de ella).
      pedidas.current = 0;
      setWorkers([]);
      setHayMas(false);
      setError(getErrorMessage(err, "No se pudo buscar trabajadores"));
    } finally {
      if (seq === searchSeq.current) setLoading(false);
    }
  }

  useEffect(() => {
    search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, center, origin, filtersRestored, sinConfirmar]);

  // Los filtros, de vidrio sobre el cielo del mapa (celular) y sobre el panel
  // (compu). Misma función y mismos nombres accesibles que antes.
  // La hoja, arrastrada al máximo, no tapa el cielo: se mide hasta dónde llega
  // lo de arriba (título, desde dónde se mide, filtros y avisos) y se le pasa
  // a `BottomSheet` como `--hoja-tope`. En la compu el cielo no se ve (alto 0)
  // y no hay tope.
  const mapaRef = useRef<HTMLDivElement>(null);
  const cieloRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const mapa = mapaRef.current;
    const cielo = cieloRef.current;
    if (!mapa || !cielo) return;
    const medir = () => {
      const ultimo = cielo.lastElementChild as HTMLElement | null;
      if (cielo.offsetHeight === 0 || !ultimo) {
        mapa.style.removeProperty("--hoja-tope");
        return;
      }
      // El último renglón con contenido (el de avisos puede estar vacío).
      let fin = cielo.firstElementChild as HTMLElement;
      for (const hijo of Array.from(cielo.children) as HTMLElement[]) {
        if (hijo.offsetHeight > 0) fin = hijo;
      }
      const tope = fin.getBoundingClientRect().bottom - mapa.getBoundingClientRect().top + 12;
      mapa.style.setProperty("--hoja-tope", `${Math.max(0, Math.round(tope))}px`);
    };
    medir();
    const observer = new ResizeObserver(medir);
    observer.observe(cielo);
    observer.observe(mapa);
    return () => observer.disconnect();
  }, []);

  const filterControls = (
    <div className="buscar-filtros flex items-center gap-2">
      <select
        value={skill}
        onChange={(e) => setSkill(e.target.value as WorkerSkill | "")}
        aria-label="Rubro"
        // `min-w-0`: sin esto el select no se achica y a 320 px la lupa quedaba
        // fuera de la pantalla (revisión del 2026-11-19).
        className="campo-vidrio h-11 min-w-0 flex-1 px-3 text-sm font-semibold text-ink"
      >
        <option value="">Todos los roles</option>
        {WORKER_SKILLS.map((s) => (
          <option key={s} value={s}>
            {SKILL_LABELS[s]}
          </option>
        ))}
      </select>
      <input
        type="number"
        min={1}
        max={100}
        value={radiusKm}
        onChange={(e) => setRadiusKm(Number(e.target.value))}
        title="Radio en km"
        aria-label="Radio en kilómetros"
        className="campo-vidrio h-11 w-14 px-1 text-center text-sm font-semibold text-ink"
      />
      <span className="-ml-1 text-sm font-semibold" aria-hidden>
        km
      </span>
      <button
        onClick={search}
        disabled={loading}
        aria-label="Buscar"
        className="boton-vidrio h-11 w-11 shrink-0 transition active:scale-95 disabled:opacity-60"
      >
        <SearchIcon size={18} className={loading ? "animate-pulse" : ""} />
      </button>
    </div>
  );

  const sinLocal = origin === "sin-local";
  const sinPerfil = origin === "sin-perfil";
  const placeFailed = origin === "error";
  // Dos grupos (ADR-0059): de quien está «Disponible ahora» se sabe dónde
  // está; el resto eligió una zona al registrarse.
  const grupos = enDosGrupos(workers);
  // El título de la pantalla: cuántas personas hay de cada grupo. Ya no dice
  // «N personas cerca»: de la gente de la zona no se sabe si está cerca. Sin
  // nadie, y en la vista amplia (toda la ciudad, sin punto desde donde medir),
  // el total de siempre.
  const cerca = origin === "cerca" || origin === "aqui" ? "cerca tuyo" : origin === "amplia" ? "en Buenos Aires" : "cerca de tu local";
  const titulo = placeFailed
    ? "No pudimos ubicar tu local"
    : sinConfirmar
    ? "Confirmá tu email para buscar"
    : sinPerfil
    ? "Falta el perfil de tu local"
    : sinLocal
    ? "Falta la ubicación de tu local"
    : loading
    ? "Buscando..."
    : workers.length === 0 || origin === "amplia"
    ? `${workers.length}${hayMas ? " o más" : ""} ${workers.length === 1 && !hayMas ? "persona" : "personas"} ${cerca}`
    : tituloDeGrupos(grupos, hayMas);

  // Desde dónde se mide, dicho en pantalla (el comercio no debería adivinarlo).
  const originNote =
    origin === "local" && companyPlace ? (
      <p data-testid="search-origin" className="buscar-origen flex items-center gap-1.5 text-xs font-semibold lg:text-body lg:font-medium">
        <MapPinIcon size={13} className="shrink-0" />
        <span className="min-w-0 truncate">
          Desde tu local · <span className="lg:font-semibold lg:text-ink">{companyPlace.label}</span>
        </span>
      </p>
    ) : origin === "aqui" ? (
      <p data-testid="search-origin" className="buscar-origen pointer-events-auto text-xs font-semibold lg:text-body lg:font-medium">
        <span className="inline-flex items-center gap-1.5">
          <MapPinIcon size={13} className="shrink-0" />
          Desde donde estás ahora
        </span>
        {" · "}
        <Link href="/profile/edit" className="underline">
          Cargá la dirección del local para buscar desde ahí
        </Link>
      </p>
    ) : origin === "amplia" ? (
      <p data-testid="search-origin" className="buscar-origen flex items-center gap-1.5 text-xs font-semibold lg:text-body lg:font-medium">
        <MapPinIcon size={13} className="shrink-0" />
        No pudimos ubicarte: se busca en toda la ciudad
      </p>
    ) : sinPerfil && !sinConfirmar ? (
      // Como el de «sin local», acá abajo: en mobile la hoja arranca replegada.
      <Link href="/profile/edit" className="pointer-events-auto inline-flex min-h-[44px] items-center text-sm font-semibold underline">
        Crear el perfil del local
      </Link>
    ) : sinLocal ? (
      // En mobile la hoja arranca replegada y el botón del estado vacío queda
      // abajo. El cielo no recibe toques (el mapa se mueve por debajo): este
      // enlace los vuelve a pedir, si no el toque cae en el mapa.
      <Link href="/profile/edit" className="pointer-events-auto inline-flex min-h-[44px] items-center text-sm font-semibold underline">
        Completar ubicación del local
      </Link>
    ) : null;

  // Falló el pedido del local: no es «sin local». Se dice y se puede reintentar.
  const placeBanner = placeFailed ? (
    <div className="mt-2">
      <ErrorBanner message="No pudimos cargar la ubicación de tu local." onRetry={retryPlace} />
    </div>
  ) : null;

  // Sin mail confirmado o sin perfil del local no hay lista que asomar: la hoja
  // trae un aviso con algo que hacer, y arranca desplegada para que se lea.
  const hojaConAviso = !placeFailed && (sinConfirmar || sinPerfil);

  const workerList = (
    <>
      {placeFailed ? null : sinConfirmar ? (
        <div className="buscar-vacio buscar-aviso" data-testid="buscar-sin-confirmar">
          <EmptyState
            icon={<UsersIcon size={28} />}
            title="Confirmá tu email para buscar personas"
            queHacer="Te mandamos un mail con el enlace. Si no lo encontrás, pedilo de nuevo con «Reenviar mail», acá arriba."
          />
        </div>
      ) : sinPerfil ? (
        <div className="buscar-vacio buscar-aviso" data-testid="buscar-sin-perfil">
          <EmptyState
            icon={<UsersIcon size={28} />}
            title="Primero creá el perfil de tu local"
            subtitle="Para buscar personas necesitamos saber quién busca y dónde queda tu local. Es un minuto."
            primaryAction={{ label: "Crear el perfil", onClick: () => router.push("/profile/edit") }}
          />
        </div>
      ) : sinLocal ? (
        <div className="buscar-vacio">
          <EmptyState
            icon={<MapPinIcon size={28} />}
            title="Tu local no tiene ubicación"
            subtitle="Para buscar gente cerca necesitamos saber dónde queda. Completá la dirección de tu local y medimos desde ahí."
            primaryAction={{ label: "Completar ubicación", onClick: () => router.push("/profile/edit") }}
          />
        </div>
      ) : !loading && workers.length === 0 ? (
        <EmptyState
          icon={<UsersIcon size={28} />}
          title="Nadie por acá todavía"
          queHacer="Ampliá el radio de búsqueda o probá otro rubro para encontrar candidatos cerca."
        />
      ) : (
        // Cada persona en una fila suave, como los turnos de `/map`: foto
        // redonda, nombre, nota y distancia, «Disponible ahora» en verde y los
        // rubros como chips. Toda la fila lleva a su ficha.
        <div className="grid gap-3 py-1 sm:grid-cols-2 md:grid-cols-1">
          {invitando && (
            <p data-testid="buscar-invitando" className="px-1 text-sm font-semibold text-ink sm:col-span-2 md:col-span-1">
              Invitando para {SKILL_LABELS[invitando.position]}, {formatShiftStartPhrase(invitando.start_at)}. Tocá «Invitar» en
              quien te interese: le avisamos y, si dice que va, queda confirmado.
            </p>
          )}
          {loading ? (
            <>
              <WorkerRowSkeleton />
              <WorkerRowSkeleton />
              <WorkerRowSkeleton />
            </>
          ) : (
            // Primero quien está disponible ahora, con su distancia; después la
            // gente de la zona, con la zona que eligió (ADR-0059). Cada grupo
            // dice qué es: el comercio no tiene por qué adivinarlo.
            (
              [
                {
                  clave: "ahora",
                  nombre: "Disponibles ahora",
                  que: "Avisaron que pueden trabajar ya. La distancia es desde donde están en este momento.",
                  personas: grupos.ahora,
                },
                {
                  clave: "zona",
                  nombre: "De la zona",
                  que: "Eligieron esta zona al registrarse. No sabemos dónde están ahora.",
                  personas: grupos.zona,
                },
              ] as const
            )
              .filter((grupo) => grupo.personas.length > 0)
              .map((grupo, i) => (
                <section
                  key={grupo.clave}
                  data-testid={`buscar-grupo-${grupo.clave}`}
                  aria-labelledby={`buscar-grupo-${grupo.clave}-titulo`}
                  className="contents"
                >
                  <div className={`px-1 sm:col-span-2 md:col-span-1 ${i > 0 ? "pt-3" : ""}`}>
                    <h2 id={`buscar-grupo-${grupo.clave}-titulo`} className="titulo-seccion flex items-baseline gap-2">
                      {grupo.nombre}
                      <span className="text-sm font-semibold text-ink-soft" aria-hidden>
                        {grupo.personas.length}
                      </span>
                    </h2>
                    <p className="mt-0.5 text-xs text-ink-soft">{grupo.que}</p>
                  </div>
                  {grupo.personas.map((worker) => (
                    <PersonaCerca
                      key={worker.profile_id}
                      // En la vista amplia la API mide desde el centro de la ciudad:
                      // esa distancia no es «de vos» y no se muestra.
                      worker={origin === "amplia" ? { ...worker, distance_km: null } : worker}
                      invitar={
                        invitando && token
                          ? {
                              shiftId: invitando.id,
                              token,
                              invitada: invitadas.has(worker.profile_id),
                              onInvitada: (id) => setInvitadas((prev) => new Set(prev).add(id)),
                            }
                          : undefined
                      }
                    />
                  ))}
                </section>
              ))
          )}
          {!loading && hayMas && (
            <Button variant="surface" fullWidth loading={cargandoMas} disabled={cargandoMas} onClick={verMas} className="sm:col-span-2 md:col-span-1">
              Ver más personas
            </Button>
          )}
        </div>
      )}
    </>
  );

  const avisoError = error && (
    <div className="mt-2">
      <ErrorBanner message={error} onRetry={search} />
    </div>
  );

  return (
    // ADR-0033 (2026-12-08, maqueta `compu-tarjetas/buscar-comercio.html`): desde
    // `lg` es el lienzo con el encabezado arriba y dos tarjetas (4 + 8 columnas)
    // que llenan el alto: a la izquierda los filtros con la lista, a la derecha
    // el mapa. Celular y tablet, como siempre.
    <div className="estilo-suave mapa-pantalla bajo-barra-hoja buscar-compu lienzo-compu flex h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] overflow-hidden md:h-[calc(100dvh-var(--chrome-top))] lg:grid lg:grid-cols-12 lg:grid-rows-[auto_minmax(0,1fr)]">
      {/* Panel lateral (desktop, md+): el título, los filtros y la MISMA lista
          que en mobile vive en la hoja (mismo patrón que `/map`). En mobile no
          se renderiza (hidden). */}
      <aside className="mapa-panel hidden w-full max-w-[380px] shrink-0 flex-col overflow-hidden bg-card md:flex lg:contents">
        {/* Arriba, el cielo con el título y desde dónde se mide (ADR-0032,
            2026-11-30: el mapa va hasta el borde sin el cielo encima); los
            filtros, en un renglón, en la hoja que sube. */}
        <div className="app-cielo cielo-limpio cielo-compu cielo-compu-solo shrink-0 px-6 pb-9 pt-5 lg:col-span-12 lg:mb-5!">
          <h1 className="titulo-pantalla encabezado-compu-titulo break-words">{titulo}</h1>
          {originNote && <div className="mt-1.5">{originNote}</div>}
        </div>
        <div className="buscar-tarjeta-compu tarjeta-compu md:contents lg:col-span-4 lg:flex lg:min-h-0 lg:flex-col lg:overflow-hidden">
          <div className="relative -mt-5 shrink-0 rounded-t-[24px] bg-card px-5 pb-3 pt-4 lg:mt-0 lg:rounded-none lg:bg-transparent lg:p-0 lg:pb-4">
            {filterControls}
            {placeBanner}
            {avisoError}
          </div>
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-1 lg:min-h-0 lg:px-0 lg:pb-0">{workerList}</div>
        </div>
      </aside>

      {/* Mapa + overlays mobile */}
      <div ref={mapaRef} className="buscar-mapa tarjeta-compu tarjeta-compu-mapa relative h-full flex-1 overflow-hidden lg:col-span-8 lg:h-auto lg:min-h-0">
        <WorkerSearchMap vista={vista} workers={workers} className="absolute inset-0 h-full w-full" />

        {/* El mapa es el cielo (ADR-0028, como `/map`): arriba se funde con el
            cielo de la app (lo hace el CSS sobre el lienzo) y encima van el
            título, desde dónde se mide y los filtros de vidrio. Sólo mobile: en
            la compu van en el panel. El cielo no recibe toques (el mapa se
            mueve también por debajo del título); los filtros sí. */}
        <div ref={cieloRef} className="mapa-cielo buscar-cielo pointer-events-none absolute inset-x-0 top-0 z-10 px-4 pb-8 pt-5 md:hidden">
          <h1 className="titulo-pantalla break-words px-1">{titulo}</h1>
          {originNote && <div className="mt-1.5 px-1">{originNote}</div>}
          <div className="pointer-events-auto mt-3">{filterControls}</div>
          <div className="pointer-events-auto">
            {placeBanner}
            {avisoError}
          </div>
        </div>

        {/* La hoja: sólo mobile — en desktop la lista vive en el panel. */}
        <div className="md:hidden">
          <BottomSheet key={hojaConAviso ? "aviso" : "lista"} abierta={hojaConAviso}>
            {workerList}
          </BottomSheet>
        </div>
      </div>
    </div>
  );
}
