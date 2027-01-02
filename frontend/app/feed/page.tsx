"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { enviarPostulacion, appliedShiftIds, falloDePostulacion } from "@/lib/applications";
import { claveDeLugar, clavesTomadas, sinElGrupo, unoPorLugar } from "@/lib/lugares-iguales";
import { useRequireAuth } from "@/lib/use-require-auth";
import { TarjetaInvitacion, useMisInvitaciones } from "@/components/worker/Invitaciones";
import { useTapGuard } from "@/lib/use-tap-guard";
import { useIdempotencyKeys } from "@/lib/idempotency";
import { usePushPrompt } from "@/lib/push-prompt-context";
import { leerCapacidad } from "@/lib/capacidades";
import { getCurrentPushSubscription, subscribeToPush } from "@/lib/push";
import { useAuth } from "@/lib/auth-context";
import { Shift, ShiftApplication, WorkerProfile } from "@/lib/types";
import { getCached, setCached } from "@/lib/screen-cache";
import { saveProfilePart } from "@/lib/worker-profile";
import { esPerfilInexistente } from "@/lib/perfil-faltante";
import { bienvenidaHref } from "@/lib/safe-next";
import PerfilFaltanteCard from "@/components/PerfilFaltanteCard";
import { argentinaDateOf, formatShiftDayLong, isTodayInArgentina } from "@/lib/datetime";
import { decidirInicio, esDeHoy, relojNecesario, tituloDeLosDemas } from "@/lib/inicio-estado";
import { useAhora } from "@/lib/use-ahora";
import { useLiveRefresh } from "@/lib/live-refresh";
import {
  distanceOf,
  getStoredLocation,
  NEARBY_RADIUS_KM,
  nearbyOnly,
  originFor,
  sortByDistance,
  type CurrentLocation,
} from "@/lib/current-location";
import LocationBar from "@/components/worker/LocationBar";
import { useAvailableNow } from "@/lib/use-available-now";
import Link from "next/link";
import { CardSkeletons, EmptyState, ErrorState, Skeleton, useToast } from "@/components/ui";
import CieloInicio from "@/components/worker/CieloInicio";
import { avisoPostulacion, useConfirmarPuedoIr } from "@/components/worker/ConfirmarPuedoIr";
import OpportunityCard from "@/components/worker/OpportunityCard";
import FeedHero from "@/components/worker/FeedHero";
import UrgentesRow from "@/components/worker/UrgentesRow";
import { TarjetaProximo } from "@/components/worker/CieloInicio";
import { useEsCompu } from "@/lib/use-es-compu";
import NearbyRow from "@/components/worker/NearbyRow";
import DiscoverDeck from "@/components/worker/DiscoverDeck";
import dynamic from "next/dynamic";
import type { TourStep } from "@/components/GuidedTour";
import { useTourPendiente } from "@/lib/use-tour-pendiente";
import { fechaReal } from "@/lib/fecha-real";
import { ChevronRightIcon, CloseIcon, SparklesIcon } from "@/components/icons";
import { EmptyFeedIllustration } from "@/components/illustrations";

// Recorrido de una sola vez: se baja sólo si hay algo que mostrar.
const GuidedTour = dynamic(() => import("@/components/GuidedTour"), { ssr: false });

/** Pedido de Julieta: el onboarding del trabajador (zona + oficio) quedaba
 * corto — al aterrizar en el feed no había nada que explicara cómo se usa.
 * Mini-tour de una sola vez (ver `GuidedTour`), apuntando a lo mínimo para
 * entender la pantalla: los turnos, el filtro de urgentes y dónde encontrar
 * después las postulaciones. */
const WORKER_FEED_TOUR: TourStep[] = [
  {
    target: '[data-tour="feed-deck"]',
    title: "Así se ven los turnos",
    body: "Tocá un turno para ver el detalle y postularte, o usá Descubrir rápido para recorrerlos de a uno. Van apareciendo en tiempo real.",
  },
  {
    target: '[data-tour="nav-buscar"]',
    title: "Los urgentes se cubren rápido",
    body: "En Buscar ves todo el mercado y podés quedarte sólo con los urgentes u ordenar por lo que pagan.",
  },
  {
    target: '[data-tour="nav-my-shifts"]',
    title: "Acá seguís tus postulaciones",
    body: 'Cuando te postulás o te asignan un turno, lo vas a encontrar en «Turnos».',
  },
];

/** Lo que se conserva del feed entre visitas a la pestaña (ver screen-cache). */
interface CachedFeed {
  shifts: Shift[];
  profile: WorkerProfile | null;
  /** Mis postulaciones (para el turno de hoy del título). Ausente en un caché viejo. */
  applications?: ShiftApplication[];
}
const FEED_CACHE_KEY = "worker-feed";
/** Marca interna: el perfil se pidió y el servidor dijo 404 (no existe). */
const SIN_PERFIL = Symbol("sin-perfil");

/** Búsqueda armada por el asistente de IA del trabajador (`/assistant`,
 * `lib/use-worker-ai-assistant.ts`: "búscame un turno en Palermo a menos de
 * 2 km para hoy tanto para mozo barista y cajero") y pasada acá por query
 * params — la zona ya viene resuelta a lat/lng (el hook la busca en
 * `lib/locations.ts`), así que este componente sólo filtra/ordena, no
 * geocodifica nada. */
interface AssistantSearch {
  positions: string[];
  origin: [number, number];
  zoneName: string;
  radiusKm: number | null;
  todayOnly: boolean;
}

/** Día puntual que pidió la búsqueda del asistente («estoy libre el sábado»),
 * como `YYYY-MM-DD`. Va aparte de `AssistantSearch` porque puede venir solo,
 * sin puesto ni zona: en ese caso el feed es el de siempre (lo cercano a la
 * zona del perfil) y este filtro se aplica en el cliente sobre lo cargado. */
function useAssistantDate(): string | null {
  const searchParams = useSearchParams();
  return fechaReal(searchParams.get("date"));
}

function useAssistantSearch(): AssistantSearch | null {
  const searchParams = useSearchParams();
  return useMemo(() => {
    const positions = searchParams.getAll("positions");
    const lat = searchParams.get("zoneLat");
    const lng = searchParams.get("zoneLng");
    const zoneName = searchParams.get("zoneName");
    if (positions.length === 0 || !lat || !lng || !zoneName) return null;
    const radiusKmRaw = searchParams.get("radiusKm");
    return {
      positions,
      origin: [Number(lat), Number(lng)],
      zoneName,
      radiusKm: radiusKmRaw ? Number(radiusKmRaw) : null,
      todayOnly: searchParams.get("today") === "1",
    };
  }, [searchParams]);
}

/** El Inicio pide el feed a secas: el servidor ya lo acota a lo que queda
 * cerca de la zona del perfil. Una búsqueda del asistente pide todo el
 * mercado (`scope=all`) medido desde el centro de la zona que la persona
 * escribió, para que "turnos en Córdoba" no dependa de dónde está su perfil.
 * Ese punto es un lugar que se pidió por nombre, no la posición del
 * dispositivo: "Estoy acá" no viaja al servidor. */
function feedPathFor(search: AssistantSearch | null): string {
  if (!search) return "/shifts/feed";
  const params = new URLSearchParams();
  params.set("scope", "all");
  params.set("latitude", String(search.origin[0]));
  params.set("longitude", String(search.origin[1]));
  search.positions.forEach((p) => params.append("positions", p));
  return `/shifts/feed?${params.toString()}`;
}

// Una sola composición del feed por pantalla: antes se montaban la de celular
// y la de escritorio a la vez (una oculta con CSS), ~2300 nodos en celular, y
// cada toque re-renderizaba las dos (INP ~460 ms medido 2026-10-22). En el
// servidor y en la hidratación se asume celular; si es escritorio, cambia
// apenas monta.
const DESKTOP_QUERY = "(min-width: 48rem)"; // `md` de Tailwind

function subscribeDesktop(onChange: () => void) {
  const mq = window.matchMedia(DESKTOP_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false,
  );
}

export default function WorkerHomePage() {
  return (
    <Suspense fallback={null}>
      <FeedGuard />
    </Suspense>
  );
}

// Hasta conocer el rol no se monta nada. La guarda de rol va por fuera del panel: con otro rol el panel ni se monta,
// así que no pinta el feed cacheado, no pide nada ni la ubicación del navegador
// mientras la guarda redirige a la home de su rol.
function FeedGuard() {
  const { allowed, user } = useRequireAuth({ roles: ["worker"] });
  const compu = useEsCompu();
  // Con rol equivocado ya conocido, nada (redirige). Mientras el rol no se
  // conoce (el backend dormido puede tardar segundos en `/auth/me`), el mismo
  // esqueleto de siempre, sin pedir datos ni ubicación.
  if (!allowed) return null;
  if (!user && compu) {
    return (
      <div
        data-testid="guarda-cargando"
        aria-busy
        className="estilo-suave pagina-compu pantalla-compu lienzo-compu mx-auto min-h-[calc(100dvh-var(--chrome-top))]"
      >
        <div className="grilla-compu">
          <Skeleton className="col-span-7 h-[256px] w-full rounded-[20px]" />
          <Skeleton className="col-span-5 h-[256px] w-full rounded-[20px]" />
        </div>
      </div>
    );
  }
  if (!user) {
    return (
      <div
        data-testid="guarda-cargando"
        aria-busy
        className="estilo-suave mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col pagina-compu"
      >
        <div className="app-cielo cielo-limpio cielo-franja h-[300px]" />
        <div className="hoja hoja-grilla -mt-7 flex-1 space-y-5 px-4 pb-6 pt-5 md:flex-none md:px-6">
          <Skeleton className="h-[212px] w-full rounded-3xl" />
          <div className="space-y-2.5">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-[72px] w-full rounded-[18px]" />
            ))}
          </div>
        </div>
      </div>
    );
  }
  return <WorkerFeedPanel />;
}

function WorkerFeedPanel() {
  const { token, user } = useRequireAuth();
  const misInvitaciones = useMisInvitaciones(token);
  const router = useRouter();
  const assistantSearch = useAssistantSearch();
  const assistantDate = useAssistantDate();
  const { requestOptIn } = usePushPrompt();
  const { impersonating } = useAuth();
  const toast = useToast();
  // El Inicio vacío promete avisar cuando salga un turno: sólo lo dice si este
  // dispositivo está suscripto de verdad (el permiso del navegador solo no
  // alcanza: se puede haber apagado desde el perfil, o la suscripción pudo
  // fallar). Si se puede activar, lo ofrece ahí mismo: es un toque de la
  // persona, no un pedido al entrar. `null` = aún no se leyó el navegador.
  const [avisos, setAvisos] = useState<"activos" | "por-activar" | "no-se-puede" | null>(null);
  // Sólo la última lectura vale: una vieja que tarde no pisa a la nueva.
  const lecturaAvisos = useRef(0);
  const leerAvisos = useCallback(async () => {
    const esta = ++lecturaAvisos.current;
    let estado: "activos" | "por-activar" | "no-se-puede";
    const capacidad = leerCapacidad("avisos");
    if (capacidad !== "pendiente" && capacidad !== "disponible") {
      estado = "no-se-puede";
    } else {
      let suscripto = false;
      try {
        // Con tope: un navegador que no contesta no deja la pantalla sin decidir.
        suscripto =
          capacidad === "disponible" &&
          !!(await Promise.race([
            getCurrentPushSubscription(),
            new Promise<null>((resolver) => setTimeout(() => resolver(null), 5000)),
          ]));
      } catch {
        // Sin poder leer la suscripción, se ofrece activar: no se promete nada.
      }
      estado = suscripto ? "activos" : "por-activar";
    }
    if (esta === lecturaAvisos.current) setAvisos(estado);
  }, []);
  useEffect(() => {
    void leerAvisos();
    // Si lo activó en otro lado o cambió el permiso en los ajustes y volvió.
    const alVolver = () => {
      if (document.visibilityState === "visible") void leerAvisos();
    };
    // Sin conexión los avisos se leen como «no se puede»: al volver la red se
    // relee, así el vacío no queda diciendo «volvé en un rato».
    const alConectar = () => void leerAvisos();
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("online", alConectar);
    return () => {
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("online", alConectar);
    };
  }, [leerAvisos]);
  const [activandoAvisos, setActivandoAvisos] = useState(false);
  async function activarAvisos() {
    // En «Ver como» el dispositivo es de la admin, no de la persona.
    if (!token || impersonating || activandoAvisos) return;
    setActivandoAvisos(true);
    let ok = false;
    try {
      ok = await subscribeToPush(token);
    } catch {
      ok = false;
    } finally {
      setActivandoAvisos(false);
    }
    if (ok) toast("Listo: te avisamos cuando salga un turno cerca", "success");
    // Con el permiso dado y sin suscripción, falló algo nuestro. Si cerró o
    // rechazó el diálogo del navegador, fue su decisión: no es un error.
    else if (leerCapacidad("avisos") === "disponible")
      toast("No pudimos activar los avisos. Probá de nuevo en un rato.", "error");
    void leerAvisos();
  }
  // Stale-while-revalidate (lib/screen-cache.ts): si el trabajador ya estuvo
  // en el feed en esta sesión, la pantalla pinta al instante lo último que vio
  // y refresca por detrás, en vez de mostrar el esqueleto entero cada vez que
  // vuelve a la pestaña.
  const cached = getCached<CachedFeed>(FEED_CACHE_KEY);
  const [shifts, setShifts] = useState<Shift[]>(cached?.shifts ?? []);
  const [profile, setProfile] = useState<WorkerProfile | null>(cached?.profile ?? null);
  const [available, setAvailable] = useState(cached?.profile?.is_available ?? true);
  const tourPendiente = useTourPendiente("staffya_tour_worker_feed");
  const [loading, setLoading] = useState(cached === undefined);
  // Mis postulaciones, para el turno que la persona ya tiene hoy (el título del
  // cielo). `null` = todavía no se sabe; si el pedido falla se conserva lo
  // anterior, y sin nada previo queda `[]` (el Inicio sigue como sin turno).
  const [applications, setApplications] = useState<ShiftApplication[] | null>(cached?.applications ?? null);
  // Lo último que se supo de las postulaciones, para conservarlo si un
  // refresco falla (sin esto el título pierde el turno de hoy por un error pasajero).
  const applicationsRef = useRef<ShiftApplication[] | null>(applications);
  // El reloj sólo corre si hay un turno aceptado, de los que se trabajan, que
  // está en curso o empieza en las próximas 24 h.
  const ahora = useAhora(!!applications && relojNecesario(applications, new Date()));
  // «Llegó vacío» (el servidor no devolvió ningún turno) no es lo mismo que
  // «los vi todos» (la persona fue pasando/descartando las tarjetas): lo
  // primero no se puede decir como si ya hubiera visto algo. El caché guarda
  // lo que devolvió el servidor, así que vacío ahí también es «llegó vacío».
  const [arrivedEmpty, setArrivedEmpty] = useState(cached !== undefined && cached.shifts.length === 0);
  const [error, setError] = useState<string | null>(null);
  // La cuenta no tiene perfil de trabajador (se cortó la bienvenida): cartel
  // para completarlo en vez de dejar el Inicio como si nada.
  const [sinPerfil, setSinPerfil] = useState(false);
  // Grilla de escritorio (md+, sin swipe): turno con una decisión en vuelo.
  const [decidingId, setDecidingId] = useState<string | null>(null);
  // Turnos a los que se postuló desde la grilla: la tarjeta queda en su lugar,
  // marcada «Postulado», hasta la próxima carga (si desapareciera, las demás
  // correrían bajo el dedo y el segundo toque caería en otra «Postularme»).
  const [appliedInGrid, setAppliedInGrid] = useState<ReadonlySet<string>>(() => new Set());
  // De ésos, a los que la persona se ofreció para ya (lo que confirmó al postular).
  const [ofrecidosEnGrilla, setOfrecidosEnGrilla] = useState<ReadonlySet<string>>(() => new Set());
  const tapGuard = useTapGuard();
  const { confirmar, dialogo } = useConfirmarPuedoIr();
  // "Estoy acá ahora": si el trabajador compartió dónde está, el feed se
  // ordena desde ese punto y no desde la zona fija de su perfil. Dura lo que
  // dura la pestaña y NO pisa el perfil (ver lib/current-location.ts).
  const [here, setHere] = useState<CurrentLocation | null>(null);
  useEffect(() => setHere(getStoredLocation()), []);
  // «Disponible ahora» (ADR-0043): mientras está prendido y vigente, el
  // servidor arma el feed desde la posición que la persona compartió, y acá
  // se mide desde el mismo punto. Se prende y se apaga en el perfil.
  const disponible = useAvailableNow(token);
  // Los chips "Urgentes" y "Mejores pagos" vivían acá y se mudaron a /buscar
  // (2026-09-28, diagnóstico de sobrecarga): arriba del primer turno había
  // tres maneras de filtrar o de decir dónde estás. El Inicio responde una
  // sola pregunta, "¿qué turno tomo?", ordenado por cercanía; filtrar es lo
  // que se hace en Buscar.
  // "Descubrir rápido": el mazo para deslizar a pantalla completa. Mientras está
  // abierto se le pasa una foto fija de los turnos (si cambiara la lista bajo
  // sus pies, SwipeDeck resetearía el mazo en medio de un gesto); lo decidido
  // se saca del home recién al cerrar.
  const [deckShifts, setDeckShifts] = useState<Shift[] | null>(null);
  const decidedInDeck = useRef<Set<string>>(new Set());
  const { keyFor, clear: clearIdempotencyKey } = useIdempotencyKeys();
  // Cuenta los guardados del perfil hechos desde esta pantalla. Una carga que
  // leyó el perfil ANTES de un guardado y termina DESPUÉS (el feed es el
  // pedido más lento) trae una copia vieja: si el contador cambió, `load` la
  // descarta y la pantalla se queda con lo que devolvió el servidor al guardar.
  const profileSaves = useRef(0);
  // Hay un guardado del perfil en vuelo: `load` no aplica su perfil (sería el
  // viejo) para que el interruptor no parpadee de vuelta.
  const savingProfile = useRef(false);
  // Último perfil que devolvió el servidor al guardar desde acá. Sirve cuando
  // se guardó antes de que existiera el caché de pantalla (primera carga): si
  // `load` descarta su copia vieja, esto es lo que se cachea, no `null`.
  const lastSavedProfile = useRef<WorkerProfile | null>(null);

  // Último pedido gana: una carga vieja que termina tarde no pisa a la nueva.
  const latestLoad = useRef(0);
  // Cuenta las postulaciones hechas desde la grilla. Una carga que empezó
  // antes de postularse trae al turno todavía sin postular: no tiene que
  // borrar la marca «Postulado» ni volver a ofrecerlo.
  const gridApplies = useRef(0);
  // Turnos descartados con «pass» en esta pantalla: una recarga (aviso, vuelta
  // a la pestaña) no los vuelve a mostrar.
  const descartados = useRef<Set<string>>(new Set());

  // `silent` (avisos y vuelta a la pestaña): sin esqueleto, y si falla se deja
  // lo que ya se ve en vez de pisarlo con un error pasajero.
  const load = useCallback(async (options?: { silent?: boolean }) => {
    if (!token) return;
    const silent = options?.silent === true;
    const mine = ++latestLoad.current;
    const appliesAtStart = gridApplies.current;
    // Una búsqueda del asistente siempre recarga (no hay caché previo que
    // sirva para una consulta puntual) y siempre bloquea con esqueleto —
    // fuera de eso, sólo bloqueamos en la primera carga real; si ya hay algo
    // cacheado, el refresco del feed normal es silencioso.
    if (!silent && (assistantSearch || getCached<CachedFeed>(FEED_CACHE_KEY) === undefined)) {
      setLoading(true);
    }
    if (!silent) setError(null);
    const savesAtStart = profileSaves.current;
    try {
      const [feed, prof, appliedNuevas] = await Promise.all([
        api.get<Shift[]>(feedPathFor(assistantSearch), token),
        api
          .get<WorkerProfile>("/workers/me/profile", token)
          .catch((err) => (esPerfilInexistente(err) ? SIN_PERFIL : null)),
        api.get<ShiftApplication[]>("/applications/mine?limit=100", token).catch(() => null),
      ]);
      if (mine !== latestLoad.current) return;
      setError(null);
      // Si el pedido falló se conservan las anteriores (estado y caché); sólo
      // en la primera carga, sin nada previo, se sigue con la lista vacía.
      const applied = appliedNuevas ?? applicationsRef.current ?? [];
      applicationsRef.current = applied;
      setApplications(applied);
      const appliedIds = appliedShiftIds(applied);
      const tomados = clavesTomadas(applied);
      const visible = feed.filter(
        (s) => !appliedIds.has(s.id) && !descartados.current.has(claveDeLugar(s)) && !tomados.has(claveDeLugar(s))
      );
      setShifts(visible);
      // La próxima carga ya trae a los postulados filtrados: la marca de la
      // grilla termina su trabajo (y si se retiró una postulación, el turno
      // vuelve a ofrecerse sin la marca vieja).
      if (gridApplies.current === appliesAtStart) {
        setAppliedInGrid(new Set());
        setOfrecidosEnGrilla(new Set());
      }
      setArrivedEmpty(feed.length === 0);
      // Si la persona guardó su perfil mientras esto cargaba, `prof` es viejo.
      const profFresh = profileSaves.current === savesAtStart && !savingProfile.current;
      if (prof === SIN_PERFIL) {
        if (profFresh) {
          setSinPerfil(true);
          setProfile(null);
        }
      } else if (prof && profFresh) {
        setSinPerfil(false);
        setProfile(prof);
        setAvailable(prof.is_available);
      }
      // No cachear resultados de una búsqueda del asistente: son la
      // respuesta a ESA consulta puntual, no "el feed" que se restaura al
      // volver a la pestaña sin más contexto.
      if (!assistantSearch && gridApplies.current === appliesAtStart) {
        const cachedProfile = profFresh
          ? prof === SIN_PERFIL
            ? null
            : prof
          : (lastSavedProfile.current ?? getCached<CachedFeed>(FEED_CACHE_KEY)?.profile ?? null);
        setCached<CachedFeed>(FEED_CACHE_KEY, { shifts: visible, profile: cachedProfile, applications: applied });
      }
    } catch (err) {
      if (!silent && mine === latestLoad.current) {
        setError(err instanceof ApiError ? err.message : "No se pudieron cargar los turnos");
      }
    } finally {
      if (mine === latestLoad.current) setLoading(false);
    }
  }, [token, assistantSearch]);

  useEffect(() => {
    load();
  }, [load]);

  // «Disponible ahora» cambió con la pantalla abierta (venció, o se prendió o
  // apagó desde otro lado): el servidor ya mide desde otro punto, así que se
  // vuelve a pedir el feed. La primera lectura no cuenta: esa carga ya salió.
  const disponibleKey = disponible.loading ? null : (disponible.origin?.join(",") ?? "");
  const lastDisponibleKey = useRef<string | null>(null);
  useEffect(() => {
    if (disponibleKey === null) return;
    const previous = lastDisponibleKey.current;
    lastDisponibleKey.current = disponibleKey;
    if (previous !== null && previous !== disponibleKey) void load({ silent: true });
  }, [disponibleKey, load]);

  // Al día con los avisos (VIE-03): un turno que se cubrió o se canceló sale
  // del feed sin recargar. En pausa con una postulación en curso, el mazo
  // abierto (trabaja sobre una foto fija) o una carga normal en marcha.
  useLiveRefresh(load, { paused: loading || decidingId !== null || deckShifts !== null });

  async function toggleAvailable() {
    if (!token || savingProfile.current) return;
    const next = !available;
    setAvailable(next); // optimista
    savingProfile.current = true;
    try {
      // El endpoint reemplaza el perfil: `saveProfilePart` lo lee del servidor
      // justo antes de escribir y cambia sólo la disponibilidad. La copia de
      // esta pantalla puede estar vieja (se pinta desde caché y se actualiza
      // por detrás) y mandarla pisaba lo recién guardado en el perfil.
      const saved = await saveProfilePart(token, { is_available: next });
      profileSaves.current += 1;
      lastSavedProfile.current = saved;
      setProfile(saved);
      setAvailable(saved.is_available);
      const cachedFeed = getCached<CachedFeed>(FEED_CACHE_KEY);
      if (cachedFeed) setCached<CachedFeed>(FEED_CACHE_KEY, { ...cachedFeed, profile: saved });
      toast(next ? "Estás disponible" : "Te marcaste como no disponible");
    } catch (err) {
      setAvailable(!next); // revertir
      if (err instanceof ApiError && err.status === 404) {
        // Cerró la app en la bienvenida antes de guardar: no hay perfil que
        // actualizar y reintentar no lo arregla.
        toast("Completá tu perfil para marcarte disponible", "error");
        return;
      }
      toast("No se pudo actualizar tu disponibilidad", "error");
      // Si una carga terminó con el guardado en vuelo, descartó su perfil y
      // nadie lo volvió a aplicar. Se relee sólo el perfil: recargar todo el
      // Inicio fallaría igual sin conexión y taparía la lista con el error.
      void api
        .get<WorkerProfile>("/workers/me/profile", token)
        .then((p) => {
          if (savingProfile.current) return;
          setProfile(p);
          setAvailable(p.is_available);
          lastSavedProfile.current = p;
          const cachedFeed = getCached<CachedFeed>(FEED_CACHE_KEY);
          if (cachedFeed) setCached<CachedFeed>(FEED_CACHE_KEY, { ...cachedFeed, profile: p });
        })
        .catch(() => {});
    } finally {
      savingProfile.current = false;
    }
  }

  /** Saca un turno ya decidido del caché del feed, para que al volver a la
   *  pestaña no reaparezca una carta que el trabajador ya despachó (el mazo
   *  visible no se toca: lo maneja SwipeDeck con su propio estado). */
  function dropFromCache(shift: Shift) {
    const current = getCached<CachedFeed>(FEED_CACHE_KEY);
    if (!current) return;
    setCached<CachedFeed>(FEED_CACHE_KEY, {
      ...current,
      shifts: sinElGrupo(current.shifts, shift),
    });
  }

  async function onDecide(shift: Shift, decision: "like" | "pass"): Promise<boolean> {
    // "pass" es un descarte local: no hay red de por medio, así que siempre
    // se considera procesado.
    if (decision === "pass" || !token) {
      if (decision === "pass") {
        descartados.current.add(claveDeLugar(shift));
        dropFromCache(shift);
      }
      return true;
    }
    try {
      // Idempotencia (product/IDEMPOTENCIA_SPEC.md): si la carta vuelve al
      // mazo por un error de red y el trabajador vuelve a swipear a la
      // derecha, es el MISMO intento — se reusa la key hasta que postularse
      // termine bien.
      const enviada = await enviarPostulacion({ token, shift, key: keyFor(shift.id), confirmar });
      if (!enviada) return false;
      clearIdempotencyKey(shift.id);
      dropFromCache(shift);
      if (enviada.ofrecido) setOfrecidosEnGrilla((prev) => new Set(prev).add(shift.id));
      toast(avisoPostulacion({ apply_commits: enviada.ofrecido }, shift.company_name));
      // Primera acción significativa del flujo del trabajador: acá, y no al
      // aterrizar en la app, es cuando tiene sentido preguntar si quiere
      // enterarse por push cuando el comercio responda (ver docs/reference/ACCESO_MODERNO.md).
      requestOptIn();
      return true;
    } catch (err) {
      const fallo = falloDePostulacion(err);
      if (fallo.tipo === "ya_estaba") {
        // Ya estaba en la lista del comercio: no es un error real, se trata
        // como descarte (la carta no vuelve).
        clearIdempotencyKey(shift.id);
        dropFromCache(shift);
        toast(fallo.mensaje);
        return true;
      }
      if (fallo.tipo === "error") {
        toast(fallo.mensaje, "error");
        if (fallo.yaNoSeOfrece) {
          // El turno ya empezó: la carta no vuelve, igual que un descarte.
          clearIdempotencyKey(shift.id);
          dropFromCache(shift);
          return true;
        }
      }
      return false;
    }
  }

  /** Decidir desde la grilla de escritorio: mismo `onDecide` de arriba, pero
   *  sin el mazo local de SwipeDeck que en mobile saca la carta de encima —
   *  acá hay que sacar el turno de `shifts` a mano para que desaparezca de
   *  la grilla apenas se resuelve. */
  async function handleGridDecide(shift: Shift, decision: "like" | "pass") {
    if (decidingId !== null) return;
    // Carril urgente: «Puedo ir ya» pregunta antes de postular.
    if (decision === "like" && !(await confirmar(shift))) return;
    await tapGuard.run(async () => {
      setDecidingId(shift.id);
      try {
        const ok = await onDecide(shift, decision);
        if (!ok) return;
        if (decision === "like") {
          gridApplies.current += 1;
          setAppliedInGrid((prev) => new Set(prev).add(shift.id));
          // Los lugares iguales ya quedaron postulados (ADR-0064).
          setShifts((prev) => sinElGrupo(prev, shift, true));
        }
        else setShifts((prev) => sinElGrupo(prev, shift));
      } finally {
        setDecidingId(null);
      }
    });
  }

  async function onDeckApply(shift: Shift): Promise<boolean> {
    const ok = await onDecide(shift, "like");
    if (ok) decidedInDeck.current.add(claveDeLugar(shift));
    return ok;
  }

  function openDiscover(list: Shift[]) {
    decidedInDeck.current = new Set();
    setDeckShifts(list);
  }

  const closeDiscover = useCallback(() => {
    const decided = decidedInDeck.current;
    if (decided.size > 0) setShifts((prev) => prev.filter((s) => !decided.has(claveDeLugar(s))));
    setDeckShifts(null);
  }, []);

  const firstName = user?.full_name?.split(" ")[0];

  // Búsqueda del asistente: origen fijo en la zona pedida (no "acá ahora"/
  // perfil), radio como corte duro (no sólo orden, como en el feed normal —
  // "a menos de 2 km" tiene que sacar lo que no entra) y sólo hoy si lo pidió.
  // Memorizado (como `distanceFromOrigin`): así tocar "Disponible" no vuelve
  // a ordenar ni a dibujar las tarjetas, que no cambiaron.
  // Depende de la zona del perfil (dos números), no del objeto entero: guardar
  // la disponibilidad cambia `profile` y no tiene que redibujar las tarjetas.
  const profileLat = profile?.latitude ?? null;
  const profileLng = profile?.longitude ?? null;
  const origin = useMemo(
    () =>
      assistantSearch
        ? assistantSearch.origin
        : originFor(here, { latitude: profileLat, longitude: profileLng }, disponible.origin),
    [assistantSearch, here, profileLat, profileLng, disponible.origin],
  );
  const distanceFromOrigin = useCallback((s: Shift) => distanceOf(s, origin), [origin]);
  const visibleShifts = useMemo(() => {
    let sortedShifts = sortByDistance(shifts, origin);
    // «Cerca» es cerca: acá no se muestra nada más lejos que el radio, medido
    // desde el mismo origen que las distancias de las tarjetas. Si se pidió
    // un radio puntual ("a menos de 2 km"), manda ése, y lo que no se puede
    // ubicar queda afuera.
    sortedShifts = nearbyOnly(sortedShifts, origin, assistantSearch?.radiusKm ?? NEARBY_RADIUS_KM, {
      keepUnlocated: !assistantSearch,
    });
    if (assistantSearch?.todayOnly) {
      sortedShifts = sortedShifts.filter((s) => isTodayInArgentina(s.start_at));
    }
    if (assistantDate) {
      sortedShifts = sortedShifts.filter((s) => argentinaDateOf(s.start_at) === assistantDate);
    }
    // Los lugares iguales de un evento, una sola tarjeta (ADR-0064).
    return unoPorLugar(sortedShifts, (s) => s);
  }, [shifts, origin, assistantSearch, assistantDate]);
  // A cuánto está el más cercano de los que se muestran: el título dice «a la
  // vuelta» sólo si es verdad (lib/inicio-estado.ts). Los urgentes van primero
  // aunque estén más lejos, así que no alcanza con mirar el primero.
  const distanciaAlMasCercano = useMemo(() => {
    const medidas = visibleShifts.map((s) => distanceOf(s, origin)).filter((d): d is number => d !== null);
    return medidas.length > 0 ? Math.min(...medidas) : null;
  }, [visibleShifts, origin]);
  const diaPedido = assistantDate ? formatShiftDayLong(`${assistantDate}T12:00:00-03:00`) : null;
  const heroShift = visibleShifts[0];
  const restShifts = useMemo(() => visibleShifts.slice(1), [visibleShifts]);
  // La lista de abajo se llama «Cerca tuyo» sólo si todos sus turnos lo están.
  const tituloDeLaLista = useMemo(
    () => tituloDeLosDemas(restShifts.map((s) => distanceOf(s, origin))),
    [restShifts, origin]
  );
  const isDesktop = useIsDesktop();
  // La compu en tarjetas (ADR-0033, desde `lg`): otra composición con la misma lógica.
  const compu = useEsCompu();
  // Con "Estoy acá" lo que se muestra es lo cercano a ese punto. Si ahí no hay
  // nada, se dice eso y se manda a Buscar, que es donde se ve todo: el Inicio
  // sólo trae lo de la zona del perfil, así que no puede afirmar que no hay
  // turnos en ningún lado.
  const emptyNearHere = !assistantSearch && here !== null;
  // Lo mismo con «Disponible ahora»: se mide desde donde la persona dijo que está.
  const emptyNearLive = !assistantSearch && !emptyNearHere && disponible.origin !== null;
  // Sin zona en el perfil el servidor manda todo: ahí «cerca de tu zona» sería falso.
  const emptyNoneInZone = !assistantSearch && !emptyNearHere && !emptyNearLive && arrivedEmpty && profileLat !== null && profileLng !== null;
  const goBuscar = () => router.push("/buscar");
  const puedeActivarAvisos = avisos === "por-activar" && !!token && !impersonating;
  const emptyTitle = assistantSearch
    ? "No encontramos turnos con esa búsqueda"
    : diaPedido
      ? `No hay turnos cerca para el ${diaPedido}`
    : emptyNearHere || emptyNearLive
      ? "No hay turnos cerca de donde estás ahora"
      : emptyNoneInZone
        ? "Todavía no hay turnos cerca de tu zona"
        : "No hay más turnos cerca";
  const emptySubtitle = assistantSearch
    ? "Probá un radio más amplio o menos puestos a la vez."
    : diaPedido
      ? "Probá con otro día o mirá todos los turnos."
    : emptyNearHere
      ? "Tocá «Volver a mi zona», arriba, o mirá todos los turnos en Buscar."
      : emptyNearLive
        ? "Con «Disponible ahora» prendido medimos desde donde estás. Aparecen en tiempo real; mientras, mirá todos los turnos en Buscar."
      : emptyNoneInZone
        ? avisos === "activos"
          ? "Aparecen en tiempo real y te avisamos cuando salga uno. Mientras, podés mirar los de otras zonas en Buscar."
          : puedeActivarAvisos
            ? "Aparecen en tiempo real. Activá los avisos y te escribimos cuando salga uno; mientras, mirá los de otras zonas en Buscar."
            : "Aparecen en tiempo real: volvé en un rato o mirá los de otras zonas en Buscar."
        : "Ya viste todas las oportunidades del momento. Aparecen en tiempo real: volvé en un rato.";
  // Una sola acción primaria (ámbar) por vacío; la otra va como secundaria.
  const verTodosEnBuscar = { label: "Ver todos en Buscar", onClick: goBuscar };
  const actualizar = { label: "Actualizar", onClick: () => load() };
  const activarAvisosAccion = {
    label: activandoAvisos ? "Activando…" : "Activar avisos",
    onClick: () => void activarAvisos(),
  };
  const emptyStateAction = assistantSearch || diaPedido
    ? { label: "Ver todos los turnos", onClick: () => router.push("/feed") }
    : emptyNearHere || emptyNearLive || emptyNoneInZone
      ? verTodosEnBuscar
      : actualizar;
  const emptySecondaryAction = assistantSearch || diaPedido || emptyNearHere
    ? undefined
    : emptyNearLive
      ? actualizar
    : emptyNoneInZone
      ? puedeActivarAvisos
        ? activarAvisosAccion
        : actualizar
      : verTodosEnBuscar;

  // El cartel de «te falta completar…» es el único acento ámbar de la
  // pantalla: con él a la vista, el vacío no suma otro botón primario (el
  // principal pasa a secundario). Sin perfil, el vacío ni se muestra: «no hay
  // más turnos» sería falso, la persona todavía no vio nada.
  const incompleto =
    !!profile && (profile.latitude == null || profile.longitude == null || !profile.skills?.length);
  // El título del cielo según lo que pasa (lib/inicio-estado.ts). Con el turno
  // de hoy a la vista, o uno por confirmar, «Ver mi turno» es el único ámbar de
  // la pantalla.
  const estado = decidirInicio({
    postulaciones: applications ?? [],
    turnosParaMostrar: visibleShifts.length,
    distanciaKm: distanciaAlMasCercano,
    ahora,
    cargando: loading || (applications === null && !error),
    conError: !!error,
  });
  const turnoDeHoy = esDeHoy(estado) ? estado : null;
  const verMiTurno = turnoDeHoy !== null || estado.tipo === "te-eligieron";
  // La tarjeta «Tu próximo turno» del cielo (desde `lg`): con el turno de hoy
  // que ya trae `/applications/mine`, y la distancia desde donde está parada.
  const proximoShift = turnoDeHoy
    ? applications?.find((a) => a.shift?.id === turnoDeHoy.turno.shiftId)?.shift
    : undefined;
  const proximo =
    turnoDeHoy
      ? {
          turno: turnoDeHoy.turno,
          tipo: turnoDeHoy.tipo,
          distanciaKm: proximoShift ? distanceOf(proximoShift, origin) : null,
          latitude: proximoShift?.latitude ?? null,
          longitude: proximoShift?.longitude ?? null,
        }
      : null;
  // Con la verificación obligatoria, postularse es libre pero un comercio sólo
  // puede elegir a quien tiene la identidad verificada. Si ya mandó los
  // documentos no se le insiste: lo dice su perfil y Mis turnos.
  const faltaVerificar =
    !!profile &&
    !incompleto &&
    !!profile.verificacion_requerida &&
    !profile.identidad_verificada &&
    !profile.verificacion_en_revision;
  const hayCartel = sinPerfil || incompleto || faltaVerificar || verMiTurno;
  // «Te invitaron» (ADR-0046): las invitaciones que siguen en pie, arriba de
  // todo. «Voy» lleva el tomate si no hay otro cartel con el suyo; con una
  // invitación a la vista, las tarjetas de turnos no llevan acento.
  const invitacionesVigentes = (misInvitaciones.invitaciones ?? []).filter((i) => i.status === "vigente");
  const hayInvitacion = invitacionesVigentes.length > 0;
  const teInvitaron =
    hayInvitacion && token ? (
      <section data-testid="te-invitaron" aria-label="Te invitaron" className="mb-5 space-y-3">
        <h2 className="text-h3 font-bold text-ink">Te invitaron</h2>
        {invitacionesVigentes.slice(0, 3).map((inv, i) => (
          <TarjetaInvitacion
            key={inv.id}
            invitacion={inv}
            token={token}
            tomate={i === 0 && !hayCartel}
            onCambio={() => {
              misInvitaciones.cargar();
              load({ silent: true });
            }}
          />
        ))}
        {invitacionesVigentes.length > 3 && (
          <Link href="/my-shifts?tab=invitaciones" className="inline-flex min-h-[44px] items-center text-sm font-semibold underline">
            Ver todas las invitaciones
          </Link>
        )}
      </section>
    ) : null;
  // Con un cartel arriba el vacío lleva un solo botón. Si el texto invita a
  // activar los avisos, ese es el botón: Buscar sigue a mano en la barra.
  const accionConCartel = emptyNoneInZone && puedeActivarAvisos ? activarAvisosAccion : emptyStateAction;
  const emptyState = sinPerfil ? null : (
    <EmptyState
      icon={<EmptyFeedIllustration color="var(--color-primary)" />}
      title={emptyTitle}
      subtitle={emptySubtitle}
      {...(hayCartel
        ? { secondaryAction: accionConCartel }
        : { primaryAction: emptyStateAction, secondaryAction: emptySecondaryAction })}
    />
  );

  // Las piezas que comparten el celular y la compu: los mismos carteles, el mismo
  // aviso de la búsqueda del asistente y el mismo cierre (mazo, recorrido, diálogo).
  const carteles = (
    <>
      {/* Alta a medias (G12, U034, U035): sin perfil, o con el perfil pero sin
          zona u oficio, el Inicio no puede personalizar nada. El cartel queda
          fijo hasta que se completa (no se cierra). */}
      {!loading && sinPerfil && (
        <div className="mb-4">
          <PerfilFaltanteCard
            title="Te falta completar tu perfil"
            body="Completá tu zona y tus oficios para recibir turnos."
            actionLabel="Completar mi perfil"
            href={bienvenidaHref("/feed")}
            secundario={verMiTurno}
          />
        </div>
      )}
      {!loading && !sinPerfil && incompleto && (
        <div className="mb-4">
          <PerfilFaltanteCard
            title="Completá tu zona y tus oficios para recibir turnos"
            body="Sin eso te mostramos todo y no te avisamos de los turnos que te sirven."
            actionLabel="Completar mi perfil"
            href="/profile"
            secundario={verMiTurno}
          />
        </div>
      )}
      {!loading && !sinPerfil && faltaVerificar && (
        <div className="mb-4">
          <PerfilFaltanteCard
            title="Verificá tu identidad para que te puedan elegir"
            body="Podés postularte igual, pero un comercio sólo puede elegirte cuando tu identidad está verificada. Cargás tu DNI y una selfie en tu perfil."
            actionLabel="Verificar mi identidad"
            href="/profile"
            secundario={verMiTurno}
            testId="falta-verificar-inicio"
          />
        </div>
      )}
    </>
  );
  const avisoAsistente = (assistantSearch || diaPedido) && (
    // Reemplaza a LocationBar mientras hay una búsqueda del asistente
    // activa: el origen ya no es "acá ahora"/perfil, es la zona pedida
    // — mostrar los dos juntos confundiría cuál manda.
    <div className={`${compu ? "tarjeta-compu mb-5 flex items-center justify-between gap-2 !py-3" : "tecla mb-3 flex items-center justify-between gap-2 px-4 py-3"}`}>
      <p className="text-sm text-ink/70">
        {assistantSearch ? (
          <>
            Turnos que buscaste en <span className="font-semibold text-ink">{assistantSearch.zoneName}</span>
            {diaPedido && <> para el <span className="font-semibold text-ink">{diaPedido}</span></>}
          </>
        ) : (
          <>
            Turnos para el <span data-testid="feed-dia-pedido" className="font-semibold text-ink">{diaPedido}</span>
          </>
        )}
      </p>
      <button
        type="button"
        onClick={() => router.push("/feed")}
        aria-label="Ver todos los turnos"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface text-ink-mute"
      >
        <CloseIcon size={14} />
      </button>
    </div>
  );
  const zonaInicio = assistantSearch ? (
    // Mientras hay una búsqueda del asistente, manda la zona pedida (cartel de abajo).
    <p className="mt-1 text-sm">Encontrá tu próximo turno.</p>
  ) : (
    <>
      <LocationBar
        current={here}
        profileCity={profile?.city ?? null}
        onChange={setHere}
        disponibleHasta={disponible.active ? disponible.until : null}
      />
    </>
  );
  // Qué hace «Disponible ahora», dicho en el Inicio (ADR-0043). Va al pie de
  // la hoja y no en el cielo: el cielo no cambia de alto cuando llega el
  // estado. Sin perfil no hay qué prender.
  const notaDisponible = profile && !disponible.loading && !loading && !error && (
    <p data-testid="inicio-disponible-ahora" className="mt-5 max-w-prose text-xs text-ink-soft">
      {disponible.active ? (
        "Con «Disponible ahora» prendido ves los turnos de donde estás y los comercios de la zona te ven cerca. Se apaga solo, o antes desde tu perfil."
      ) : (
        <>
          ¿Estás en otro barrio? Prendé{" "}
          <Link href="/profile" className="font-semibold text-ink underline underline-offset-2">
            Disponible ahora
          </Link>{" "}
          y ves los turnos de donde estás; los comercios de la zona te ven cerca.
        </>
      )}
    </p>
  );
  const cierre = (
    <>
      {deckShifts && (
        <DiscoverDeck
          shifts={deckShifts}
          onApply={onDeckApply}
          onClose={closeDiscover}
          onOpen={(shift) => router.push(`/turno/${shift.id}`)}
          renderCard={(shift) => <OpportunityCard shift={shift} distanceKm={distanceOf(shift, origin)} />}
          empty={
            <EmptyState
              icon={<EmptyFeedIllustration color="var(--color-primary)" />}
              title="Viste todos los turnos"
              subtitle="Cerrá para volver al inicio. Van apareciendo nuevos en tiempo real."
              primaryAction={{ label: "Volver al inicio", onClick: closeDiscover }}
            />
          }
        />
      )}

      {!loading && tourPendiente && <GuidedTour steps={WORKER_FEED_TOUR} storageKey="staffya_tour_worker_feed" />}
      {dialogo}
    </>
  );

  // La compu (ADR-0033, desde `lg`, maqueta `compu-tarjetas/inicio-trabajador.html`):
  // sobre el lienzo, la tarjeta protagonista (saludo, titular, zona y buscador) y, a su
  // lado, «Tu turno de hoy» y «Urgentes»; debajo «Para vos» en una grilla de tarjetas.
  if (compu) {
    return (
      <div className="estilo-suave pagina-compu pantalla-compu lienzo-compu mx-auto min-h-[calc(100dvh-var(--chrome-top))]">
        {carteles}
        {avisoAsistente}
        {teInvitaron}
        <div className="grilla-compu inicio-fila-compu" data-cargado={!loading && estado.tipo !== "cargando" ? "" : undefined}>
          <CieloInicio
            compu
            estado={estado}
            firstName={firstName}
            available={available}
            onToggleAvailable={toggleAvailable}
            zona={zonaInicio}
          />
          {/* Vacía (sin turno de hoy ni urgentes) no se muestra y la protagonista ocupa todo el ancho. */}
          <div className="inicio-columna-compu">
            {!loading && !error && proximo && <TarjetaProximo proximo={proximo} />}
            {!loading && !error && !proximo && (
              <UrgentesRow shifts={visibleShifts} distanceOf={distanceFromOrigin} compu={{ maxFilas: 4 }} />
            )}
          </div>
          {/* Con «Tu turno de hoy», «Urgentes» va en su propia fila, a los 12 de ancho. */}
          {!loading && !error && proximo && (
            <UrgentesRow shifts={visibleShifts} distanceOf={distanceFromOrigin} compu={{ maxFilas: 3, ancho: true }} />
          )}
        </div>

        {loading ? (
          <div className="para-vos-compu mt-8" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[330px] w-full rounded-[20px]" />
            ))}
          </div>
        ) : error ? (
          <div className="tarjeta-compu mt-5">
            <ErrorState onRetry={() => load()} />
          </div>
        ) : visibleShifts.length === 0 ? (
          emptyState && <div className="tarjeta-compu mt-5">{emptyState}</div>
        ) : (
          <>
            <div className="seccion-compu-cabeza">
              <h2 className="seccion-compu-titulo">Para vos</h2>
              <p className="contador-compu" data-testid="feed-grid-cuenta">
                {visibleShifts.length === 1 ? "1 turno" : `${visibleShifts.length} turnos`}
              </p>
            </div>
            <div className="para-vos-compu" data-testid="feed-grid">
              {visibleShifts.map((shift, i) => (
                <div key={shift.id} data-testid="feed-grid-card" className="grid">
                  <OpportunityCard
                    compu
                    shift={shift}
                    distanceKm={distanceOf(shift, origin)}
                    href={`/turno/${shift.id}`}
                    applying={decidingId === shift.id}
                    locked={tapGuard.locked}
                    applied={appliedInGrid.has(shift.id)}
                    ofrecido={ofrecidosEnGrilla.has(shift.id)}
                    onApply={() => handleGridDecide(shift, "like")}
                    onPass={() => handleGridDecide(shift, "pass")}
                    shareable
                    // Un solo relleno ámbar por pantalla: sólo la primera tarjeta, y ninguna si
                    // la protagonista ya trae el suyo («Ver mi turno», «Completar mi perfil»).
                    acento={i === 0 && !hayCartel && !hayInvitacion}
                  />
                </div>
              ))}
            </div>
          </>
        )}
        {notaDisponible}
        {cierre}
      </div>
    );
  }

  return (
    // Home del trabajador. Desde el 2026-11-19 lleva la dirección «suave»
    // (ADR-0028, docs/design-system/direccion-relieve.md): arriba el cielo con
    // el saludo, el título «Hay turno a la vuelta», la zona y el buscador de
    // vidrio; debajo sube la hoja con lo primero que hay para ver (el turno
    // recomendado como tarjeta, o el cartel de perfil, o el vacío), «Descubrir
    // rápido» y «Cerca tuyo». Desde el 2026-11-18 al 19 era «con relieve»
    // (saludo en brocha, comanda, cartelito). La pantalla scrollea; el mazo
    // para deslizar sigue como "Descubrir rápido" (decisión de Julieta,
    // 2026-09-22). La lógica no cambió.
    <div className="estilo-suave mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col md:min-h-[calc(100dvh-var(--chrome-top))] pagina-compu">
      <CieloInicio
        estado={estado}
        firstName={firstName}
        available={available}
        onToggleAvailable={toggleAvailable}
        zona={zonaInicio}
      />

      {/* La hoja sube 28 px sobre el cielo y lleva todo lo que se toca. */}
      <div className="hoja hoja-grilla -mt-7 flex-1 px-4 pb-6 pt-5 md:flex-none md:px-6 lg:px-5">

      {carteles}

      {avisoAsistente}

      {teInvitaron}

      {loading ? (
        <>
          <div className="space-y-5 md:hidden" aria-hidden>
            <Skeleton className="h-[212px] w-full rounded-3xl" />
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-[72px] w-full rounded-[18px]" />
              ))}
            </div>
          </div>
          <div className="hidden md:block">
            <CardSkeletons count={6} />
          </div>
        </>
      ) : error ? (
        <ErrorState onRetry={() => load()} />
      ) : (
        <>
          {/* «Urgentes»: lo que empieza en las próximas 6 h, arriba de todo
              (celular y compu). Sin ninguno no se dibuja. */}
          <UrgentesRow shifts={visibleShifts} distanceOf={distanceFromOrigin} />

          {/* Mobile: Recomendado + Descubrir rápido + Cerca tuyo. */}
          {!isDesktop && (
            <div className="md:hidden">
              {heroShift ? (
                <div className="space-y-6">
                  <div data-tour="feed-deck" className="space-y-3">
                    <h2 className="text-h3 font-bold text-ink">Para vos</h2>
                    <FeedHero shift={heroShift} distanceKm={distanceFromOrigin(heroShift)} />
                    <button
                      type="button"
                      onClick={() => openDiscover(visibleShifts)}
                      // Una tecla suave, como las filas de «Cerca tuyo».
                      className="tecla !mt-4 flex w-full items-center gap-3 px-4 py-3 text-left"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-chip)] bg-cielo-tint text-cielo-text">
                        <SparklesIcon size={20} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-body font-semibold text-ink">Descubrir rápido</span>
                        <span className="block text-xs text-ink-soft">
                          Recorré {visibleShifts.length === 1 ? "el turno" : `los ${visibleShifts.length} turnos`} y
                          postulate al que elijas
                        </span>
                      </span>
                      <ChevronRightIcon size={18} className="shrink-0 text-ink-soft" />
                    </button>
                  </div>
                  <NearbyRow
                    shifts={restShifts}
                    distanceOf={distanceFromOrigin}
                    title={tituloDeLaLista}
                  />
                </div>
              ) : (
                emptyState
              )}
            </div>
          )}

          {/* Desktop (md+): el gesto de swipe no existe con mouse, así que
              se ven todas las oportunidades a la vez en una grilla, con
              Postularme/No gracias como botones directos en cada tarjeta. */}
          {isDesktop && (
            <div className="hidden md:block">
              {visibleShifts.length === 0 ? (
                emptyState
              ) : (
                <>
                <div className="mb-3 flex items-baseline justify-between gap-3">
                  <h2 className="text-h3 font-bold text-ink">Para vos</h2>
                  <p className="text-sm text-ink-soft" data-testid="feed-grid-cuenta">
                    {visibleShifts.length === 1 ? "1 turno" : `${visibleShifts.length} turnos`}
                  </p>
                </div>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(296px,1fr))] gap-4 pb-2 2xl:gap-8" data-testid="feed-grid">
                  {visibleShifts.map((shift, i) => (
                    <div key={shift.id} data-testid="feed-grid-card" className="grid">
                      <OpportunityCard
                        shift={shift}
                        distanceKm={distanceOf(shift, origin)}
                        href={`/turno/${shift.id}`}
                        applying={decidingId === shift.id}
                        locked={tapGuard.locked}
                        applied={appliedInGrid.has(shift.id)}
                        ofrecido={ofrecidosEnGrilla.has(shift.id)}
                        onApply={() => handleGridDecide(shift, "like")}
                        onPass={() => handleGridDecide(shift, "pass")}
                        shareable
                        compacta
                        // Un solo ámbar por pantalla: sólo la primera tarjeta, y ninguna
                        // si el cielo ya trae el suyo («Ver mi turno», «Completar mi perfil»).
                        acento={i === 0 && !hayCartel && !hayInvitacion}
                      />
                    </div>
                  ))}
                </div>
                </>
              )}
            </div>
          )}
          {notaDisponible}
        </>
      )}

      </div>

      {cierre}
    </div>
  );
}
