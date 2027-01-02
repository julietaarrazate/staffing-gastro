"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { getErrorMessage, isPlanLimitError } from "@/lib/errors";
import { soltarBorradorTurnoDe } from "@/lib/borrador-turno";
import { faltaPerfilTras400 } from "@/lib/perfil-faltante";
import { bienvenidaHref } from "@/lib/safe-next";
import { useRequireAuth } from "@/lib/use-require-auth";
import { useIdempotencyKeys } from "@/lib/idempotency";
import { TAP_SETTLE_MS, useTapGuard } from "@/lib/use-tap-guard";
import { useLiveRefresh } from "@/lib/live-refresh";
import { eventoEnVista, eventosDelPanel, type EventoDelPanel } from "@/lib/eventos-del-panel";
import EventoPanel from "@/components/employer/EventoPanel";
import CanceladosPanel from "@/components/employer/CanceladosPanel";
import { SIN_TURNOS, conCarga, type TurnosDelPanel } from "@/lib/historial-del-panel";
import { useHistorialDelPanel } from "@/lib/use-historial-del-panel";
import {
  cancelConfirmCopy,
  cancelEventConfirmCopy,
  isCancellable,
  porQueNoSeCancela,
  withFreshState,
} from "@/lib/cancelar-turno";
import { cobroParaElComercio } from "@/lib/cobro";
import { canceladoTrasLaLlegada, faltaPagarLoTrabajado } from "@/lib/plazos-turno";
import { llegadaEnRevision } from "@/lib/llegada-avisada";
import { firstNameOf } from "@/lib/shift-next-step";
import {
  FAMILY_ORDER,
  diaParaFamilia,
  familyOf,
  estaSemana,
  ordenMasAdelante,
  paraAtender,
  proximoTurno,
  ultimoTurno,
  resumenPanel,
  tituloDelDia,
  turnosEnLaVista,
  vaAlRenglonDeCancelados,
  type Family,
} from "@/lib/panel-comercio";
import { claveDeVista, claveDiaArgentina, diaEnPalabras, semanaArgentina, semanasHasta, turnosPorDia } from "@/lib/semana";
import { useNow } from "@/lib/use-now";
import { formatPayCompact } from "@/lib/pay";
import { formatShiftStartPhrase, formatShiftTime } from "@/lib/datetime";
import { SKILL_LABELS, STATUS_LABELS, Shift, type MyReview, type WorkerSkill } from "@/lib/types";
import SemanaTira from "@/components/SemanaTira";
import MasAdelante, { type FilaFutura } from "@/components/MasAdelante";
import { CLASE_TONO, TONO_ESTADO } from "@/components/worker/TurnoSuave";
import TurnoPanel from "@/components/employer/TurnoPanel";
import CieloPanel from "@/components/employer/CieloPanel";
import HistorialEnCamino from "@/components/employer/HistorialEnCamino";
import DejarDeEsperar from "@/components/employer/DejarDeEsperar";
import { medirCubiertos } from "@/lib/invitaciones";
import PanelCompu from "@/components/employer/PanelCompu";
import RepetirTurno, { useHayBorradorTurno } from "@/components/employer/RepetirTurno";
import { useEsCompu } from "@/lib/use-es-compu";
import TarjetaSemana from "@/components/employer/TarjetaSemana";
import ShiftActions, { palabraDeListo } from "@/components/ShiftActions";
import AIAssistantBar from "@/components/AIAssistantBar";
import PerfilFaltanteCard from "@/components/PerfilFaltanteCard";
import ReviewBox from "@/components/ReviewBox";
import { plazoCerrado } from "@/lib/resenas";
import CobroEnElTurno from "@/components/CobroEnElTurno";
import PlanLimitModal from "@/components/subscription/PlanLimitModal";
import ShiftPublishedNextSteps from "@/components/ShiftPublishedNextSteps";
import { payView } from "@/lib/pay";
import { noShowConfirmCopy } from "@/lib/turno-reofrecido";
import dynamic from "next/dynamic";
import type { TourStep } from "@/components/GuidedTour";
import { useTourPendiente } from "@/lib/use-tour-pendiente";
import { medir } from "@/lib/analitica";
import { CalendarIcon, CalendarPlusIcon, HeartIcon, PlusIcon } from "@/components/icons";
import Link from "next/link";
import { Button, CardSkeletons, DibujoAlmanaque, ErrorBanner, Modal, Skeleton, useToast } from "@/components/ui";

// Recorrido de una sola vez: se baja sólo si hay algo que mostrar.
const GuidedTour = dynamic(() => import("@/components/GuidedTour"), { ssr: false });

/**
 * Los grupos de la lista, por estado (ya no hay pestañas: un enlace
 * `/shifts?tab=buscando`, del asistente, baja hasta el grupo). Los vacíos no
 * se muestran.
 */
const GRUPOS: Family[] = FAMILY_ORDER;
function esGrupo(value: string | null): value is Family {
  return value !== null && (GRUPOS as string[]).includes(value);
}

const TITULO_GRUPO: Record<Family, string> = {
  borrador: "Borradores",
  buscando: "Buscando personal",
  en_marcha: "En marcha",
  terminado: "Terminados",
  // Acá sólo queda el cancelado al que falta pagarle lo trabajado (o con un
  // problema abierto); el resto va al renglón «Cancelados» (`CanceladosPanel`).
  cancelado: "Falta pagar",
};

/** Pedido de Julieta: el comercio no tenía nada parecido al mini-tour que ya
 * ve el trabajador al aterrizar en el feed por primera vez ("el onboarding
 * comercio no tiene los popups que te ayudan a conocer la app como en
 * empleado"). Mismo componente (`GuidedTour`), apuntando a lo mínimo para
 * entender el panel: cómo publicar, la semana que se toca (si ya hay turnos) y
 * dónde buscar candidatos directo. */
const EMPLOYER_PANEL_TOUR: TourStep[] = [
  {
    target: '[data-tour="shifts-publish"]',
    title: "Publicá tu primer turno",
    body: "Contanos el puesto, el horario y el pago. Te recomendamos los mejores candidatos disponibles cerca tuyo.",
  },
  {
    target: '[data-tour="shifts-tira"]',
    title: "Tu semana, día por día",
    body: "Tocá un día para ver sólo sus turnos, o pasá de semana con las flechas. Abajo, agrupados por estado.",
  },
  {
    target: '[data-tour="nav-search"]',
    title: "También podés buscar vos",
    body: "Si no querés esperar postulaciones, buscá candidatos disponibles directo desde acá.",
  },
];

/** El primer día: qué va a pasar, en tres pasos (maqueta `C-Panel-vacio`). */
const PRIMER_DIA = [
  { titulo: "Cantás el pedido", detalle: "Puesto, horario y cuánto pagás. Lleva un minuto." },
  {
    titulo: "Les avisamos a quienes están cerca",
    detalle: "Acá vas viendo quién se postula y cómo le fue antes.",
  },
  {
    titulo: "Elegís y te contestan «¡oído!»",
    detalle: "Se escriben por el chat y ves cuando sale para tu local.",
  },
];

/** Cuánto espera el botón que dice lo hecho a que llegue la lista nueva. */
const ESPERA_LISTA_MS = 2500;

type Action = "publish" | "cancel" | "unassign" | "checkOut" | "finish" | "markPaid" | "noShow";

const ACTION_PATH: Record<Action, string> = {
  publish: "publish",
  cancel: "cancel",
  unassign: "unassign",
  checkOut: "company-check-out",
  finish: "finish",
  markPaid: "mark-paid",
  noShow: "no-show",
};

// Tope del pedido de la lista: sin él, un servidor que no contesta deja la
// pantalla esperando para siempre. Largo a propósito: el servidor puede estar
// despertándose.
const TOPE_LISTA_MS = 30_000;
// Cuánto espera un botón a que la lista se ponga al día después de su acción.
const ESPERA_LISTA_TRAS_ACCION_MS = 4_000;

export default function MyShiftsPage() {
  // useSearchParams exige un boundary de Suspense en build estático.
  return (
    <Suspense fallback={null}>
      <MyShiftsPanel />
    </Suspense>
  );
}

/** Cuánto se espera la relectura del turno al abrir «¿Cancelar este turno?». */
const CANCEL_RECHECK_TIMEOUT_MS = 5_000;

/** Cada cuánto se refresca el panel mientras alguien puede venir en camino. */
const EN_ROUTE_REFRESH_MS = 30_000;
const HOUR_MS = 60 * 60 * 1000;

/**
 * ¿Puede este turno tener a alguien viajando ahora? Confirmado y dentro de la
 * ventana del "va en camino": desde 2h antes del inicio (`EN_ROUTE_WINDOW` del
 * backend) hasta 2h después, cuando el no-show automático ya lo resolvió.
 * Se evalúa en cada tick, no al renderizar: un turno de esta noche entra en la
 * ventana sin que la lista cambie.
 */
function mayBeOnTheWay(shift: Shift, now: number): boolean {
  if (shift.status !== "confirmado" && shift.status !== "en_camino") return false;
  if (shift.en_route_at != null) return true;
  const start = new Date(shift.start_at).getTime();
  return now >= start - 2 * HOUR_MS && now <= start + 2 * HOUR_MS;
}

/**
 * El vacío del Panel («Nada en esta semana», «Nada el martes 17»). En el
 * celular, el dibujo arriba y el título centrados; en tablet, compacto (el
 * dibujo al lado de la frase); desde `lg` (ADR-0032, revisión del 2026-11-30)
 * compuesto: centrado en su columna, con aire arriba y abajo, el dibujo
 * grande, el título, una frase de 68ch como mucho y las acciones (`children`).
 */
function VacioPanel({
  testId,
  role,
  titulo,
  frase,
  fraseTestId,
  children,
}: {
  testId: string;
  role?: "status";
  titulo: string;
  frase?: string | null;
  fraseTestId?: string;
  children?: React.ReactNode;
}) {
  return (
    <div data-testid={testId} role={role} className="vacio-semana vacio-semana-compu vacio-compuesto">
      <DibujoAlmanaque />
      <div className="min-w-0">
        <p className="vacio-titulo text-body font-semibold text-ink">{titulo}</p>
        {frase && (
          <p className="mt-1 hidden max-w-[68ch] text-sm text-ink-soft md:block" data-testid={fraseTestId}>
            {frase}
          </p>
        )}
        {children}
      </div>
    </div>
  );
}

function MyShiftsPanel() {
  const { token, user } = useRequireAuth({ roles: ["employer"] });
  // La compu (ADR-0033, desde `lg`): otra composición, la misma lógica.
  const esCompu = useEsCompu();
  // Con un turno a medio cargar, «Repetir» lo borraría: se ofrece seguirlo.
  const borrador = useHayBorradorTurno(user?.id ?? null);
  const router = useRouter();
  const firstName = user?.full_name?.split(" ")[0];
  const toast = useToast();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  // Los activos llegan todos juntos; del historial, sólo lo más nuevo, y lo
  // anterior al ir a esa semana (`useHistorialDelPanel`).
  const [turnos, setTurnos] = useState<TurnosDelPanel>(SIN_TURNOS);
  const shifts = turnos.shifts;
  const cambiarTurno = useCallback((id: string, cambio: (s: Shift) => Shift) => {
    setTurnos((antes) => ({ ...antes, shifts: antes.shifts.map((s) => (s.id === id ? cambio(s) : s)) }));
  }, []);
  // La tira de días del cielo (`SemanaTira`, la misma de Mis turnos): qué
  // semana se ve (0 = la de hoy, en pasos de semanas) y, si se tocó uno, el
  // día (clave "YYYY-MM-DD" de Argentina). Sin día, la lista es la semana.
  const nowMs = useNow(30_000);
  const now = useMemo(() => new Date(nowMs), [nowMs]);
  const [semanaOffset, setSemanaOffset] = useState(0);
  const [diaElegido, setDiaElegido] = useState<string | null>(null);
  // Un enlace `/shifts?tab=buscando` (el asistente de IA, consultar_turnos)
  // baja hasta ese grupo: se guarda cuál hasta que la lista está dibujada.
  const [grupoPendiente, setGrupoPendiente] = useState<Family | null>(null);
  const grupoParam = searchParams.get("tab") ?? searchParams.get("familia");
  const grupoHandledRef = useRef<string | null>(null);
  // El turno del que habla un aviso (`/shifts?turno=<id>`).
  const turnoParam = searchParams.get("turno");
  const turnoHandledRef = useRef<string | null>(null);
  const [resaltado, setResaltado] = useState<string | null>(null);
  // Lo que está abierto: los eventos, sus puestos («evento:puesto») y el
  // renglón de los cancelados. Todo nace cerrado; un enlace abre lo suyo.
  const [eventosAbiertos, setEventosAbiertos] = useState<Record<string, boolean>>({});
  const [puestosAbiertos, setPuestosAbiertos] = useState<Record<string, boolean>>({});
  const [enfocado, setEnfocado] = useState<string | null>(null);
  const [canceladosAbiertos, setCanceladosAbiertos] = useState(false);
  const [canceladoAbierto, setCanceladoAbierto] = useState<string | null>(null);
  const cerrarCancelados = () => {
    setCanceladosAbiertos(false);
    setCanceladoAbierto(null);
  };
  const [error, setError] = useState<string | null>(null);
  // La cuenta del comercio todavía no tiene perfil (se cortó la bienvenida):
  // en vez del error del backend, el cartel que lleva a completarlo.
  const [sinPerfil, setSinPerfil] = useState(false);
  const tourPendiente = useTourPendiente("staffya_tour_employer_panel");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  // Lo que se acaba de hacer («Salida anotada»): el botón de ese turno lo dice
  // mientras la lista se asienta (la guarda), y recién después ofrece lo que sigue.
  const [hecho, setHecho] = useState<{ id: string; palabra: string } | null>(null);
  const relojHecho = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(relojHecho.current), []);
  const contestar = useCallback((id: string, accion: string) => {
    const palabra = palabraDeListo(accion);
    if (!palabra) return;
    clearTimeout(relojHecho.current);
    setHecho({ id, palabra });
    relojHecho.current = setTimeout(() => setHecho(null), ESPERA_LISTA_MS);
  }, []);
  // La palabra se dice apenas contesta el servidor (si esperara a la lista, con el
  // servidor lento se vería antes la acción que sigue) y se va cuando la lista ya
  // se releyó o, si tarda, a los `ESPERA_LISTA_MS`: lo que sigue no espera más.
  const soltarRespuesta = useCallback(() => {
    clearTimeout(relojHecho.current);
    relojHecho.current = setTimeout(() => setHecho(null), TAP_SETTLE_MS);
  }, []);
  const [planLimitMessage, setPlanLimitMessage] = useState<string | null>(null);
  const { keyFor, clear: clearIdempotencyKey, clearSiTermino } = useIdempotencyKeys();
  // Guarda contra el toque de más (ver `lib/use-tap-guard.ts`): el botón
  // principal de cada tarjeta está siempre en el mismo lugar y cambia de
  // acción con el estado. Un segundo toque después de «Cerrar turno» no
  // tiene que alcanzar a «Marcar como pagado» ni al «Cerrar turno» del turno
  // que subió a ese lugar.
  const tapGuard = useTapGuard();
  const [confirmNoShowId, setConfirmNoShowId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  // Mientras se relee el turno al abrir el diálogo de cancelar (`askCancel`).
  const [cancelChecking, setCancelChecking] = useState(false);
  const cancelCheckRef = useRef(0);
  const [confirmMarkPaidId, setConfirmMarkPaidId] = useState<string | null>(null);
  // «Elegir a otra persona» (ADR-0053): no esperar más a quien no confirmó.
  const [confirmUnassignId, setConfirmUnassignId] = useState<string | null>(null);
  // U084: cancelar un evento entero. Mientras se relee el panel al abrir el
  // diálogo (`askCancelEvent`), el texto queda en espera.
  const [confirmEventId, setConfirmEventId] = useState<string | null>(null);
  const [eventChecking, setEventChecking] = useState(false);
  // Pantalla "esto es lo que sigue" (Fix 2, docs/planning/PULIDO_ROADMAP.md): guarda
  // el id del turno que se acaba de publicar DESDE ESTE PANEL (borrador →
  // publicado). Reemplaza el cartel de una sola vez ("ya estás buscando
  // personal...", launch-gate #88): esta versión es más rica y se muestra
  // cada vez que se publica, no sólo la primera vez (ver
  // `ShiftPublishedNextSteps` para la justificación completa).
  const [justPublishedId, setJustPublishedId] = useState<string | null>(null);
  // Cómo quedó al publicarlo: de acá sale a cuánta gente se le avisó.
  const [publicado, setPublicado] = useState<Shift | null>(null);

  const latestLoad = useRef(0);
  // `silent`: el refresco de fondo del "va en camino" no vuelve a mostrar el
  // esqueleto de carga ni pisa la lista con un error pasajero de red.
  const load = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!token) return;
    // Último pedido gana: una respuesta vieja (una carga normal, o la de
    // `act()`, cruzada con una silenciosa) no pisa a la más nueva.
    const mine = ++latestLoad.current;
    if (!silent) setLoading(true);
    try {
      const data = await api.get<Shift[]>("/shifts/me", token, TOPE_LISTA_MS);
      if (mine !== latestLoad.current) return;
      setTurnos((antes) => conCarga(antes, data));
      setError(null);
      setSinPerfil(false);
    } catch (err) {
      // Un 400 puede ser «todavía no creaste tu comercio»: se confirma con el
      // perfil antes de decirlo.
      const sin = mine === latestLoad.current && (await faltaPerfilTras400(err, token, "employer"));
      if (mine !== latestLoad.current) return;
      if (sin) {
        setSinPerfil(true);
        setError(null);
      } else if (!silent) {
        setError(getErrorMessage(err, "Error al cargar tus turnos"));
      }
    } finally {
      // El último pedido siempre baja el esqueleto (si uno normal quedó
      // pisado por uno silencioso, nadie más lo bajaría).
      if (mine === latestLoad.current) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  // Después de una acción cuya respuesta ya cambió la fila («Cerrar turno»,
  // «Ya llegó» y las demás de `run`): a la lista se la espera un rato corto y
  // nada más. Si tarda, sigue llegando
  // de fondo y los otros botones no quedan apagados sin motivo (auditoría
  // antes de la beta, A5).
  const listaAlDia = useCallback(
    () =>
      Promise.race([
        load({ silent: true }),
        new Promise<void>((listo) => setTimeout(listo, ESPERA_LISTA_TRAS_ACCION_MS)),
      ]),
    [load],
  );

  // "Va en camino": mientras algún turno pueda tener a alguien viajando, el
  // panel se refresca solo — si no, el mapa es una foto y el comercio tiene
  // que recargar para ver si se movió. Sólo en ese caso: un panel sin turnos
  // por empezar no le pega al backend (la base es Neon con cuota: cada
  // request la despierta). Y sólo con la pestaña a la vista; al volver a
  // ella, refresca de una.
  const shiftsRef = useRef(shifts);
  useEffect(() => {
    shiftsRef.current = shifts;
  }, [shifts]);
  const hasConfirmed = shifts.some(
    (s) => s.status === "confirmado" || s.status === "en_camino"
  );
  useEffect(() => {
    if (!hasConfirmed) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (shiftsRef.current.some((s) => mayBeOnTheWay(s, now))) void load({ silent: true });
    };
    const timer = setInterval(refresh, EN_ROUTE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [hasConfirmed, load]);

  // Al día con los avisos (G1, U013): el trabajador confirma, se baja o llega y
  // el panel pasa solo, sin recargar. Al volver a la pestaña también (eso lo
  // resuelve el hook; antes lo hacía acá el listener de `visibilitychange`).
  // En pausa mientras hay un diálogo abierto o una acción en curso: la lista no
  // se mueve debajo de lo que la persona está decidiendo.
  // También en pausa mientras corre una carga normal (la primera, o la de
  // `act()`): una silenciosa la pisaría por la guarda de «último pedido gana» y,
  // si fallara, sin avisar, la pantalla quedaría sin su error ni «Reintentar».
  useLiveRefresh(load, {
    paused:
      loading ||
      busy !== null ||
      tapGuard.locked ||
      confirmNoShowId !== null ||
      confirmCancelId !== null ||
      confirmMarkPaidId !== null ||
      confirmUnassignId !== null ||
      confirmEventId !== null ||
      planLimitMessage !== null ||
      justPublishedId !== null,
  });

  // Helper único para las acciones de estado del turno: registra qué tarjeta
  // está ocupada (para el indicador de carga), atrapa errores del POST (antes
  // se dejaban sin manejar) y refresca la lista al terminar: la fila cambia en
  // su lugar con lo que respondió el servidor, y el resto se relee sin borrar
  // lo que se está viendo. Pasa por la guarda: no arranca si hay otra acción en
  // curso, y cuando termina y la lista se redibuja deja un instante en el que
  // ninguna otra arranca.
  async function run(id: string, action: Action) {
    if (!token) return;
    const key = `${id}:${action}`;
    await tapGuard.run(async () => {
      setBusy(key);
      try {
        // Idempotencia (product/IDEMPOTENCIA_SPEC.md): mismo intento = misma
        // key mientras no haya terminado bien. La guarda frena el toque de
        // más del lado del cliente; este header cubre el reintento de red
        // del lado del servidor.
        const actualizado = await api.post<Shift>(
          `/shifts/${id}/${ACTION_PATH[action]}`,
          undefined,
          token,
          undefined,
          keyFor(key),
        );
        clearIdempotencyKey(key);
        // Si «Publicar turno» había dejado en esta pestaña un borrador atado a
        // este turno (el del tope del plan, o uno que falló al publicar), ya
        // no vale: el turno cambió acá.
        soltarBorradorTurnoDe(id);
        if (action === "publish") medir("turno_publicado", { origen: "borrador" });
        if (action === "unassign") {
          // A elegir de nuevo. El panel se vuelve a pedir al volver.
          router.push(`/shifts/${id}/candidates`);
          return;
        }
        cambiarTurno(id, (s) => withFreshState(s, actualizado));
        contestar(id, action);
        await listaAlDia();
        if (action === "publish") {
          setPublicado(actualizado);
          setJustPublishedId(id);
        }
      } catch (err) {
        clearSiTermino(key, err);
        if (action === "publish" && isPlanLimitError(err)) {
          setPlanLimitMessage(getErrorMessage(err));
        } else {
          toast(getErrorMessage(err, "No se pudo completar la acción"), "error");
        }
        // También al fallar: el turno pudo cambiar (el trabajador se bajó, ya
        // estaba cancelado) y la pantalla no puede seguir ofreciendo el
        // botón. Silenciosa: sin esqueleto, y si falla no pisa el aviso. Acá
        // se espera a la lista entera (con su tope): la fila no tiene nada
        // nuevo del servidor y soltar los botones antes los dejaría sobre un
        // turno que ya no está así.
        await load({ silent: true });
      } finally {
        setBusy(null);
        soltarRespuesta();
      }
    });
  }

  /** «Ya llegó»: el comercio marca la llegada de quien no la marcó
   *  (puntualidad real, ADR-0008 act. 2026-11-26). */
  async function yaLlego(id: string, aHorario: boolean) {
    if (!token) return;
    const key = `${id}:yaLlego`;
    await tapGuard.run(async () => {
      setBusy(key);
      try {
        const actualizado = await api.post<Shift>(`/shifts/${id}/company-check-in`, { on_time: aHorario }, token);
        cambiarTurno(id, (s) => withFreshState(s, actualizado));
        contestar(id, "yaLlego");
        await listaAlDia();
      } catch (err) {
        toast(getErrorMessage(err, "No se pudo marcar la llegada"), "error");
        // Sin respuesta que aplicar a la fila: se espera a la lista entera.
        await load({ silent: true });
      } finally {
        setBusy(null);
        soltarRespuesta();
      }
    });
  }

  /** Llegada avisada sin ubicación (ADR-0061): la persona avisó que llegó y
   *  su teléfono no pudo ubicarse. «Sí, llegó» deja la llegada con la hora del
   *  aviso; «Todavía no llegó» lo borra, sin contarle nada a nadie, salvo que
   *  ya no quede tiempo antes de la ausencia automática: ahí el aviso queda y
   *  decide el equipo de Oído. */
  async function responderLlegada(id: string, llego: boolean) {
    if (!token) return;
    const accion = llego ? "siLlego" : "noLlego";
    await tapGuard.run(async () => {
      setBusy(`${id}:${accion}`);
      try {
        const actualizado = await api.post<Shift>(
          `/shifts/${id}/${llego ? "confirm-arrival" : "decline-arrival"}`,
          undefined,
          token,
        );
        cambiarTurno(id, (s) => withFreshState(s, actualizado));
        if (llego) contestar(id, accion);
        else if (llegadaEnRevision(actualizado)) toast("Anotado. Lo revisa el equipo de Oído.", "success");
        else toast("Listo: le avisamos que todavía no la viste llegar. Tiene 30 minutos para marcar la llegada.", "success");
        await listaAlDia();
      } catch (err) {
        toast(getErrorMessage(err, "No se pudo registrar tu respuesta"), "error");
        // Sin respuesta que aplicar a la fila: se espera a la lista entera.
        await load({ silent: true });
      } finally {
        setBusy(null);
        soltarRespuesta();
      }
    });
  }

  async function confirmNoShow(id: string) {
    setConfirmNoShowId(null);
    await run(id, "noShow");
  }

  // «¿Cancelar este turno?» dice a quién se le avisa y si suma una
  // cancelación tardía, y eso depende del estado del turno AHORA, no del que
  // tenía cuando se cargó el panel: con la lista vieja, un turno que el
  // trabajador confirmó hace un minuto se cancelaba sin el aviso (y sumaba la
  // tardía), y uno del que se bajó prometía una tardía que no iba a existir.
  // Al abrir se relee ese turno; hasta que llega, el texto queda en espera y
  // el «Sí» apagado, así no se ve un texto que después cambia por otro.
  //
  // Si la relectura falla (sin red, backend dormido), se muestra el texto del
  // estado que el panel conoce y decide el servidor, como antes: no se
  // inventa un aviso de «puede sumarte…».
  // «¿Llegó a horario?» respondido con la reseña (ADR-0047): la tarjeta deja
  // de preguntarlo sin recargar la lista.
  function llegadaRespondida(fresh: Shift) {
    cambiarTurno(fresh.id, (s) => ({
      ...s,
      arrival_on_time_at_close: fresh.arrival_on_time_at_close,
      asks_arrival_at_close: fresh.asks_arrival_at_close,
    }));
  }

  // La fila no vuelve a preguntar si se va de la semana y se vuelve.
  function calificado(id: string, my_review: MyReview) {
    cambiarTurno(id, (s) => ({ ...s, my_review }));
  }

  async function askCancel(id: string) {
    setConfirmCancelId(id);
    if (!token) return;
    const check = ++cancelCheckRef.current;
    setCancelChecking(true);
    try {
      const fresh = await api.get<Shift>(`/shifts/${id}`, token, CANCEL_RECHECK_TIMEOUT_MS);
      // El diálogo se cerró (o se abrió otro) mientras llegaba: no se toca nada.
      if (cancelCheckRef.current !== check) return;
      cambiarTurno(id, (s) => withFreshState(s, fresh));
      if (!isCancellable(fresh)) {
        // Terminó, se canceló o quedó sin cubrir mientras el panel estaba
        // abierto: la tarjeta ya muestra el estado nuevo.
        setConfirmCancelId(null);
        toast(porQueNoSeCancela(fresh), "info");
      }
    } catch {
      // Sin dato fresco: vale el estado conocido (ver arriba).
    } finally {
      if (cancelCheckRef.current === check) setCancelChecking(false);
    }
  }

  function closeCancel() {
    cancelCheckRef.current += 1;
    setCancelChecking(false);
    setConfirmCancelId(null);
  }

  async function confirmCancel(id: string) {
    closeCancel();
    // Cancelado desde un renglón del evento: el renglón se cierra, para que no
    // queden bajo el dedo las acciones de otro turno.
    const s = shifts.find((t) => t.id === id);
    if (s?.event_id && absorbidos.has(id)) {
      setPuestosAbiertos((a) => ({ ...a, [`${s.event_id}:${s.position}`]: false }));
      setEnfocado(null);
    }
    await run(id, "cancel");
  }

  // Cancelar un evento entero (U084): mismas reglas que cada puesto, y el
  // texto dice cuántos puestos se cancelan y cuántas tardías suma. Igual que
  // `askCancel`, al abrir se relee el panel para que ese texto sea el de ahora.
  async function askCancelEvent(eventId: string) {
    // Abrir pasa por la guarda (como «Marcar como pagado»): el segundo toque
    // de un doble toque no confirma. La relectura va afuera, para que la
    // guarda no siga trabada mientras llega.
    const opened = await tapGuard.run(() => setConfirmEventId(eventId));
    if (!opened) return;
    setEventChecking(true);
    try {
      await load({ silent: true });
    } finally {
      setEventChecking(false);
    }
  }

  async function confirmCancelEvent(eventId: string) {
    if (!token) return;
    const key = `${eventId}:cancel-event`;
    await tapGuard.run(async () => {
      setConfirmEventId(null);
      setBusy(key);
      try {
        await api.post(`/shifts/events/${eventId}/cancel`, undefined, token, undefined, keyFor(key));
        clearIdempotencyKey(key);
        toast("Cancelaste el evento.", "success");
      } catch (err) {
        toast(getErrorMessage(err, "No se pudo cancelar el evento"), "error");
      } finally {
        // También al fallar: algún puesto pudo haber cambiado. Acá sí se espera
        // a la lista entera (con su tope): cancelar un evento no devuelve los
        // puestos, y soltar los botones antes los dejaría prendidos sobre
        // filas que ya no valen.
        await load({ silent: true });
        setBusy(null);
      }
    });
  }

  // «Marcar como pagado» no se puede deshacer y le avisa al trabajador que
  // cobró: primero se pregunta. Abrir el diálogo también pasa por la guarda,
  // así el toque que cae justo después de «Cerrar turno» no lo abre, y el
  // segundo toque de un doble toque no lo confirma ni lo cierra (durante ese
  // instante el «Sí» está deshabilitado y tocar afuera no hace nada).
  function askMarkPaid(id: string) {
    void tapGuard.run(() => setConfirmMarkPaidId(id));
  }

  async function confirmMarkPaid(id: string) {
    setConfirmMarkPaidId(null);
    await run(id, "markPaid");
  }

  async function confirmUnassign(id: string) {
    setConfirmUnassignId(null);
    await run(id, "unassign");
  }

  // La semana que se ve y, adentro, el día elegido (uno que ya no está en la
  // semana —pasó la medianoche del domingo con la pantalla abierta— se da por
  // soltado). Todo en el día de Argentina.
  const semana = semanaArgentina(now, semanaOffset);
  const dia = diaElegido && semana.some((d) => d.clave === diaElegido) ? diaElegido : null;
  const vistos = turnosEnLaVista(shifts, semana, dia, now);
  // Los eventos van como una tarjeta (`EventoPanel`) que representa a sus
  // puestos que siguen buscando: esos no se repiten en la lista.
  const eventos = useMemo(() => eventosDelPanel(shifts, now), [shifts, now]);
  const enLaSemana = new Set(semana.map((d) => d.clave));
  const diasEnVista = new Set(dia ? [dia] : enLaSemana);
  const eventosEnVista = eventos.filter((e) => eventoEnVista(e, diasEnVista));
  const absorbidos = new Set(eventos.flatMap((e) => [...e.absorbidos]));
  // Los cancelados que ya no piden nada van a su renglón, al final.
  const cancelados = vistos
    .filter((s) => vaAlRenglonDeCancelados(s, nowMs))
    .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
  const tarjetas = vistos.filter((s) => !absorbidos.has(s.id) && !vaAlRenglonDeCancelados(s, nowMs));
  // Agrupa por familia lo que se ve; la lista y los títulos leen de acá.
  const families = (() => {
    const grouped: Record<Family, Shift[]> = {
      borrador: [],
      buscando: [],
      en_marcha: [],
      terminado: [],
      cancelado: [],
    };
    for (const shift of tarjetas) grouped[familyOf(shift.status)].push(shift);
    return grouped;
  })();
  const claveInicio = semana[0].clave;
  const claveFin = semana[6].clave;
  // La lista está cargada y es de fiar.
  const cargado = !loading && !error && !sinPerfil;
  const historial = useHistorialDelPanel({ token, listo: cargado, turnos, setTurnos, inicioDeSemana: claveInicio });
  const hayAntes = turnos.desde !== null || shifts.some((s) => claveDeVista(s, now) < claveInicio);
  const conteoPorDia = useMemo(() => turnosPorDia(shifts.map((s) => claveDeVista(s, now))), [shifts, now]);
  // «Más adelante»: lo de semanas que vienen, los que buscan personal primero.
  // Los eventos van arriba como tarjeta y sus puestos no se repiten en filas.
  // El que ya está arriba, en lo que se ve, no se repite abajo.
  const eventosDespues = eventos.filter(
    (e) => !eventosEnVista.includes(e) && [...e.claves].some((c) => c > claveFin),
  );
  const deEventoDespues = new Set(eventosDespues.flatMap((e) => [...e.deSuSemana]));
  const despues = ordenMasAdelante(shifts, claveFin, now);
  // El día del más cercano de todo lo que viene (para «Ver el próximo turno»).
  const proximoDiaDespues = despues.map((s) => claveDiaArgentina(s.start_at)).sort()[0];
  const filasDespues = despues.filter((s) => !deEventoDespues.has(s.id) && !absorbidos.has(s.id));
  // La flecha marca también lo que la tarjeta de un evento, aunque ya esté a la
  // vista, tiene más adelante (el domingo a la noche, la semana que viene).
  const hayDespues =
    filasDespues.length > 0 || eventos.some((e) => [...e.claves].some((c) => c > claveFin));
  const futuros: FilaFutura[] = filasDespues.map((s) => ({
    id: s.id,
    clave: claveDiaArgentina(s.start_at),
    puesto: SKILL_LABELS[s.position],
    estado: familyOf(s.status) === "buscando" ? "Buscando" : STATUS_LABELS[s.status],
    tono: CLASE_TONO[TONO_ESTADO[s.status] ?? "azul"],
    pago: formatPayCompact(s),
  }));
  const irADia = (clave: string) => {
    cerrarCancelados();
    setSemanaOffset(semanasHasta(clave, now));
    setDiaElegido(clave);
    window.scrollTo({ top: 0 });
  };
  // En la compu, «Ver turno» (la protagonista, «Para atender», «En marcha»):
  // el día del turno en «Esta semana» y, ya dibujado, baja hasta su fila.
  const [filaPendiente, setFilaPendiente] = useState<string | null>(null);
  const verTurno = useCallback(
    (shift: Shift) => {
      // Si lo representa la tarjeta de un evento, va a la tarjeta y la abre.
      const evento = eventos.find((e) => e.absorbidos.has(shift.id));
      if (evento) {
        setEventosAbiertos((a) => ({ ...a, [evento.id]: true }));
        setPuestosAbiertos((a) => ({ ...a, [`${evento.id}:${shift.position}`]: true }));
        setEnfocado(shift.id);
      }
      if (vaAlRenglonDeCancelados(shift, now.getTime())) {
        setCanceladosAbiertos(true);
        setCanceladoAbierto(shift.id);
      }
      const clave = claveDeVista(shift, now);
      setSemanaOffset(semanasHasta(clave, now));
      setDiaElegido(clave);
      setFilaPendiente(shift.id);
    },
    [now, eventos]
  );
  useEffect(() => {
    // Si esa semana todavía está llegando, espera.
    if (!filaPendiente || historial.falta) return;
    const el = document.querySelector(`[data-shift-id="${filaPendiente}"]`);
    if (el) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    }
    setFilaPendiente(null);
  }, [filaPendiente, historial.falta, semanaOffset, dia]);

  // Un aviso (`?turno=<id>`): con la lista cargada, va al día de ese turno, baja
  // hasta su fila y la deja marcada unos segundos, como en «Mis turnos». Si no
  // está pero queda historial por traer, se le pregunta la fecha al servidor. Si
  // no aparece, no pasa nada. Saca el parámetro de la URL (sin sumar historial):
  // el mismo aviso funciona otra vez. Si la carga falló no se da por procesado.
  useEffect(() => {
    if (!turnoParam) {
      turnoHandledRef.current = null;
      return;
    }
    if (loading || error || sinPerfil || turnoHandledRef.current === turnoParam) return;
    turnoHandledRef.current = turnoParam;
    const irA = (s: Shift) => {
      verTurno(s);
      setResaltado(s.id);
    };
    const deAviso = shifts.find((s) => s.id === turnoParam);
    if (deAviso) irA(deAviso);
    else if (token && turnos.desde !== null) {
      api.get<Shift>(`/shifts/${turnoParam}`, token).then(irA, () => {});
    }
    const rest = new URLSearchParams(searchParams.toString());
    rest.delete("turno");
    const qs = rest.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [turnoParam, loading, error, sinPerfil, shifts, turnos.desde, token, verTurno, router, pathname, searchParams]);

  useEffect(() => {
    if (!resaltado || historial.falta) return;
    const t = setTimeout(() => setResaltado(null), 3500);
    return () => clearTimeout(t);
  }, [resaltado, historial.falta]);

  // Enlace a un grupo (`?tab=buscando`): con la lista cargada, si de ese grupo
  // no hay nada en la semana que se ve salta a la semana del turno que más
  // cerca está, y después baja hasta el grupo. Saca el parámetro de la URL
  // (sin sumar historial): una recarga no vuelve a saltar y el mismo enlace
  // funciona otra vez. Si la carga falló no se da por procesado.
  useEffect(() => {
    if (!grupoParam) {
      grupoHandledRef.current = null;
      return;
    }
    if (loading || error || sinPerfil || grupoHandledRef.current === grupoParam) return;
    grupoHandledRef.current = grupoParam;
    if (esGrupo(grupoParam)) {
      const diaDelGrupo = diaParaFamilia(shifts, grupoParam, semanaArgentina(now), now);
      if (diaDelGrupo) setSemanaOffset(semanasHasta(diaDelGrupo, now));
      setDiaElegido(null);
      setGrupoPendiente(grupoParam);
    }
    const rest = new URLSearchParams(searchParams.toString());
    rest.delete("tab");
    rest.delete("familia");
    const qs = rest.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [grupoParam, loading, error, sinPerfil, shifts, now, router, pathname, searchParams]);

  // Ya dibujada la semana, baja hasta el grupo. Lo que está adentro de algo
  // cerrado (los cancelados, los puestos de un evento) se abre solo.
  useEffect(() => {
    if (!grupoPendiente) return;
    if (grupoPendiente === "cancelado") setCanceladosAbiertos(true);
    const evento =
      grupoPendiente === "buscando"
        ? eventos.find((e) => e.absorbidos.size > 0 && eventoEnVista(e, new Set(semana.map((d) => d.clave))))
        : undefined;
    if (evento) setEventosAbiertos((a) => ({ ...a, [evento.id]: true }));
    const el = evento
      ? document.querySelector(`[data-evento="${evento.id}"]`)
      : document.querySelector(`[data-family="${grupoPendiente}"]`);
    if (el) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
    }
    setGrupoPendiente(null);
    // Sólo cuando llega el enlace o cambia lo que se ve; `eventos` y `semana` son de ese dibujo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grupoPendiente, semanaOffset, dia]);

  const cancelShift = confirmCancelId ? shifts.find((s) => s.id === confirmCancelId) : undefined;
  const cancelCopy = cancelConfirmCopy(cancelShift);
  // Si es uno de varios lugares de un puesto del evento, cuál (como en la tarjeta).
  const lugaresDelPuesto =
    eventos.find((e) => e.id === cancelShift?.event_id)?.puestos.find((p) => p.puesto === cancelShift?.position)
      ?.buscando ?? [];
  const lugar = lugaresDelPuesto.findIndex((s) => s.id === confirmCancelId) + 1;
  const postulados = cancelShift?.pending_applicants_count ?? 0;
  const eventCopy = cancelEventConfirmCopy(
    confirmEventId ? shifts.filter((s) => s.event_id === confirmEventId) : []
  );
  const payingShift = confirmMarkPaidId
    ? shifts.find((s) => s.id === confirmMarkPaidId)
    : undefined;
  const payingWorkerName = payingShift?.worker_name ?? null;
  // Cancelado con la persona ya en el local (ADR-0053): se paga lo que trabajó, no el turno.
  const pagaLoTrabajado = payingShift?.status === "cancelado";
  const noShowShift = confirmNoShowId
    ? shifts.find((s) => s.id === confirmNoShowId)
    : undefined;

  // Se listan sólo los grupos con contenido (no tiene sentido mostrar cuatro
  // estados vacíos apilados).
  const visibleFamilies: Family[] = GRUPOS.filter((family) => families[family].length > 0);
  // Lo que responde el cielo.
  const resumen = useMemo(() => (cargado ? resumenPanel(shifts) : null), [cargado, shifts]);
  // De una semana que todavía está llegando no se dice cuántos turnos hubo.
  const contado = cargado && !(dia && historial.falta);
  const titulo = useMemo(() => (contado ? tituloDelDia(shifts, dia, now) : null), [contado, shifts, dia, now]);
  // La compu (ADR-0032): la tarjeta «Esta semana» del cielo y «Para atender»
  // de la hoja salen de los mismos turnos que ya se cargan, sin pedidos nuevos.
  const semanaCard = cargado && !historial.falta ? estaSemana(shifts, semana, now) : null;
  const proximo = cargado ? proximoTurno(shifts, now) : null;
  const elUltimo = cargado ? ultimoTurno(shifts, now) : null;
  const ultimo = proximo ? null : elUltimo;
  const porAtender = cargado ? paraAtender(shifts) : [];
  // Medición (ADR-0046): si el turno recién cubierto llegó por invitación o
  // por postulación. Una vez por turno, sin datos de la persona.
  useEffect(() => {
    if (cargado) medirCubiertos(shifts);
  }, [cargado, shifts]);

  // Las tarjetas, con las acciones de siempre (celular y compu).
  const accionesDe = (shift: Shift, compacta = false) => (
    <ShiftActions
      compacta={compacta}
      shift={shift}
      hecho={hecho?.id === shift.id ? hecho.palabra : null}
      busy={busy}
      locked={tapGuard.locked}
      onRun={run}
      onMarkPaid={() => askMarkPaid(shift.id)}
      onNoShow={() => setConfirmNoShowId(shift.id)}
      onYaLlego={(aHorario) => void yaLlego(shift.id, aHorario)}
      onLlegadaAvisada={(llego) => void responderLlegada(shift.id, llego)}
      onOtraPersona={() => void tapGuard.run(() => setConfirmUnassignId(shift.id))}
      onCancel={() => void askCancel(shift.id)}
      onChanged={() => load({ silent: true })}
    />
  );
  const tarjetaDe = (shift: Shift) => (
    <TurnoPanel key={shift.id} shift={shift} resaltado={resaltado === shift.id}>
      {accionesDe(shift)}
      {/* Lo que dijo del cobro, si lo canceló con la persona ya en el local. */}
      {canceladoTrasLaLlegada(shift) && cobroParaElComercio(shift) && (
        <div className="mt-3">
          <CobroEnElTurno shift={shift} />
        </div>
      )}
      {(shift.status === "finalizado" || shift.status === "pagado") && (
        <div className="mt-3 flex flex-col gap-2">
          <CobroEnElTurno shift={shift} />
          <ReviewBox
            shiftId={shift.id}
            cierraEl={shift.review_closes_at}
            miResena={shift.my_review}
            onCalificado={(r) => calificado(shift.id, r)}
            preguntarLlegada={shift.asks_arrival_at_close === true}
            minutosTarde={shift.arrival_late_minutes ?? null}
            onLlegadaRespondida={llegadaRespondida}
          />
        </div>
      )}
    </TurnoPanel>
  );
  const eventoDe = (evento: EventoDelPanel, compu: boolean, despuesDeLaSemana = false) => (
    <EventoPanel
      key={evento.id}
      compu={compu}
      evento={evento}
      abierto={eventosAbiertos[evento.id] === true}
      onAbierto={(v) => setEventosAbiertos((a) => ({ ...a, [evento.id]: v }))}
      puestoAbierto={(puesto: WorkerSkill) => puestosAbiertos[`${evento.id}:${puesto}`] === true}
      onPuesto={(puesto, v) => setPuestosAbiertos((a) => ({ ...a, [`${evento.id}:${puesto}`]: v }))}
      enfocado={enfocado}
      resaltado={resaltado}
      acciones={(shift) => accionesDe(shift, compu)}
      puedeCancelar={busy === null && !tapGuard.locked}
      onCancelar={() => void askCancelEvent(evento.id)}
      onVerSemana={
        despuesDeLaSemana
          ? () => irADia([...evento.claves].sort().find((c) => c > semana[6].clave) ?? evento.clave)
          : undefined
      }
    />
  );
  // La semana sin otra cosa que lo cancelado cuenta como vacía. Se dice en una
  // línea cuando abajo hay algo para mirar; si no, el vacío grande.
  const semanaVacia = tarjetas.length === 0 && eventosEnVista.length === 0;
  const conRepetir = !dia && semanaOffset >= 0 && elUltimo !== null;
  const algoAbajo =
    eventosDespues.length > 0 || futuros.length > 0 || cancelados.length > 0 || (borrador && conRepetir);
  const lineaVacia = dia
    ? dia === claveDiaArgentina(now)
      ? "Hoy no hay turnos"
      : `Nada el ${diaEnPalabras(dia)}`
    : semanaOffset === 0
      ? "Esta semana no hay turnos"
      : "Esa semana no hay turnos";

  return (
    // Desde el 2026-11-20 el panel lleva la dirección suave (ADR-0028,
    // maquetas `C-Panel*`): arriba el cielo, hondo mientras hay turnos en
    // curso, con el número de turnos de hoy y sus tres estados; debajo la
    // hoja, con los turnos como filas suaves (`employer/TurnoPanel`). Del
    // 2026-11-18 al 20 fue «con relieve» (saludo en brocha, comandas de papel
    // colgando del riel). La lógica no cambió.
    <div className="estilo-suave panel-fino pagina-compu lienzo-compu mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col md:min-h-[calc(100dvh-var(--chrome-top))] md:max-w-5xl md:px-4 md:pt-4">
      {/* Lo que contestó el botón, para el lector de pantalla: siempre puesto, porque
          un aviso que aparece ya con el texto adentro muchas veces no se lee. */}
      <p role="status" data-testid="lo-que-paso" className="sr-only">
        {hecho?.palabra ?? ""}
      </p>
      {esCompu ? (
        // La compu (ADR-0033): el lienzo y las tarjetas. Las acciones de cada
        // fila son las de siempre (`ShiftActions`, compactas).
        <PanelCompu
          nombre={firstName}
          shifts={shifts}
          now={now}
          borrador={borrador}
          estado={loading ? "cargando" : sinPerfil ? "sin-perfil" : error ? "error" : "listo"}
          error={error}
          onReintentar={() => load()}
          perfilHref={bienvenidaHref("/shifts")}
          conAcciones={!loading && !sinPerfil}
          semana={semana}
          semanaOffset={semanaOffset}
          dia={dia}
          vistos={tarjetas}
          conteoPorDia={conteoPorDia}
          hayAntes={hayAntes}
          historial={historial}
          futuros={futuros}
          onElegirDia={(clave) => {
            cerrarCancelados();
            setDiaElegido(clave);
          }}
          onSemana={(paso) => {
            cerrarCancelados();
            setSemanaOffset((o) => o + paso);
            setDiaElegido(null);
          }}
          onVolver={() => {
            cerrarCancelados();
            setSemanaOffset(0);
            setDiaElegido(null);
          }}
          irADia={irADia}
          verTurno={verTurno}
          resaltado={resaltado}
          eventos={eventosEnVista.map((e) => eventoDe(e, true))}
          eventosDespues={eventosDespues.map((e) => eventoDe(e, true, true))}
          cuantosEventos={eventosEnVista.length}
          cuantosDespues={eventosDespues.length}
          hayDespues={hayDespues}
          cancelados={cancelados}
          canceladosAbiertos={canceladosAbiertos}
          onCancelados={setCanceladosAbiertos}
          canceladoAbierto={canceladoAbierto}
          onCancelado={setCanceladoAbierto}
          acciones={(shift) => accionesDe(shift, true)}
          cobro={(shift) =>
            shift.status === "finalizado" || shift.status === "pagado" || canceladoTrasLaLlegada(shift) ? (
              <CobroEnElTurno shift={shift} />
            ) : null
          }
          calificar={(shift, onMiNota) =>
            (shift.status === "finalizado" || shift.status === "pagado") &&
            // Sin calificar y con el plazo cerrado no hay nada para abrir,
            // salvo «¿Llegó a horario?», que no tiene plazo.
            !(
              shift.my_review == null &&
              plazoCerrado(shift.review_closes_at) &&
              shift.asks_arrival_at_close !== true
            ) ? (
              <ReviewBox
                shiftId={shift.id}
                cierraEl={shift.review_closes_at}
                miResena={shift.my_review}
                onCalificado={(r) => calificado(shift.id, r)}
                onMiNota={onMiNota}
                preguntarLlegada={shift.asks_arrival_at_close === true}
                minutosTarde={shift.arrival_late_minutes ?? null}
                onLlegadaRespondida={llegadaRespondida}
              />
            ) : null
          }
        />
      ) : (
      // El celular y la tablet. Antes de saber el ancho (la primera pintura)
      // también se dibuja esto: desde `lg` se esconde, para que la compu no
      // vea el cielo un instante.
      <div className="contents lg:hidden">
      <CieloPanel
        nombre={firstName}
        resumen={resumen}
        titulo={titulo}
        conAcciones={!loading && !sinPerfil}
        vacio={cargado && shifts.length === 0}
        tira={
          cargado && shifts.length > 0 ? (
            <div data-tour="shifts-tira">
              <SemanaTira
                dias={semana}
                ancha
                turnosPorDia={conteoPorDia}
                elegido={dia}
                onElegir={(clave) => {
                  cerrarCancelados();
                  setDiaElegido(clave);
                }}
                onSemana={(paso) => {
                  cerrarCancelados();
                  setSemanaOffset((o) => o + paso);
                  setDiaElegido(null);
                }}
                esActual={semanaOffset === 0}
                hayAntes={hayAntes}
                hayDespues={hayDespues}
                onVolver={() => {
                  cerrarCancelados();
                  setSemanaOffset(0);
                  setDiaElegido(null);
                }}
              />
            </div>
          ) : null
        }
      />

      {/* La hoja sube 28 px sobre el cielo y lleva todo lo que se toca. En la
          compu (ADR-0032, «tablero»; revisión del 2026-11-30) mide la grilla
          y, desde `lg`, se parte en 12: 8 columnas para los turnos y 4 para el
          costado, en este orden: la tarjeta «Esta semana», el campo del
          asistente, lo que hay que atender y los atajos. El orden del DOM es
          el del celular y la tablet; las filas de la grilla lo acomodan. */}
      <div className="hoja hoja-grilla -mt-7 flex-1 px-4 pb-10 pt-5 md:flex-none md:px-6 md:pb-8 md:pt-6 2xl:px-8">
      <div className="lg:grid lg:grid-cols-12 lg:grid-rows-[auto_auto_auto_auto_1fr] lg:items-start lg:gap-x-6 2xl:gap-x-8">
      {/* Arriba, sólo lo que se hace desde acá (2026-09-28, diagnóstico de
          sobrecarga): Publicar y Evento (en el cielo) y el asistente. En la
          compu pasa a la columna de la derecha. */}
      {!sinPerfil && (
        <div className={`panel-asistente lg:col-span-4 lg:col-start-9 lg:row-start-2 ${semanaCard ? "lg:mt-6" : ""}`}>
          <AIAssistantBar />
        </div>
      )}

      {/* «Esta semana» (desde `md`): arriba de la lista en tablet y arriba del
          costado en la compu. Antes iba de vidrio en el cielo. */}
      {semanaCard && (
        <TarjetaSemana
          semana={semanaCard}
          rotulo={semanaOffset === 0 ? "Esta semana" : "Esa semana"}
          vacio={shifts.length === 0}
          now={now}
          className="mt-4 hidden md:block lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:mt-0"
        />
      )}

      {/* «Para atender» (desde `md`): lo que urge va antes que la lista, también
          en tablet; en la compu, en la columna de la derecha. */}
      {porAtender.length > 0 && !loading && !sinPerfil && (
        <section
          data-testid="panel-para-atender"
          aria-label="Para atender"
          className="tarjeta-suave mb-6 hidden p-4 md:mt-4 md:block lg:col-span-4 lg:col-start-9 lg:row-start-3 lg:mb-0 lg:mt-6 2xl:p-5"
        >
          <h2 className="titulo-seccion mb-2 px-2">
            Para atender
            <span className="ml-1.5 text-sm font-semibold text-ink-soft">{porAtender.length}</span>
          </h2>
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- sin viñetas, Safari le saca el rol de lista */}
          <ul role="list" className="flex flex-col gap-1">
            {porAtender.map((s) => (
              <li key={s.id}>
                <Link href={`/shifts/${s.id}/candidates`} className="fila-atender">
                  <span className="text-fila font-bold text-ink">Elegí para {SKILL_LABELS[s.position]}</span>
                  <span className="text-caption text-ink-soft">
                    {formatShiftStartPhrase(s.start_at)} · {s.pending_applicants_count}{" "}
                    {s.pending_applicants_count === 1 ? "postulante" : "postulantes"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="min-w-0 lg:col-span-8 lg:col-start-1 lg:row-span-5 lg:row-start-1">
      {sinPerfil && !loading && (
        <PerfilFaltanteCard
          title="Te falta completar tu comercio"
          body="Cargá el nombre y la ubicación para publicar turnos y que te encuentren los candidatos."
          actionLabel="Completar mi comercio"
          href={bienvenidaHref("/shifts")}
        />
      )}

      {loading && <CardSkeletons />}
      {error && !sinPerfil && <ErrorBanner message={error} onRetry={() => load()} />}

      {/* El primer día (maqueta `C-Panel-vacio`): la acción está en el cielo
          («Publicar turno», el ámbar) y la hoja cuenta qué va a pasar, en
          tres pasos. En la compu, antes, el vacío con su dibujo (compacto en
          tablet, compuesto desde `lg`). */}
      {!loading && !error && !sinPerfil && shifts.length === 0 && (
        <>
          <div className="hidden md:block">
            <VacioPanel testId="panel-vacio-compu" titulo="Nada en esta semana" frase="Cuando publiques un turno, lo vas a ver acá.">
              {/* La acción principal de la pantalla: en la compu el cielo ya no
                  lleva «Publicar turno» (el «+» de la barra es un lugar fijo). */}
              <Link
                href="/shifts/new"
                className="boton-relieve mt-4 inline-flex min-h-[52px] items-center justify-center gap-1.5 bg-primary px-6 text-body font-bold text-night lg:mt-6"
              >
                <PlusIcon size={18} /> Publicar turno
              </Link>
            </VacioPanel>
          </div>
        <section className="mt-7" data-testid="panel-primer-dia">
          <h2 className="titulo-seccion">Así sale un turno</h2>
          {/* En la compu los tres pasos van en fila, uno por columna. */}
          <ol className="mt-5 flex flex-col gap-5 md:max-w-xl lg:grid lg:max-w-none lg:grid-cols-3 lg:gap-8">
            {PRIMER_DIA.map((paso, i) => (
              <li key={paso.titulo} className="flex gap-3.5">
                <span
                  aria-hidden
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-tint text-body font-extrabold text-primary-text"
                >
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-fila font-bold text-ink">{paso.titulo}</p>
                  <p className="text-sm leading-snug text-ink-soft">{paso.detalle}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
        </>
      )}
      {!loading && !error && !sinPerfil && shifts.length > 0 && (
        <>
          {/* Las familias se acomodan en la MISMA grilla que las filas, y
              cada una ocupa tantas columnas como turnos tiene (hasta el
              ancho completo). Antes cada familia abría su propia grilla en
              una fila nueva: con un turno por familia, a 768px quedaba una
              tarjeta de 360px y media pantalla vacía, grupo tras grupo
              (auditoría visual 2026-09-24, A3). Ahora dos familias de un
              turno cada una comparten fila, cada una con su título. */}
          {eventosEnVista.length > 0 && (
            <div className="mt-4 flex flex-col gap-2.5">{eventosEnVista.map((e) => eventoDe(e, false))}</div>
          )}
          {semanaVacia && !historial.falta && algoAbajo && (
            <>
              <p
                data-testid="dia-vacio"
                role="status"
                className="mt-4 flex items-center gap-2 px-1 text-sm text-ink-soft"
              >
                <CalendarIcon size={18} aria-hidden className="shrink-0" />
                {lineaVacia}
              </p>
              {conRepetir && (
                <div className="mt-3 md:max-w-xl">
                  <RepetirTurno shift={elUltimo!} borrador={borrador} />
                </div>
              )}
            </>
          )}
          {semanaVacia && !historial.falta && !algoAbajo && (
            // Desde `lg` (ADR-0032, revisión del 2026-11-30) el vacío se
            // compone en su columna: el dibujo grande, el título, qué viene
            // (o qué fue) y, con la semana entera vacía, las acciones. En el
            // celular y la tablet sigue el de siempre.
            <VacioPanel
              testId="dia-vacio"
              role="status"
              titulo={dia ? `Nada el ${diaEnPalabras(dia)}` : "Nada en esta semana"}
              frase={
                proximo
                  ? `Tu próximo turno es ${formatShiftStartPhrase(proximo.start_at, now)} · ${SKILL_LABELS[proximo.position]}.`
                  : ultimo
                    ? `Tu último turno fue ${formatShiftStartPhrase(ultimo.start_at, now)} · ${SKILL_LABELS[ultimo.position]}.`
                    : null
              }
              fraseTestId="dia-vacio-proximo"
            >
              {!dia && (
                <div className="mt-6 hidden flex-wrap items-center justify-center gap-3 lg:flex" data-testid="dia-vacio-acciones">
                  {/* Un solo ámbar: si el cielo ya pide «Elegir a quién va», éste va suave. */}
                  <Link
                    href="/shifts/new"
                    className={`inline-flex min-h-[52px] items-center justify-center gap-1.5 px-6 text-body font-bold ${
                      resumen?.elegir ? "tecla atajo-tecla" : "boton-relieve bg-primary text-night"
                    }`}
                  >
                    <PlusIcon size={18} /> Publicar turno
                  </Link>
                  {proximoDiaDespues && (
                    <button
                      type="button"
                      // Al día del próximo turno, aunque esté a varias semanas.
                      onClick={() => irADia(proximoDiaDespues)}
                      className="tecla atajo-tecla cursor-pointer px-6"
                    >
                      Ver el próximo turno
                    </button>
                  )}
                </div>
              )}
              {!dia && semanaOffset >= 0 && elUltimo && <RepetirTurno shift={elUltimo} borrador={borrador} />}
            </VacioPanel>
          )}
          {visibleFamilies.length > 0 && (
            <div
              data-testid="shifts-panel-list"
              className="panel-lista mt-6 grid items-start gap-x-4 gap-y-7"
            >
              {/* En la compu, una columna (ADR-0032): la hoja tiene 8 de las 12
                  columnas y a la derecha va lo que hay que atender; de a dos
                  partían el horario y la persona en dos líneas. */}
              {visibleFamilies.map((family) => {
                const list = families[family];
                return (
                  <section key={family} className="min-w-0 scroll-mt-4" data-family={family}>
                    <h2 className="titulo-seccion mb-3">
                      {family === "cancelado" && !list.some((s) => faltaPagarLoTrabajado(s, nowMs))
                        ? "Cancelados para revisar"
                        : TITULO_GRUPO[family]}
                      <span className="ml-1.5 text-sm font-semibold text-ink-soft">{list.length}</span>
                    </h2>

                    <div className="grid grid-cols-1 items-start gap-3">
                      {list.map(tarjetaDe)}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
          <HistorialEnCamino historial={historial} />
          <CanceladosPanel
            turnos={cancelados}
            abierto={canceladosAbiertos}
            onAbierto={setCanceladosAbiertos}
            turnoAbierto={canceladoAbierto}
            onTurno={setCanceladoAbierto}
            tarjeta={tarjetaDe}
          />
          <MasAdelante
            filas={futuros}
            onElegir={irADia}
            cuantosEventos={eventosDespues.length}
            eventos={eventosDespues.map((e) => eventoDe(e, false, true))}
          />
        </>
      )}
      </div>

      {/* Los atajos (desde `md`, debajo en tablet). */}
      {!loading && !sinPerfil && (
        <nav
          aria-label="Atajos"
          className="mt-8 hidden grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))] gap-3 md:grid lg:col-span-4 lg:col-start-9 lg:row-start-4 lg:mt-6"
        >
          <Link href="/shifts/new-event" className="tecla atajo-tecla">
            <CalendarPlusIcon size={18} /> Publicar evento
          </Link>
          <Link href="/favorites" className="tecla atajo-tecla">
            <HeartIcon size={18} /> Favoritos
          </Link>
        </nav>
      )}
      </div>
      </div>
      </div>
      )}

      <PlanLimitModal
        open={planLimitMessage !== null}
        message={planLimitMessage}
        onClose={() => setPlanLimitMessage(null)}
      />

      <ShiftPublishedNextSteps
        open={justPublishedId !== null}
        turno={publicado}
        onClose={() => setJustPublishedId(null)}
        onViewShift={() => {
          const id = justPublishedId;
          setJustPublishedId(null);
          if (id) router.push(`/shifts/${id}/candidates`);
        }}
      />

      <Modal
        open={confirmNoShowId !== null}
        onClose={() => setConfirmNoShowId(null)}
        title="¿Marcar que no se presentó?"
      >
        {/* Qué pasa con el turno depende de cuánto horario le queda (U080). */}
        <p className="text-sm text-ink-soft">
          {noShowShift
            ? noShowConfirmCopy(noShowShift)
            : "El turno se libera para volver a buscar personal y le va a impactar la reputación al trabajador. Esta acción queda registrada."}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="surface" size="sm" onClick={() => setConfirmNoShowId(null)}>
            Volver
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => confirmNoShowId && confirmNoShow(confirmNoShowId)}
          >
            Sí, no se presentó
          </Button>
        </div>
      </Modal>

      <Modal
        open={confirmCancelId !== null}
        onClose={closeCancel}
        title="¿Cancelar este turno?"
      >
        {cancelChecking ? (
          // Texto en espera mientras se relee el turno (ver `askCancel`).
          <div role="status" aria-busy="true" data-testid="cancel-checking">
            <span className="sr-only">Revisando el estado del turno…</span>
            <Skeleton className="h-4 w-full" />
            <Skeleton className="mt-2 h-4 w-full" />
            <Skeleton className="mt-2 h-4 w-2/3" />
          </div>
        ) : (
          <>
            {/* Cuál es: en un evento puede haber varios iguales. */}
            {cancelShift && (
              <p data-testid="cancel-cual" className="mb-2 text-sm font-bold text-ink">
                {SKILL_LABELS[cancelShift.position]} · {diaEnPalabras(claveDiaArgentina(cancelShift.start_at))} ·{" "}
                {formatShiftTime(cancelShift.start_at)} → {formatShiftTime(cancelShift.end_at)} ·{" "}
                {formatPayCompact(cancelShift)}
                {lugar > 0 && lugaresDelPuesto.length > 1 && (
                  <span className="block">
                    Lugar {lugar} ·{" "}
                    {postulados === 0 ? "Sin postulantes todavía" : postulados === 1 ? "Se postuló 1" : `Se postularon ${postulados}`}
                  </span>
                )}
              </p>
            )}
            <p className="text-sm text-ink-soft">{cancelCopy.body}</p>
            {/* El costo va antes de confirmar y sólo cuando aplica (ADR-0007:
                cancelar con el trabajador ya confirmado). */}
            {cancelCopy.lateCancellation && (
              <p className="mt-2 text-sm font-semibold text-ink">{cancelCopy.lateCancellation}</p>
            )}
          </>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="surface" size="sm" onClick={closeCancel}>
            Volver
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={cancelChecking}
            onClick={() => confirmCancelId && confirmCancel(confirmCancelId)}
          >
            Sí, cancelar turno
          </Button>
        </div>
      </Modal>

      <Modal
        open={confirmEventId !== null}
        onClose={() => {
          if (!tapGuard.locked) setConfirmEventId(null);
        }}
        title="¿Cancelar el evento entero?"
      >
        {eventChecking ? (
          <div role="status" aria-busy="true" data-testid="cancel-event-checking">
            <span className="sr-only">Revisando el estado del evento…</span>
            <Skeleton className="h-4 w-full" />
            <Skeleton className="mt-2 h-4 w-2/3" />
          </div>
        ) : eventCopy.count === 0 ? (
          <p className="text-sm text-ink-soft">Este evento ya no tiene puestos para cancelar.</p>
        ) : (
          <>
            <p className="text-sm text-ink-soft">{eventCopy.body}</p>
            {eventCopy.lateCancellation && (
              <p className="mt-2 text-sm font-semibold text-ink">{eventCopy.lateCancellation}</p>
            )}
          </>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="surface" size="sm" onClick={() => setConfirmEventId(null)}>
            Volver
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={eventChecking || tapGuard.locked || eventCopy.count === 0}
            onClick={() => confirmEventId && confirmCancelEvent(confirmEventId)}
          >
            Sí, cancelar evento
          </Button>
        </div>
      </Modal>

      <Modal
        open={confirmMarkPaidId !== null}
        onClose={() => {
          if (!tapGuard.locked) setConfirmMarkPaidId(null);
        }}
        title={pagaLoTrabajado ? "¿Ya le pagaste lo que trabajó?" : "¿Ya le pagaste este turno?"}
      >
        <p className="text-sm text-ink-soft">
          {pagaLoTrabajado
            ? `Le avisamos a ${payingWorkerName ?? "la persona"} que ya le pagaste lo que trabajó antes de que cancelaras. No vas a poder deshacerlo.`
            : `Se le avisa ${payingWorkerName ? `a ${payingWorkerName}` : "al trabajador"} que ya cobró este turno y no vas a poder deshacerlo.`}
        </p>
        {/* Turno reofrecido (U080): lo que corresponde pagar es lo que
            restaba desde la llegada, no el monto publicado. */}
        {payingShift && !pagaLoTrabajado && payView(payingShift).kind === "prorrateado" && (
          <p className="mt-2 text-sm font-semibold text-ink">
            Corresponde pagar {payView(payingShift).amount}: lo que restaba del turno desde su
            llegada.
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="surface" size="sm" onClick={() => setConfirmMarkPaidId(null)}>
            Volver
          </Button>
          <Button
            size="sm"
            disabled={tapGuard.locked}
            onClick={() => confirmMarkPaidId && confirmMarkPaid(confirmMarkPaidId)}
          >
            Sí, ya le pagué
          </Button>
        </div>
      </Modal>

      <DejarDeEsperar
        open={confirmUnassignId !== null}
        nombre={firstNameOf(shifts.find((s) => s.id === confirmUnassignId)?.worker_name)}
        bloqueado={tapGuard.locked}
        onVolver={() => setConfirmUnassignId(null)}
        onConfirmar={() => confirmUnassignId && void confirmUnassign(confirmUnassignId)}
      />

      {!loading && tourPendiente && <GuidedTour steps={EMPLOYER_PANEL_TOUR} storageKey="staffya_tour_employer_panel" />}
    </div>
  );
}
