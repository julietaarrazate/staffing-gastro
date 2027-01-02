"use client";

import ListaMapa from "@/components/worker/ListaMapa";
import dynamic from "next/dynamic";
import { useEsCompu } from "@/lib/use-es-compu";
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api, ApiError } from "@/lib/api";
import { enviarPostulacion, appliedShiftIds, falloDePostulacion } from "@/lib/applications";
import { claveDeLugar, unoPorLugar } from "@/lib/lugares-iguales";
import { getErrorMessage } from "@/lib/errors";
import { useLiveRefresh } from "@/lib/live-refresh";
import { useRequireAuth } from "@/lib/use-require-auth";
import { useIdempotencyKeys } from "@/lib/idempotency";
import { usePushPrompt } from "@/lib/push-prompt-context";
import {
  SKILL_LABELS,
  Shift,
  ShiftApplication,
  WORKER_SKILLS,
  WorkerProfile,
  WorkerSkill,
} from "@/lib/types";
import {
  CurrentLocation,
  distanceOf,
  getStoredLocation,
  sortByDistance,
} from "@/lib/current-location";
import { centroDelMapa, fuenteDe, origenDeLaVista, type Fuente, type VistaDelMapa } from "@/lib/map/centro-del-mapa";
import { filtrarTurnos, hayFiltros, SIN_FILTROS, type FiltrosMapa } from "@/lib/map/filtros-mapa";
import { sortByBestPay } from "@/lib/pay";
import { FlameIcon, StarIcon } from "@/components/icons";
import OportunidadFila from "@/components/worker/OportunidadFila";
import LocationBar from "@/components/worker/LocationBar";
import { useAvailableNow } from "@/lib/use-available-now";
import FiltrosMapaChips, { SinResultadosPorFiltro } from "@/components/worker/FiltrosMapa";
import { avisoPostulacion, useConfirmarPuedoIr } from "@/components/worker/ConfirmarPuedoIr";
import { SKILL_ACCENT } from "@/lib/skill-style";
import { EmptyState, ErrorState, NubesCielo, Skeleton, useToast } from "@/components/ui";
import { EmptyFeedIllustration } from "@/components/illustrations";

/**
 * Pedido de Julieta: "agregar la pestaña Buscar (trabajador)" — a diferencia
 * del feed (`/feed`, que sólo muestra los rubros que el trabajador eligió en
 * su perfil, GET /shifts/feed sin filtro explícito cae a `my_skills`), acá se
 * navega TODO el mercado por categoría, con la misma acción de postularse que
 * ya existe en el feed. Reusa endpoints existentes (`/shifts/feed`,
 * `/applications/shifts/{id}`, `/applications/mine`) — sin lógica nueva de
 * backend, sólo un filtro explícito por chip de rubro en vez del implícito
 * por perfil.
 *
 * Con la dirección suave (ADR-0028) desde el 2026-11-20: el cielo corto con el
 * título en letra normal y los rubros como chips de vidrio (el elegido, en
 * azul hondo); debajo sube la hoja con los dos filtros, cuántos turnos hay y
 * cada turno como fila suave con el pago en grande (`OportunidadFila`). Del
 * 2026-11-19 al 20 fue «con relieve» (título en brocha, pestañas con raya y
 * comandas). Qué se pide, cómo se filtra y qué hace cada botón no cambió.
 */

const ShiftMap = dynamic(() => import("@/components/worker/ShiftMap"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 animate-pulse bg-surface" />,
});


/** El turno resaltado en la compu (por un pin, el mouse o el teclado) y si la
 *  cámara lo acompaña. Vive fuera de React: resaltar una fila no vuelve a
 *  dibujar la página ni la lista; sólo el mapa se entera (`useSyncExternalStore`)
 *  y la fila se marca a mano con `data-elegido`. */
type Resaltado = { id: string | null; seguir: boolean };
function crearResaltado() {
  let actual: Resaltado = { id: null, seguir: false };
  let bloqueadoHasta = 0;
  const oyentes = new Set<() => void>();
  return {
    leer: () => actual,
    suscribir(fn: () => void) {
      oyentes.add(fn);
      return () => void oyentes.delete(fn);
    },
    poner(id: string | null, seguir: boolean) {
      if (actual.id === id && actual.seguir === seguir) return;
      actual = { id, seguir };
      oyentes.forEach((fn) => fn());
    },
    /** Elegido desde el mapa: la lista se desplaza y el mouse queda sobre otra
     *  fila; un rato después de elegir se ignora el hover. */
    bloquearHover: () => void (bloqueadoHasta = Date.now() + 700),
    hoverBloqueado: () => Date.now() < bloqueadoHasta,
  };
}
type StoreResaltado = ReturnType<typeof crearResaltado>;

/** El mapa de turnos al lado de la lista (`lg`). Memoizado: sólo se redibuja si
 *  cambian los turnos o la vista, o el turno resaltado (que lee del store). */
const MapaLateral = memo(function MapaLateral({
  shifts,
  vista,
  store,
  onSelect,
}: {
  shifts: Shift[];
  vista: VistaDelMapa;
  store: StoreResaltado;
  onSelect: (id: string) => void;
}) {
  const { id, seguir } = useSyncExternalStore(store.suscribir, store.leer, store.leer);
  return (
    <aside
      aria-label="Mapa de turnos"
      data-testid="buscar-mapa"
      className="buscar-mapa-lateral absolute inset-0 overflow-hidden"
    >
      <ShiftMap shifts={shifts} vista={vista} activeId={id} onSelect={onSelect} followActive={seguir} />
    </aside>
  );
});

/** Un chip de filtro: de vidrio sobre el cielo (`vidrio`) o suave en la hoja.
 *  El elegido va en azul hondo (`.chip-elegido`); el ámbar queda para la
 *  acción. 44 px de alto, que es lo que se toca. */
function chipClass(active: boolean, vidrio = false): string {
  return `${vidrio ? "chip-vidrio" : "chip-suave"} chip-filtro${active ? " chip-elegido" : ""}`;
}

/** El nombre del rubro como cabe bajo su ícono (la tecla mide 76 px). */
const NOMBRE_CORTO: Record<WorkerSkill, string> = {
  mozo: "Mozo/a",
  bartender: "Barra",
  barista: "Barista",
  runner: "Runner",
  cocinero: "Cocina",
  cajero: "Caja",
  recepcionista: "Recepción",
  personal_eventos: "Eventos",
  ayudante_cocina: "Ayudante",
  personal_salon: "Salón",
  bachero: "Bacha",
  parrillero: "Parrilla",
  pizzero: "Pizza",
  pastelero: "Pastelería",
  panadero: "Panadería",
  sushiman: "Sushi",
  ayudante_barra: "Barback",
  sommelier: "Sommelier",
  encargado_salon: "Encargado",
  maestranza: "Limpieza",
};

/** Cuántos turnos hay y en qué orden están, en una frase. */
function resumen(cantidad: number, opts: { urgentes: boolean; porPago: boolean; conOrigen: boolean }): string {
  const cuantos = `${cantidad} ${cantidad === 1 ? "turno" : "turnos"}${opts.urgentes ? (cantidad === 1 ? " urgente" : " urgentes") : ""}`;
  if (cantidad < 2) return cuantos;
  if (opts.porPago) return `${cuantos}, primero los que mejor pagan por hora`;
  if (!opts.conOrigen) return opts.urgentes ? cuantos : `${cuantos}, primero los urgentes`;
  return opts.urgentes
    ? `${cuantos}, del más cercano al más lejano`
    : `${cuantos}, primero los urgentes y después los más cercanos`;
}

// Búsqueda de turnos = pantalla del trabajador: el comercio va a la suya (personas).
const DESVIO_COMERCIO = { employer: "/search" } as const;

export default function BuscarPage() {
  const { token } = useRequireAuth({ roles: ["worker"], desvio: DESVIO_COMERCIO });
  const { requestOptIn } = usePushPrompt();
  const toast = useToast();
  const [skill, setSkill] = useState<WorkerSkill | "">("");
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [profile, setProfile] = useState<WorkerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const { confirmar, dialogo } = useConfirmarPuedoIr();
  // "Urgentes" y "Mejores pagos" vivían en el Inicio y se mudaron acá
  // (2026-09-28, diagnóstico de sobrecarga): el Inicio muestra qué tomar,
  // Buscar es donde se filtra. Filtro y orden client-side, sobre lo ya
  // cargado (el feed no pagina): "Urgentes" se combina con cualquier orden;
  // "Mejores pagos" ordena por pago por hora (ADR-0012).
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [sort, setSort] = useState<"nearby" | "pay">("nearby");
  const { keyFor, clear: clearIdempotencyKey } = useIdempotencyKeys();
  // Los chips de `/map` («Hoy», «Mañana», «Fin de semana», «Paga más»): en la
  // compu, donde `/map` y `/buscar` son la misma pantalla, filtran acá en el
  // cliente lo ya cargado. En el celular y la tablet no hay chips y quedan sin filtro.
  const [filtrosMapa, setFiltrosMapa] = useState<FiltrosMapa>(SIN_FILTROS);
  // «Estoy acá» (la ubicación de esta pestaña, que no sale del dispositivo): desde
  // dónde se miden y se ordenan los turnos; sin ella, la zona del perfil.
  const [here, setHere] = useState<CurrentLocation | null>(null);
  // Hasta leerla (al montar) no se sabe si hay: la cadena del mapa espera.
  const [hereLeido, setHereLeido] = useState(false);
  useEffect(() => {
    setHere(getStoredLocation());
    setHereLeido(true);
  }, []);
  // La zona del perfil, como fuente de la cadena: `undefined` hasta la primera carga.
  const [perfilFuente, setPerfilFuente] = useState<Fuente>(undefined);
  // En la compu, el mapa al lado: el turno resaltado (por el pin o por pasar el
  // mouse sobre su fila) y si la cámara lo acompaña (sólo cuando se toca un pin).
  const esCompu = useEsCompu();
  const [resaltado] = useState(crearResaltado);
  const listaRef = useRef<HTMLDivElement>(null);
  // La fila resaltada se marca en el DOM, sin pasar por el estado de la página.
  useEffect(() => {
    let marcada: Element | null = null;
    const marcar = () => {
      const { id } = resaltado.leer();
      marcada?.removeAttribute("data-elegido");
      marcada = id ? (listaRef.current?.querySelector(`[data-turno-id="${CSS.escape(id)}"]`) ?? null) : null;
      marcada?.setAttribute("data-elegido", "");
    };
    return resaltado.suscribir(marcar);
  }, [resaltado]);

  // Lo que la persona descartó («No me interesa», todo el grupo de lugares
  // iguales) o ya no se ofrece: una recarga no lo vuelve a mostrar aunque el
  // servidor todavía lo traiga.
  const ocultos = useRef<Set<string>>(new Set());
  // Lo que acaba de postular desde acá: la tarjeta queda en su lugar, con
  // «Retirar», hasta que la lista se vuelve a cargar. `desde`: el último
  // pedido de la lista que ya había salido; su respuesta todavía no sabe.
  const [postulados, setPostulados] = useState<Record<string, { id?: string; desde: number }>>({});
  const [retirando, setRetirando] = useState<string | null>(null);
  // Último pedido gana: una respuesta vieja (otro rubro, o salida antes de una
  // postulación) no pisa a la nueva.
  const latestLoad = useRef(0);

  // `silent` (avisos y vuelta a la pestaña): sin esqueleto, y si falla se deja
  // lo que ya se ve.
  const load = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!token) return;
      const silent = options?.silent === true;
      const mine = ++latestLoad.current;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const params = new URLSearchParams();
        // Buscar es la pantalla para mirar otras zonas: pide todo el mercado.
        // Sin esto, el feed sólo devuelve lo que queda cerca de la zona del
        // perfil (lo que muestran el Inicio y el Mapa).
        params.set("scope", "all");
        // Sin rubro elegido ("Todos"): se pasan TODOS los rubros explícitos
        // como `positions`, para no caer en el default de `/shifts/feed`
        // (los rubros del perfil) — acá el propósito es ver el mercado
        // completo, no lo mismo que ya se ve en el feed.
        if (skill) params.set("position", skill);
        else WORKER_SKILLS.forEach((s) => params.append("positions", s));
        const [feed, prof, applied] = await Promise.all([
          api.get<Shift[]>(`/shifts/feed?${params.toString()}`, token),
          api.get<WorkerProfile>("/workers/me/profile", token).catch(() => null),
          api.get<ShiftApplication[]>("/applications/mine?limit=100", token).catch(() => []),
        ]);
        if (mine !== latestLoad.current) return;
        const appliedIds = appliedShiftIds(applied);
        // Quien ya tiene un lugar no ve los otros iguales.
        const tomados = new Set(
          applied.flatMap((a) => (a.status === "aceptada" && a.shift?.event_id && a.shift.status !== "cancelado" ? [claveDeLugar(a.shift)] : []))
        );
        setShifts(
          feed.filter(
            (s) => !appliedIds.has(s.id) && !ocultos.current.has(claveDeLugar(s)) && !tomados.has(claveDeLugar(s))
          )
        );
        setPostulados((prev) => Object.fromEntries(Object.entries(prev).filter(([, p]) => p.desde >= mine)));
        setProfile(prof);
        setPerfilFuente(fuenteDe(prof));
        setError(null);
      } catch (err) {
        // Sin perfil, la cadena del mapa no espera para siempre.
        setPerfilFuente((p) => (p === undefined ? null : p));
        if (!silent && mine === latestLoad.current) {
          setError(err instanceof ApiError ? err.message : "No se pudieron cargar los turnos");
        }
      } finally {
        if (mine === latestLoad.current) setLoading(false);
      }
    },
    [token, skill]
  );

  useEffect(() => {
    load();
  }, [load]);

  // Al día con los avisos (VIE-03): un turno que se cubrió o se canceló sale de
  // la lista sin recargar. En pausa con una carga normal o una postulación en curso.
  useLiveRefresh(load, { paused: loading || decidingId !== null });

  /** Saca de la lista el turno y sus lugares iguales, y no vuelven. */
  function ocultar(shift: Shift) {
    const clave = claveDeLugar(shift);
    ocultos.current.add(clave);
    setShifts((prev) => prev.filter((s) => claveDeLugar(s) !== clave));
  }

  async function handleDecide(shift: Shift, decision: "like" | "pass") {
    if (decidingId !== null) return;
    if (decision === "pass") {
      ocultar(shift);
      return;
    }
    if (!token) return;
    // Carril urgente: «Puedo ir ya» pregunta antes de postular.
    if (!(await confirmar(shift))) return;
    setDecidingId(shift.id);
    try {
      const enviada = await enviarPostulacion({ token, shift, key: keyFor(shift.id), confirmar });
      if (!enviada) return;
      clearIdempotencyKey(shift.id);
      setPostulados((prev) => ({
        ...prev,
        [claveDeLugar(shift)]: { id: enviada.id, desde: latestLoad.current },
      }));
      toast(avisoPostulacion({ apply_commits: enviada.ofrecido }, shift.company_name));
      requestOptIn();
    } catch (err) {
      const fallo = falloDePostulacion(err);
      if (fallo.tipo === "ya_estaba") {
        clearIdempotencyKey(shift.id);
        ocultar(shift);
        toast(fallo.mensaje);
      } else if (fallo.tipo === "error") {
        toast(fallo.mensaje, "error");
        if (fallo.yaNoSeOfrece) {
          // El turno ya empezó: deja de ofrecerse.
          clearIdempotencyKey(shift.id);
          ocultar(shift);
        }
      }
    } finally {
      setDecidingId(null);
    }
  }

  /** «Retirar» de la tarjeta recién postulada: el servidor retira de todos los
   *  lugares iguales y la tarjeta vuelve a ofrecerse. */
  async function retirar(clave: string, applicationId: string) {
    if (!token || retirando !== null) return;
    setRetirando(clave);
    try {
      await api.post(`/applications/${applicationId}/withdraw`, undefined, token);
      setPostulados((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => k !== clave)));
      toast("Cancelaste tu postulación");
    } catch (err) {
      toast(getErrorMessage(err, "No se pudo cancelar la postulación"), "error");
      // Puede que ya esté decidida: la lista se pone al día con el servidor.
      setPostulados((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => k !== clave)));
      void load({ silent: true });
    } finally {
      setRetirando(null);
    }
  }

  // Desde dónde se mide y dónde abre el mapa de la compu: el criterio único de
  // las pantallas con mapa (`centroDelMapa`). «Estoy acá» → «Disponible ahora»
  // vigente (ADR-0043) → la zona del perfil → CABA de lejos, sin punto ni
  // distancias (antes el mapa abría en el primer turno de la lista).
  const disponible = useAvailableNow(token);
  const vista = useMemo(
    () =>
      centroDelMapa("worker", {
        ubicacion: hereLeido ? (here ? [here.latitude, here.longitude] : null) : undefined,
        disponible: disponible.loading ? undefined : disponible.origin,
        perfil: perfilFuente,
      }),
    [hereLeido, here, disponible.loading, disponible.origin, perfilFuente]
  );
  const origin = origenDeLaVista(vista);
  const sortedShifts = useMemo(() => {
    const byDistance = sortByDistance(shifts, origin);
    const sorted = sort === "pay" ? sortByBestPay(byDistance) : byDistance;
    const filtrados = filtrarTurnos(urgentOnly ? sorted.filter((s) => s.urgent) : sorted, filtrosMapa);
    // Una tarjeta (y un pin) por grupo de lugares iguales.
    return unoPorLugar(filtrados, (s) => s);
  }, [shifts, origin, sort, urgentOnly, filtrosMapa]);
  // Con algún filtro puesto (chips de día, «Urgentes» o un puesto) y la lista en
  // cero, en la compu no es «no hay turnos»: es una línea con la salida, que
  // quita todos los filtros. En el celular y la tablet sigue el aviso de siempre.
  const hayFiltrosPuestos = hayFiltros(filtrosMapa) || urgentOnly || skill !== "";
  const sinResultadosPorChips = esCompu && !loading && !error && sortedShifts.length === 0 && hayFiltrosPuestos;
  // Si cambia la lista (filtro, orden, turnos nuevos) o se pasa a celular, se
  // suelta el resaltado: su fila puede haber desaparecido y el pin quedaría
  // activo sin fila marcada.
  useEffect(() => {
    resaltado.poner(null, false);
  }, [resaltado, sortedShifts, esCompu]);

  const elegirEnMapa = useMemo(
    () => (id: string) => {
      resaltado.bloquearHover();
      resaltado.poner(id, true);
      const fila = listaRef.current?.querySelector(`[data-turno-id="${CSS.escape(id)}"]`);
      fila?.scrollIntoView({ block: "center", behavior: "smooth" });
    },
    [resaltado]
  );
  // Con el mouse o el teclado sobre una fila: se resalta su pin (la cámara no se mueve).
  const resaltarFila = (id: string) => {
    if (!resaltado.hoverBloqueado()) resaltado.poner(id, false);
  };

  // Los pedazos que comparten el celular, la tablet y la compu: los mismos
  // manejadores, los mismos filtros y la misma lista; cambia dónde se ponen.
  const selectPuesto = (
    <label className="buscar-puesto-compu min-w-0">
      <span className="sr-only">Filtrar por puesto</span>
      <select
        data-testid="buscar-puesto"
        value={skill}
        onChange={(e) => setSkill(e.target.value as WorkerSkill | "")}
        className={`campo buscar-puesto h-11 w-full rounded-full pl-3.5 text-caption font-semibold ${skill ? "buscar-puesto-elegido" : "text-ink"}`}
      >
        {/* Sin elegir dice «Puesto», como el nombre del filtro; los rubros, con
            el nombre corto de las teclas («Personal de eventos» no entra). */}
        <option value="">Puesto</option>
        {WORKER_SKILLS.map((sk) => (
          <option key={sk} value={sk}>
            {NOMBRE_CORTO[sk]}
          </option>
        ))}
      </select>
    </label>
  );
  const chipUrgentes = (
    <button
      type="button"
      role="switch"
      aria-checked={urgentOnly}
      onClick={() => setUrgentOnly((v) => !v)}
      className={chipClass(urgentOnly)}
    >
      <FlameIcon size={14} className="chip-icono-ambar" /> Urgentes
    </button>
  );
  const chipMejoresPagos = (
    <button
      type="button"
      aria-pressed={sort === "pay"}
      onClick={() => setSort((v) => (v === "pay" ? "nearby" : "pay"))}
      className={chipClass(sort === "pay")}
    >
      <StarIcon size={14} filled className="chip-icono-ambar" /> Mejores pagos
    </button>
  );
  const quitarChips = () => {
    setFiltrosMapa(SIN_FILTROS);
    setUrgentOnly(false);
    setSkill("");
  };

  // El tomate lo lleva la primera tarjeta que todavía ofrece postularse.
  const destacadoId = sortedShifts.find((s) => !postulados[claveDeLugar(s)])?.id;

  const filas = (
    <>
      <p data-testid="buscar-resumen" className="mb-3 text-caption font-medium text-ink-soft">
        {resumen(sortedShifts.length, { urgentes: urgentOnly, porPago: sort === "pay", conOrigen: origin !== null })}
      </p>
      {/* Cada turno es una fila suave con el pago en grande. Un solo ámbar por
          pantalla: «Postularme» va en ámbar en el primero de la lista y quieto
          en los demás (como «Elegir» en Candidatos); en la compu, en el
          resaltado o, sin resaltar, en el primero (lo pone el CSS). */}
      <div
        ref={listaRef}
        className={esCompu ? "lista-buscar-compu" : "grid grid-cols-1 gap-3 md:grid-cols-2"}
        onMouseLeave={esCompu ? () => resaltado.poner(null, false) : undefined}
        onBlurCapture={
          esCompu
            ? (e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) resaltado.poner(null, false);
              }
            : undefined
        }
      >
        {sortedShifts.map((shift) => {
          const clave = claveDeLugar(shift);
          const enviada = postulados[clave];
          const applicationId = enviada?.id;
          return (
          <div
            key={shift.id}
            data-turno-id={shift.id}
            data-destacado={shift.id === destacadoId ? "" : undefined}
            onMouseEnter={esCompu ? () => resaltarFila(shift.id) : undefined}
            onFocusCapture={esCompu ? () => resaltarFila(shift.id) : undefined}
            className="fila-buscar-celda"
          >
            <OportunidadFila
              shift={shift}
              distanceKm={distanceOf(shift, origin)}
              destacado={shift.id === destacadoId}
              postulado={
                enviada && {
                  retirando: retirando === clave,
                  onRetirar: applicationId ? () => void retirar(clave, applicationId) : undefined,
                }
              }
              compu={esCompu}
              applying={decidingId === shift.id}
              onApply={() => handleDecide(shift, "like")}
              onPass={() => handleDecide(shift, "pass")}
            />
          </div>
          );
        })}
      </div>
    </>
  );
  const listaOEstado = loading ? (
    <div className={esCompu ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 gap-3 md:grid-cols-2"}>
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className={`${esCompu ? "h-[124px]" : "h-[156px]"} w-full rounded-[18px]`} />
      ))}
    </div>
  ) : error ? (
    <ErrorState onRetry={() => load()} />
  ) : sinResultadosPorChips ? (
    <SinResultadosPorFiltro onQuitar={quitarChips} />
  ) : sortedShifts.length === 0 ? (
    <EmptyState
      icon={<EmptyFeedIllustration color="var(--color-primary)" />}
      title={urgentOnly ? "No hay turnos urgentes ahora" : "No hay turnos en este rubro"}
      {...(urgentOnly
        ? {
            subtitle: "Hay turnos que no son urgentes: mirá el resto.",
            primaryAction: { label: "Ver todos los turnos", onClick: () => setUrgentOnly(false), liso: true },
          }
        : { queHacer: "Probá con otra categoría o volvé más tarde." })}
    />
  ) : (
    filas
  );

  // ADR-0033 (2026-12-08, maqueta `compu-tarjetas/buscar-trabajador.html`; decisión
  // de Julieta: en la compu `/buscar` y `/map` son una sola pantalla). Desde `lg`
  // es el lienzo con el encabezado arriba y dos tarjetas (4 + 8 columnas) que
  // llenan el alto: a la izquierda los filtros con la lista, a la derecha el
  // mapa. Es todo lo que hacía `/map` en la compu (los chips de día, «Paga más»,
  // la sincronía lista y pines, «Estoy acá») más lo de `/buscar` (el puesto, las
  // acciones de cada turno). Celular y tablet, abajo, como siempre.
  if (esCompu) {
    return (
      <div className="estilo-suave mapa-pantalla bajo-barra-hoja buscar-compu buscar-trabajador-compu lienzo-compu grid h-[calc(100dvh-var(--chrome-top))] grid-cols-12 grid-rows-[auto_minmax(0,1fr)] overflow-hidden">
        <div className="app-cielo cielo-limpio cielo-compu cielo-compu-solo col-span-12 mb-5!">
          <h1 className="titulo-pantalla encabezado-compu-titulo break-words">Buscar turnos</h1>
          <div>
            <LocationBar
              current={here}
              profileCity={profile?.city ?? null}
              onChange={setHere}
              disponibleHasta={disponible.active ? disponible.until : null}
              cantidad={loading || error ? null : sortedShifts.length}
            />
          </div>
        </div>
        <div className="buscar-tarjeta-compu tarjeta-compu col-span-5 min-[1440px]:col-span-4 flex min-h-0 flex-col overflow-hidden">
          <div className="buscar-filtros-compu shrink-0 min-w-0">
            <div className="buscar-chips flex flex-wrap items-center gap-2">
              {selectPuesto}
              {chipUrgentes}
              {chipMejoresPagos}
            </div>
            {!loading && shifts.length > 0 && (
              <FiltrosMapaChips variante="panel" filtros={filtrosMapa} onChange={setFiltrosMapa} />
            )}
          </div>
          <div data-testid="buscar-lista" className="buscar-lista-compu min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {listaOEstado}
          </div>
          {dialogo}
        </div>
        <div className="buscar-mapa tarjeta-compu tarjeta-compu-mapa relative col-span-7 min-[1440px]:col-span-8 min-h-0 overflow-hidden">
          <MapaLateral shifts={sortedShifts} vista={vista} store={resaltado} onSelect={elegirEnMapa} />
        </div>
      </div>
    );
  }

  return (
    <div className="estilo-suave mapa-pantalla mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col md:min-h-[calc(100dvh-var(--chrome-top))] md:max-w-5xl md:px-4 md:pt-4">
      <div className="flex flex-1 flex-col">
        {/* El cielo corto: el título y la frase. Los rubros van en la hoja. La
            hoja sube 28 px encima. */}
        <div className="app-cielo cielo-limpio shrink-0 px-4 pb-10 pt-5 md:rounded-t-[28px] md:px-6 md:pt-6">
          <NubesCielo nubes={[{ forma: "a", ancho: 250, pos: { right: -100, top: -66 } }]} />
          {/* El título y, a su lado, el conmutador Lista / Mapa. */}
          <div className="flex items-start justify-between gap-3">
            <h1 className="titulo-pantalla min-w-0 break-words">Buscar turnos</h1>
            <ListaMapa actual="lista" className="shrink-0" />
          </div>
          <p className="mt-1 text-sm">Todos los turnos abiertos, también los que no son de tu puesto.</p>
        </div>

        <div className="hoja -mt-7 flex-1 shrink-0 px-4 pb-8 pt-5 md:px-6">
          <div className="buscar-filtros min-w-0">
            {/* Accesos por rubro: una tecla suave con el ícono y el nombre corto
                de cada rubro. Tocar una filtra; tocarla de nuevo la suelta (no
                hay «Todos»). Un carril que se desliza en el celular; en la
                tablet, donde no hay cómo deslizarlo, bajan de renglón. */}
            <div
              role="group"
              aria-label="Rubro"
              data-testid="buscar-rubros"
              className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto scroll-px-4 px-4 pb-3 pt-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
            >
              {WORKER_SKILLS.map((sk) => {
                const { Icon } = SKILL_ACCENT[sk];
                const elegido = skill === sk;
                return (
                  <button
                    key={sk}
                    type="button"
                    aria-pressed={elegido}
                    aria-label={SKILL_LABELS[sk]}
                    onClick={() => setSkill(elegido ? "" : sk)}
                    className="tecla-rubro"
                  >
                    <span aria-hidden className="tecla-rubro-icono">
                      <Icon size={22} />
                    </span>
                    <span aria-hidden className="tecla-rubro-nombre">
                      {NOMBRE_CORTO[sk]}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="buscar-chips no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1 md:-mx-6 md:px-6">
              {chipUrgentes}
              {chipMejoresPagos}
            </div>
          </div>

          <div className="min-w-0">
            <div className="mt-4">{listaOEstado}</div>
          </div>
          {dialogo}
        </div>
      </div>
    </div>
  );
}
