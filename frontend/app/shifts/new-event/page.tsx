"use client";

import Link from "next/link";
import { Suspense, useEffect, useId, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { api, ApiError, isEmailNotConfirmed } from "@/lib/api";
import { useRequireAuth } from "@/lib/use-require-auth";
import { noSeSabe, useIdempotencyKeys, VIGENCIA_PUBLICAR_MS } from "@/lib/idempotency";
import { pasoAlcanzable, pasoDeUrl, urlDePaso } from "@/lib/paso-url";
import { EventResult, SKILL_LABELS, WorkerSkill } from "@/lib/types";
import { argentinaDateOf, argentinaISOToLocalInput, formatDuration, formatShiftDayLong, formatShiftTime, localInputToArgentinaISO } from "@/lib/datetime";
import { AI_EVENT_DRAFT_STORAGE_KEY, AssistantEventDraft } from "@/lib/use-ai-assistant";
import type { LocationSelection } from "@/components/LocationPicker";
import ElegirZona from "@/components/ElegirZona";
import { useCompanyPlace } from "@/lib/company-place";
import PreChequeoAsistente, {
  ConfirmarPublicacion,
  faltanDe,
  type RenglonChequeo,
} from "@/components/PreChequeoAsistente";
import AlmanaqueEvento from "@/components/evento/AlmanaqueEvento";
import HojaPuesto from "@/components/evento/HojaPuesto";
import ComandaEvento from "@/components/evento/ComandaEvento";
import NombreEvento from "@/components/evento/NombreEvento";
import Horas from "@/components/turno/Horas";
import almanaque from "@/components/almanaque/almanaque.module.css";
import { armarCuando, diaDeSemana, numeroDeDia, partesDe, type Cuando } from "@/lib/cuando";
import { useHoy } from "@/lib/use-hoy";
import estilos from "@/components/evento/evento.module.css";
import piezas from "@/components/ui/piezas.module.css";
import { alcanceDelEvento } from "@/lib/alcance";
import { resolverHorario } from "@/lib/turno-horario";
import {
  Button,
  CuadroMas,
  CuadroOficio,
  CuadroPapel,
  HojaDeCarga,
  Modal,
  PasosTachados,
  Renglon,
  RenglonCampo,
  Renglones,
  RenglonLlave,
  useToast,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import { pesosDesdeApi } from "@/lib/pesos";
import {
  ChevronLeftIcon,
  ClockIcon,
  CoinsIcon,
  FlameIcon,
  MapPinIcon,
  ShirtIcon,
  UtensilsIcon,
} from "@/components/icons";
import { LIMITES } from "@/lib/limites";
import { EL_PAGO_SOLO_SUBE } from "@/lib/lo-acordado";
import { LETRAS_APP } from "@/lib/letras";
import { useEsCompu } from "@/lib/use-es-compu";
import { useTapGuard } from "@/lib/use-tap-guard";
import { formatArs, plural } from "@/lib/format";
import { medir } from "@/lib/analitica";
import type { ChequeoAsistente } from "@/lib/borrador-turno";
import {
  CLAVE_KEYS_EVENTO,
  borrarBorradorEvento,
  guardarBorradorEvento,
  leerBorradorEvento,
} from "@/lib/borrador-evento";
import {
  PUESTO_NUEVO,
  armarPedido,
  avisoDelPuesto,
  horarioConDia,
  pasoDelError,
  seguirAlEvento,
  rolNuevo,
  sumarPuesto,
  totalPagar,
  totalPersonas,
  type RolEvento,
} from "@/lib/evento";

const STEPS = ["El evento", "Publicar"];
const PREGUNTAS = ["¿Qué necesitás?", "¿Publicamos?"];
const BAJADAS = ["El día, los puestos, el horario y el lugar.", "Ponele nombre y revisá antes de publicar."];
const PASO_ARMAR = 0;
const PASO_PUBLICAR = 1;
const BASE_URL = "/shifts/new-event";
const DEMASIADOS = `Un evento puede tener hasta ${LIMITES.puestosPorEventoMax} personas en total. Si necesitás más, publicalo en dos eventos.`;

const mismoInstante = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && new Date(a).getTime() === new Date(b).getTime();
const horariosPropiosValidos = (roles: RolEvento[]) =>
  roles.every((r) => !r.propio || resolverHorario(r.startAt, r.endAt).valido);
/** «6 horas»; con minutos sueltos, «6 h 30 min». */
const duracion = (minutos: number) =>
  minutos % 60 === 0 ? plural(minutos / 60, "hora", "horas") : formatDuration(minutos);

/** Lo que se abre encima: un puesto (sin `key`, uno nuevo), el horario o el lugar. */
type Hoja = { que: "puesto"; key: string | null } | { que: "horario" } | { que: "lugar" };
/** Qué hoja corrige cada renglón (los ids que usa «Editar» del chequeo). */
function hojaDe(id: string): Hoja | null {
  if (id === "evento-puestos") return { que: "puesto", key: null };
  if (id === "evento-zona") return { que: "lugar" };
  if (id === "evento-horario-entra" || id === "evento-horario-sale") return { que: "horario" };
  const puesto = /^(?:rol|horario)-(.+)$/.exec(id);
  return puesto ? { que: "puesto", key: puesto[1] } : null;
}
const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

/**
 * Publicar para un evento (catering, boda, etc. que necesita varios roles a
 * la vez), en dos pasos: armarlo (el almanaque para el día y, abajo, los
 * puestos, el horario y el lugar, cada uno en su hoja) y publicar. Cada puesto se publica como turno individual
 * (`POST /shifts/events`) y el evento se publica entero o no se publica;
 * tiene hasta 25 personas en total (2026-12-26). Lo escrito se guarda en la
 * pestaña (`lib/borrador-evento.ts`); si se mandó a publicar y no llegó la
 * respuesta, el borrador lo recuerda y se puede «Empezar de nuevo».
 */
export default function NewEventPage() {
  // Cambiar la `key` arranca el asistente de cero («Empezar de nuevo»).
  const [vuelta, setVuelta] = useState(0);
  // useSearchParams exige un boundary de Suspense en build estático.
  return (
    <Suspense fallback={null}>
      <NewEventWizard key={vuelta} recienEmpezado={vuelta > 0} empezarDeNuevo={() => setVuelta((v) => v + 1)} />
    </Suspense>
  );
}

function NewEventWizard({
  recienEmpezado,
  empezarDeNuevo,
}: {
  recienEmpezado: boolean;
  empezarDeNuevo: () => void;
}) {
  const { token, user } = useRequireAuth({ roles: ["employer"] });
  const owner = user?.id ?? null;
  const router = useRouter();
  const toast = useToast();
  // La compu (ADR-0033): tarjetas, encabezado de una fila y el pie adentro de la tarjeta.
  const esCompu = useEsCompu();
  const reducedMotion = useReducedMotion();
  // Al cambiar el día con la pantalla abierta, se revisa de nuevo el horario.
  const hoy = useHoy();
  const searchParams = useSearchParams();
  // El paso va en la dirección: «Atrás» del navegador vuelve al paso anterior.
  const pasoUrl = pasoDeUrl(searchParams.get("paso"), STEPS.length - 1);

  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [hidratado, setHidratado] = useState(false);
  const [name, setName] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  // Lo elegido a medias (día sin horas u horas sin día): todavía no es un horario.
  const [medias, setMedias] = useState<Cuando | null>(null);
  // Zona del local: el evento arranca ahí y se puede cambiar (igual que el
  // asistente de turno). Sin zona no se publica: los turnos saldrían con
  // «Ubicación a confirmar» y no se avisaría a nadie cerca (U058). No se copia
  // a un estado: la zona vigente se deriva al renderizar (el local mientras no
  // se toque «Cambiar», si no la elegida), así no hay un cuadro con el perfil
  // cargado y la zona todavía vacía.
  const { place: profilePlace, loaded: placeLoaded } = useCompanyPlace(token);
  const [pickedPlace, setPickedPlace] = useState<LocationSelection | null>(null);
  const [changingPlace, setChangingPlace] = useState(false);
  const [dressCode, setDressCode] = useState("");
  const [urgent, setUrgent] = useState(false);
  const [tips, setTips] = useState(false);
  const [meal, setMeal] = useState(false);
  const [roles, setRoles] = useState<RolEvento[]>([]);
  const [hoja, setHoja] = useState<Hoja | null>(null);
  // Un puesto a medio cargar no se pierde si la hoja se cierra.
  const [puestoNuevo, setPuestoNuevo] = useState(PUESTO_NUEVO);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<EventResult | null>(null);
  const [errorServidor, setErrorServidor] = useState<string | null>(null);
  const { keyFor, clear: clearIdempotencyKey, recordar, recordado } = useIdempotencyKeys(CLAVE_KEYS_EVENTO, {
    vigenciaMs: VIGENCIA_PUBLICAR_MS,
  });
  // Chequeo previo y doble confirmación (2026-12-19): si el evento lo cargó
  // el asistente, el último paso muestra qué cargó y qué supuso, con «Editar»
  // en cada dato. No se publica sin «Está todo bien» y sin la confirmación.
  const [chequeo, setChequeo] = useState<ChequeoAsistente | null>(null);
  const [confirmado, setConfirmado] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  // «Editar» desde el chequeo: el paso corregido vuelve directo al chequeo.
  const [volverAlChequeo, setVolverAlChequeo] = useState(false);
  // Se mandó a publicar y no llegó respuesta (puede estar publicado). Mientras
  // el pedido está en viaje ya se guarda así, por si la pantalla se cierra.
  const [sinRespuesta, setSinRespuesta] = useState(false);
  // Publicar algo distinto de lo que quedó sin respuesta: primero se pregunta.
  const [preguntarPanel, setPreguntarPanel] = useState(false);
  const enVuelo = useRef(false);
  // Hay un borrador de antes a la vista: se ofrece «Empezar de nuevo».
  const [recuperado, setRecuperado] = useState(false);
  const [descartando, setDescartando] = useState(false);
  // Una vez publicado, este montaje no vuelve a guardar el borrador.
  const yaPublicado = useRef(false);
  // Qué recibe el foco cuando cambia el paso: su título, o el campo a corregir.
  const foco = useRef<string | null>(recienEmpezado ? "titulo" : null);
  // Doble toque sobre «Seguir»: el segundo no cae sobre «Publicar evento».
  const tapGuard = useTapGuard();
  const idMotivo = useId();

  // Al montar (cuando ya se sabe quién es la persona), una sola vez: el pedido
  // del asistente (`?ai=1`), que manda sobre lo guardado, o el borrador de
  // esta pestaña. El paso sale de `?paso=`, sin saltear pasos incompletos.
  useEffect(() => {
    if (hidratado || !user) return;
    setHidratado(true);
    if (searchParams.get("ai") === "1") {
      // Un intento sin respuesta no se olvida porque llegue otro pedido.
      if (leerBorradorEvento(owner)?.sinRespuesta) setSinRespuesta(true);
      else borrarBorradorEvento();
      let raw: string | null = null;
      try {
        raw = sessionStorage.getItem(AI_EVENT_DRAFT_STORAGE_KEY);
        sessionStorage.removeItem(AI_EVENT_DRAFT_STORAGE_KEY);
      } catch {
        // Sin almacenamiento no hay pedido que aplicar.
      }
      router.replace(BASE_URL, { scroll: false });
      if (raw) aplicarPedidoDelAsistente(raw);
      return;
    }
    const b = leerBorradorEvento(owner);
    if (!b) {
      if (pasoUrl > 0) router.replace(BASE_URL, { scroll: false });
      return;
    }
    setName(b.name);
    setStartAt(b.startAt);
    setEndAt(b.endAt);
    setMedias(b.medias ?? null);
    setRoles(b.roles);
    setPuestoNuevo(b.puestoNuevo ?? PUESTO_NUEVO);
    setDressCode(b.dressCode);
    setUrgent(b.urgent);
    setTips(b.tips);
    setMeal(b.meal);
    setPickedPlace(b.pickedPlace);
    setChangingPlace(b.changingPlace);
    setChequeo(b.asistente);
    setSinRespuesta(b.sinRespuesta);
    setRecuperado(
      b.sinRespuesta ||
        b.roles.length > 0 ||
        b.puestoNuevo !== undefined ||
        b.pickedPlace !== null ||
        b.medias !== undefined ||
        [b.name, b.startAt, b.endAt, b.dressCode].some((v) => v !== "") ||
        b.urgent ||
        b.tips ||
        b.meal
    );
    // Con chequeo previo el último paso se alcanza aunque falte algo. El local
    // puede no haber llegado todavía: si no se tocó «Cambiar», se da por bueno
    // (sin zona, «Publicar» queda apagado con su motivo).
    const paso =
      b.asistente && pasoUrl === PASO_PUBLICAR
        ? pasoUrl
        : pasoAlcanzable(pasoUrl, [
            motivoDePuestos(b.roles) === null &&
              resolverHorario(b.startAt, b.endAt).valido &&
              horariosPropiosValidos(b.roles) &&
              (!b.changingPlace || b.pickedPlace !== null),
          ]);
    setStep(paso);
    if (paso !== pasoUrl) router.replace(urlDePaso(BASE_URL, paso), { scroll: false });
    // Una sola vez: el resto de las dependencias se lee en ese momento.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  function aplicarPedidoDelAsistente(raw: string) {
    try {
      const draft = JSON.parse(raw) as AssistantEventDraft;
      if (draft.event_positions.length > 0) {
        setRoles(
          draft.event_positions.map((role) => {
            // El horario y el pago del rol cuando vienen; si no, los del evento.
            const propio =
              !!role.start_at &&
              !!role.end_at &&
              !(mismoInstante(role.start_at, draft.start_at) && mismoInstante(role.end_at, draft.end_at));
            return rolNuevo(role.position as WorkerSkill, {
              count: Math.max(1, role.quantity),
              payAmount: pesosDesdeApi(role.pay_amount ?? draft.pay_amount),
              propio,
              startAt: propio && role.start_at ? argentinaISOToLocalInput(role.start_at) : "",
              endAt: propio && role.end_at ? argentinaISOToLocalInput(role.end_at) : "",
            });
          })
        );
      }
      // Lo que supuso: lo del evento y, con el puesto adelante, lo propio de un rol.
      const supuestos = [...(draft.assumptions ?? [])];
      for (const role of draft.event_positions) {
        for (const nota of role.assumptions ?? []) {
          if ((draft.assumptions ?? []).includes(nota)) continue;
          const conPuesto = `${SKILL_LABELS[role.position as WorkerSkill] ?? role.position}: ${nota}`;
          if (!supuestos.includes(conPuesto)) supuestos.push(conPuesto);
        }
      }
      setChequeo({ supuestos, aviso: null });
      if (draft.start_at) setStartAt(argentinaISOToLocalInput(draft.start_at));
      if (draft.end_at) setEndAt(argentinaISOToLocalInput(draft.end_at));
      if (draft.dress_code) setDressCode(draft.dress_code);
      setUrgent(draft.urgent);
      setTips(draft.tips);
      setMeal(draft.meal);
      setStep(PASO_PUBLICAR);
      router.replace(urlDePaso(BASE_URL, PASO_PUBLICAR), { scroll: false });
      toast("Cargamos tu pedido — revisalo antes de publicar");
    } catch {
      // Pedido corrupto/inesperado: no rompe la pantalla, se completa a mano.
    }
  }

  const borrador = (enDuda: boolean) => ({
    owner,
    name,
    startAt,
    endAt,
    ...(medias ? { medias } : {}),
    roles,
    ...(puestoNuevo !== PUESTO_NUEVO ? { puestoNuevo } : {}),
    dressCode,
    urgent,
    tips,
    meal,
    pickedPlace,
    changingPlace,
    asistente: chequeo,
    sinRespuesta: enDuda,
  });
  useEffect(() => {
    // Sin persona (sesión vencida) no se guarda: quedaría sin dueño y al
    // volver a entrar la misma cuenta lo tomaría por ajeno.
    if (!hidratado || !user || result || yaPublicado.current) return;
    guardarBorradorEvento(borrador(sinRespuesta || enVuelo.current));
    // `borrador` lee estos mismos valores.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidratado, user, result, owner, name, startAt, endAt, medias, roles, puestoNuevo, dressCode, urgent, tips, meal, pickedPlace, changingPlace, chequeo, sinRespuesta]);

  // Los horarios propios que nadie cambió se mueven con el del evento.
  useEffect(() => {
    setRoles((prev) => seguirAlEvento(prev, startAt, endAt));
  }, [startAt, endAt]);

  // Cualquier dato que cambie pide confirmar de nuevo, y el rechazo del
  // servidor deja de describir lo que está cargado.
  useEffect(() => {
    setConfirmado(false);
    setErrorServidor(null);
  }, [name, startAt, endAt, medias, roles, dressCode, urgent, tips, meal, pickedPlace, changingPlace]);

  // Un local con el punto en el mapa pero sin ciudad escrita no es una zona
  // completa: la ciudad es lo que se muestra y las coordenadas lo que mide la
  // cercanía, y el servidor pide las dos.
  const companyPlace = profilePlace && profilePlace.city.trim() !== "" ? profilePlace : null;
  const usingCompanyPlace = companyPlace != null && !changingPlace;
  const place = usingCompanyPlace ? companyPlace : pickedPlace;
  const city = place?.city ?? "";
  // Sólo el local tiene dirección escrita; «en otra zona» es un barrio (igual
  // que el turno suelto, `shifts/new`).
  const address = usingCompanyPlace ? (companyPlace?.address ?? null) : null;
  const latitude = place?.latitude ?? null;
  const longitude = place?.longitude ?? null;
  const hasPlace = place != null && city.trim() !== "";
  const lugar = hasPlace ? (usingCompanyPlace && companyPlace ? companyPlace.label : city) : null;
  const personas = totalPersonas(roles);
  const pagos = totalPagar(roles);
  const lugaresLibres = LIMITES.puestosPorEventoMax - personas;
  // Con un pago sin cargar no se muestra un total: se dice cuál falta.
  const sinPago = [...new Set(roles.filter((r) => !(Number(r.payAmount) > 0)).map((r) => SKILL_LABELS[r.position]))];
  const faltaUnPago = sinPago.length > 0 ? `Falta el pago de ${sinPago.join(", ")}` : null;
  // Misma regla que /shifts/new y que el servidor (G14): cada puesto del
  // evento es un turno, así que el inicio no puede haber pasado y la jornada
  // dura de 1 a 16 horas; «de 21:00 a 02:00» termina al día siguiente.
  const horario = resolverHorario(startAt, endAt);
  const horarioDe = (r: RolEvento) => (r.propio ? resolverHorario(r.startAt, r.endAt) : null);

  // Qué le falta a cada paso, sin el «para seguir» del final (G14: ningún
  // botón gris sin decir por qué).
  function motivoDePuestos(lista: RolEvento[]): string | null {
    if (lista.length === 0) return "Sumá un puesto";
    if (totalPersonas(lista) > LIMITES.puestosPorEventoMax) return DEMASIADOS;
    if (!lista.every((r) => Number(r.payAmount) > 0)) return "Escribí cuánto se paga en cada puesto";
    return null;
  }
  const faltaEnPuestos = motivoDePuestos(roles);
  const cuando = partesDe(startAt, endAt, medias);
  const faltaEnCuando = !cuando.dia
    ? "Elegí el día del evento"
    : !cuando.entra
      ? "Elegí a qué hora entran"
      : !cuando.sale
        ? "Elegí a qué hora salen"
        : !horario.valido
          ? "Corregí el horario"
          : !horariosPropiosValidos(roles)
            ? "Corregí el horario propio de un puesto"
            : !hasPlace
            ? "Elegí la zona del evento"
            : null;
  // En el orden en que se ven: el día, los puestos, el horario y el lugar.
  const faltaAlArmar = cuando.dia ? (faltaEnPuestos ?? faltaEnCuando) : faltaEnCuando;
  const faltaAlPublicar = faltaAlArmar ?? (name.trim() === "" ? "Escribí el nombre del evento" : null);
  const conMotivo = (falta: string | null, para: string) =>
    falta === null ? null : falta === DEMASIADOS ? falta : `${falta}${para}.`;
  const canSubmit = faltaAlPublicar === null;

  async function submit(publicarIgual = false) {
    if (!token || !canSubmit) return;
    const pedido = armarPedido({ name, startAt, endAt, address, city, latitude, longitude, dressCode, urgent, tips, meal, roles });
    // Una key por pedido: el mismo pedido la reusa (hasta 23 h) y cualquier
    // cambio sale con otra.
    const intento = `create-event:${JSON.stringify(pedido)}`;
    // Este mismo pedido ya salió y no se supo cómo terminó.
    const yaEnDuda = recordado<boolean>(intento) === true;
    if (sinRespuesta && !yaEnDuda && !publicarIgual) {
      setConfirmando(false);
      setPreguntarPanel(true);
      return;
    }
    setPreguntarPanel(false);
    setSubmitting(true);
    setErrorServidor(null);
    enVuelo.current = true;
    guardarBorradorEvento(borrador(true));
    const key = keyFor(intento);
    recordar(intento, true);
    try {
      // Idempotencia (D3, auditoría de producto/UI 2026-08-09): un evento
      // crea varios turnos de una sola vez (uno por rol) — sin esto, un
      // reintento tras un timeout/corte de red que sí llegó a crearlos
      // duplica el set entero, no sólo un turno.
      const created = await api.post<EventResult>(
        "/shifts/events",
        pedido,
        token,
        undefined,
        key
      );
      clearIdempotencyKey(intento);
      yaPublicado.current = true;
      borrarBorradorEvento();
      medir("turno_publicado", { origen: "evento" });
      setResult(created);
    } catch (err) {
      if (noSeSabe(err) || !(err instanceof ApiError)) {
        setSinRespuesta(true);
        window.scrollTo(0, 0);
        return;
      }
      // El servidor contestó que no: la marca queda como estaba, y la key de un
      // pedido que nunca quedó en duda no hace falta.
      guardarBorradorEvento(borrador(sinRespuesta));
      if (!yaEnDuda) clearIdempotencyKey(intento);
      // Falta confirmar el email: el aviso con «Reenviar mail» ya se abrió.
      if (isEmailNotConfirmed(err)) return;
      // El mensaje del servidor se muestra en el paso donde se arregla.
      const paso = pasoDelError(err.status, err.message);
      if (paso !== null && paso !== step) {
        if (chequeo) setVolverAlChequeo(true);
        go(paso);
      }
      setErrorServidor(err.message);
    } finally {
      enVuelo.current = false;
      setSubmitting(false);
      setConfirmando(false);
    }
  }

  function descartar() {
    yaPublicado.current = true;
    borrarBorradorEvento();
    router.replace(BASE_URL, { scroll: false });
    window.scrollTo(0, 0);
    empezarDeNuevo();
  }

  function go(next: number, destino?: string) {
    if (next === PASO_PUBLICAR) setVolverAlChequeo(false);
    foco.current = destino ?? "titulo";
    setDir(next > step ? 1 : -1);
    setStep(next);
    router.push(urlDePaso(BASE_URL, next), { scroll: false });
  }
  function goGuarded(next: number) {
    void tapGuard.run(() => go(next));
  }

  // El navegador cambió el paso (Atrás/Adelante): la pantalla lo sigue.
  useEffect(() => {
    if (!hidratado || pasoUrl === step) return;
    // Con el evento ya publicado «Atrás» no vuelve a un paso: se va al panel.
    if (result) {
      router.replace("/shifts");
      return;
    }
    const paso =
      chequeo && pasoUrl === PASO_PUBLICAR
        ? pasoUrl
        : pasoAlcanzable(pasoUrl, [
            faltaEnPuestos === null && horario.valido && horariosPropiosValidos(roles) && (hasPlace || !placeLoaded),
          ]);
    foco.current = "titulo";
    // Una hoja abierta es del paso que se deja: no queda encima del otro.
    setHoja(null);
    setDir(paso > step ? 1 : -1);
    setStep(paso);
    if (paso !== pasoUrl) router.replace(urlDePaso(BASE_URL, paso), { scroll: false });
    // Sólo reacciona a un cambio de la dirección.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pasoUrl, hidratado]);

  // Cada paso arranca arriba, con el foco en su título (o en lo que se va a
  // corregir), así el lector de pantalla lo anuncia.
  useEffect(() => {
    const destino = foco.current;
    if (!destino) return;
    foco.current = null;
    window.scrollTo(0, 0);
    if (destino === "titulo") {
      document.querySelector<HTMLElement>("[data-paso-titulo]")?.focus({ preventScroll: true });
    } else {
      enfocar(destino);
      setHoja(hojaDe(destino));
    }
  }, [step]);

  function enfocar(id: string) {
    const destino = document.getElementById(id);
    destino?.scrollIntoView({ block: "center" });
    const campo = destino?.querySelector<HTMLElement>("input, textarea") ?? destino?.querySelector<HTMLElement>("button");
    campo?.focus({ preventScroll: true });
  }

  function editar(paso: number, id: string) {
    if (paso === step) {
      enfocar(id);
      setHoja(hojaDe(id));
      return;
    }
    void tapGuard.run(() => {
      setVolverAlChequeo(true);
      go(paso, id);
    });
  }

  function cambiarCuando(partes: Cuando) {
    const { inicio, fin } = armarCuando(partes);
    setStartAt(inicio);
    setEndAt(fin);
    setMedias(inicio && fin ? null : partes);
  }

  function cambiarRol(key: string, cambio: Partial<RolEvento>) {
    setRoles((prev) => prev.map((r) => (r.key === key ? { ...r, ...cambio } : r)));
  }
  function sacarRol(key: string) {
    setRoles((prev) => prev.filter((r) => r.key !== key));
    // El renglón ya no está: el foco no queda en el aire.
    requestAnimationFrame(() => document.querySelector<HTMLElement>("#evento-puestos button")?.focus({ preventScroll: true }));
  }

  const inicioIso = horario.valido ? localInputToArgentinaISO(startAt) : null;
  const finIso = horario.valido ? localInputToArgentinaISO(horario.fin) : null;
  // En el chequeo se ve lo cargado aunque el horario todavía no cierre.
  const inicioVisible = startAt ? localInputToArgentinaISO(startAt) : null;
  const finVisible = endAt ? localInputToArgentinaISO(horario.fin || endAt) : null;
  const extras = [
    tips ? "Con propinas" : "Sin propinas",
    meal ? "Comida del personal" : null,
    urgent ? "Urgente" : null,
    dressCode.trim() ? `Vestimenta: ${dressCode.trim()}` : null,
  ].filter((e): e is string => e !== null);
  // En la comanda sólo lo que el evento tiene.
  const extrasDeLaComanda = extras.filter((e) => e !== "Sin propinas");
  // Un solo aviso por el horario del evento, aunque falte en tres renglones.
  const faltaHorario = horario.valido
    ? null
    : startAt === ""
      ? "Cuándo empieza"
      : endAt === ""
        ? "Cuándo termina"
        : "Un horario válido";
  const renglonesChequeo: RenglonChequeo[] = [
    {
      clave: "nombre",
      etiqueta: "Nombre",
      valor: name.trim() || null,
      falta: name.trim() === "" ? "El nombre del evento" : null,
      onEditar: () => editar(PASO_PUBLICAR, "evento-nombre"),
    },
    {
      clave: "dia",
      etiqueta: "Día",
      valor: inicioVisible ? mayuscula(formatShiftDayLong(inicioVisible)) : null,
      detalle: !horario.valido ? (horario.errorInicio ?? horario.errorFin ?? null) : null,
      falta: faltaHorario,
      onEditar: () => editar(PASO_ARMAR, "evento-horario-dia"),
    },
    {
      clave: "desde",
      etiqueta: "Desde",
      valor: inicioVisible ? formatShiftTime(inicioVisible) : null,
      falta: faltaHorario,
      onEditar: () => editar(PASO_ARMAR, "evento-horario-entra"),
    },
    {
      clave: "hasta",
      etiqueta: "Hasta",
      valor: finVisible
        ? `${formatShiftTime(finVisible)}${inicioVisible && argentinaDateOf(finVisible) !== argentinaDateOf(inicioVisible) ? " del día siguiente" : ""}`
        : null,
      falta: faltaHorario,
      onEditar: () => editar(PASO_ARMAR, "evento-horario-sale"),
    },
    ...(roles.length === 0
      ? [
          {
            clave: "puestos",
            etiqueta: "Puesto",
            valor: null,
            falta: "Los puestos",
            onEditar: () => editar(PASO_ARMAR, "evento-puestos"),
          },
        ]
      : roles.map((r): RenglonChequeo => {
          const propio = horarioDe(r);
          const aviso = r.propio ? avisoDelPuesto(r.startAt, r.endAt, startAt, endAt) : null;
          return {
            clave: r.key,
            etiqueta: "Puesto",
            valor: `${r.count} × ${SKILL_LABELS[r.position]}`,
            detalle: [
              propio
                ? propio.valido
                  ? `Horario propio: ${horarioConDia(r.startAt, propio.fin)}`
                  : "Horario propio: falta corregirlo"
                : "Horario del evento",
              Number(r.payAmount) > 0 ? `${formatArs(Number(r.payAmount))} por persona` : "Falta el pago",
              aviso,
            ]
              .filter(Boolean)
              .join(" · "),
            falta: [
              Number(r.payAmount) > 0 ? null : `El pago de ${SKILL_LABELS[r.position]}`,
              (propio?.valido ?? true) ? null : `Un horario válido para ${SKILL_LABELS[r.position]}`,
            ].filter((f): f is string => f !== null),
            onEditar: () => editar(PASO_ARMAR, `rol-${r.key}`),
            otraEdicion: r.propio
              ? {
                  texto: "Editar su horario",
                  etiqueta: `Editar horario de ${SKILL_LABELS[r.position]}`,
                  onEditar: () => editar(PASO_ARMAR, `horario-${r.key}`),
                }
              : undefined,
          };
        })),
    { clave: "extras", etiqueta: "Extras", valor: extras.join(" · "), onEditar: () => editar(PASO_PUBLICAR, "evento-extras") },
    {
      clave: "donde",
      etiqueta: "Dónde",
      valor: lugar,
      falta: hasPlace ? null : "La zona",
      onEditar: () => editar(PASO_ARMAR, "evento-zona"),
    },
  ];
  // Lo que falta sale de los mismos renglones que se ven (`faltanDe`).
  const faltan = faltanDe(renglonesChequeo);
  const resumenEnUnaLinea = [
    name.trim(),
    plural(personas, "persona", "personas"),
    inicioIso && finIso
      ? `${formatShiftDayLong(inicioIso)}, ${formatShiftTime(inicioIso)} → ${formatShiftTime(finIso)}`
      : null,
    pagos > 0 ? `${formatArs(pagos)} en pagos` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const rolAbierto = hoja?.que === "puesto" ? (roles.find((r) => r.key === hoja.key) ?? null) : null;
  const ultimoPaso = step === PASO_PUBLICAR;
  const puedePublicar = canSubmit && (chequeo === null || confirmado);
  const motivoPublicar =
    chequeo === null
      ? conMotivo(faltaAlPublicar, " para publicar")
      : faltan.length > 0
        ? "Completá lo que falta para publicar."
        : faltaAlPublicar !== null
          ? conMotivo(faltaAlPublicar, " para publicar")
          : !confirmado
            ? "Marcá «Está todo bien» para publicar."
            : null;
  const canNext = faltaAlArmar === null;
  // Si sólo falta el nombre, «Publicar evento» apagado lleva a escribirlo.
  const soloFaltaElNombre =
    faltaAlArmar === null && name.trim() === "" && (chequeo === null || confirmado) && !submitting && !tapGuard.locked;
  // Desde «Editar» el botón vuelve al chequeo igual: el motivo queda como aviso.
  const motivoSeguir = conMotivo(faltaAlArmar, volverAlChequeo ? "" : " para seguir");
  const motivo = ultimoPaso ? (puedePublicar ? null : motivoPublicar) : motivoSeguir;
  const testIdMotivo = ultimoPaso ? "motivo-publicar" : "motivo-continuar";

  if (result) {
    const missing = result.requested - result.shifts.length;
    return (
      <div className={`${LETRAS_APP} estilo-suave mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col px-4 pb-4 pt-4 md:min-h-[calc(100dvh-var(--chrome-top))] lg:max-w-lg`}>
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <h1 className="titulo-pantalla break-words text-ink">
            {missing === 0 ? "¡Evento publicado!" : "Evento publicado (parcial)"}
          </h1>
          <p className="mt-2 text-ink-soft">
            {result.shifts.length === 1 ? "Se publicó" : "Se publicaron"} {result.shifts.length} de {plural(result.requested, "turno", "turnos")}.
          </p>
          <AlcanceDelEvento evento={result} />
          {missing > 0 && (
            <p className="nota-ayuda mt-3 max-w-xs p-4 text-sm text-primary-text">
              {missing === 1 ? "Tu plan no alcanza para el turno que falta." : `Tu plan no alcanza para los ${missing} turnos restantes.`}{" "}
              <button
                type="button"
                onClick={() => router.push("/subscription")}
                className="font-bold underline"
              >
                Mejorá tu plan
              </button>{" "}
              para publicarlos.
            </p>
          )}
        </div>
        <Button fullWidth size="lg" className="lg:mx-auto lg:max-w-sm" onClick={() => router.push("/shifts")}>
          Ver mi panel
        </Button>
      </div>
    );
  }

  // El pie del paso. En el celular va debajo de la hoja; en la compu, adentro
  // de la tarjeta, con «Paso N de 2» y el motivo a la izquierda.
  const textoMotivo = motivo && (
    <span id={idMotivo} data-testid={testIdMotivo}>
      {motivo}
    </span>
  );
  const claseBoton = esCompu ? "boton-compu boton-compu-ambar min-w-[220px]" : undefined;
  // En el celular y la tablet «Seguir» queda a la vista mientras se arma el
  // evento, por encima de la barra de abajo.
  const pie = (
    <div className={esCompu ? "pie-compu" : ultimoPaso ? "pt-3" : piezas.pieFijo} data-testid="pie-evento">
      {esCompu ? (
        <p className="pie-compu-texto">
          Paso {step + 1} de {STEPS.length}
          {textoMotivo && <> · {textoMotivo}</>}
        </p>
      ) : (
        textoMotivo && <p className="mb-2 text-center text-sm text-ink-soft">{textoMotivo}</p>
      )}
      {!ultimoPaso ? (
        <Button
          fullWidth={!esCompu}
          size="lg"
          className={claseBoton}
          disabled={(!canNext && !volverAlChequeo) || tapGuard.locked}
          aria-describedby={!canNext && motivo ? idMotivo : undefined}
          onClick={() => goGuarded(volverAlChequeo ? PASO_PUBLICAR : step + 1)}
        >
          {volverAlChequeo ? "Volver al chequeo" : "Seguir"}
        </Button>
      ) : (
        <Button
          fullWidth={!esCompu}
          size="lg"
          className={claseBoton}
          disabled={!puedePublicar || tapGuard.locked}
          aria-describedby={!puedePublicar && motivo ? idMotivo : undefined}
          alTocarApagado={soloFaltaElNombre ? () => enfocar("evento-nombre") : undefined}
          loading={submitting && !confirmando}
          textoCargando="Publicando…"
          // Con chequeo previo, «Publicar» pide la confirmación final.
          onClick={chequeo !== null ? () => setConfirmando(true) : () => submit()}
        >
          Publicar evento
        </Button>
      )}
      {ultimoPaso && !esCompu && <p className="mt-1.5 text-center text-xs text-ink-soft">{EL_PAGO_SOLO_SUBE}</p>}
    </div>
  );
  // Lo que se ve ya lo dice (las fichas, el bloque negro): el título queda para
  // el lector de pantalla y el foco.
  const cabezaPaso = esCompu && (
    <div className="sr-only">
      <h2 className="tarjeta-compu-titulo outline-none" data-paso-titulo tabIndex={-1}>
        {PREGUNTAS[step]}
      </h2>
    </div>
  );
  const claseVuelta = esCompu
    ? "vuelta-compu boton-compu boton-compu-sec disabled:opacity-50"
    : "boton-vidrio h-10 w-10 shrink-0 disabled:opacity-50";

  return (
    <div className={`${LETRAS_APP} estilo-suave pagina-compu lienzo-compu mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col px-4 pt-4 md:min-h-0 lg:min-h-[calc(100dvh-var(--chrome-top))]`}>
      <div className="pantalla-compu flex flex-1 flex-col">
      {/* Las mismas piezas que «Publicar turno» (ADR-0028, 0032 y 0033): el
          cielo con la vuelta, los pasos y la pregunta; la hoja con el paso; en
          la compu, tarjetas y el resumen al costado. */}
      <div className="app-cielo cielo-franja cielo-compu -mx-4 -mt-4 px-4 pb-8 pt-4 md:mx-0 md:mt-0 md:pb-14 md:pt-5">
        <div className="flex items-center gap-3 lg:contents">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => goGuarded(volverAlChequeo && !ultimoPaso ? PASO_PUBLICAR : step - 1)}
              disabled={tapGuard.locked}
              aria-label="Atrás"
              className={claseVuelta}
            >
              <ChevronLeftIcon size={18} />
            </button>
          ) : (
            <button type="button" onClick={() => router.push("/shifts")} aria-label="Cerrar" className={claseVuelta}>
              <ChevronLeftIcon size={18} />
            </button>
          )}
          <PasosTachados active={step} labels={STEPS} tono="cielo" pastillas barras className="cola-compu min-w-0 flex-1" />
        </div>
        <h1
          className="titulo-pantalla encabezado-compu-titulo break-words outline-none max-lg:sr-only"
          {...(esCompu ? {} : { "data-paso-titulo": true, tabIndex: -1 })}
        >
          {esCompu ? "Publicar para un evento" : PREGUNTAS[step]}
        </h1>
        {BAJADAS[step] && (
          <p className="encabezado-compu-bajada mt-1.5 text-sm max-lg:hidden">{BAJADAS[step]}</p>
        )}
      </div>

      <div className="hoja hoja-grilla hoja-tarjetas grilla-compu max-md:overflow-x-clip -mx-4 -mt-4 flex flex-1 flex-col px-4 pb-4 pt-3 md:-mt-8 md:pt-5 md:mx-0 md:flex-none md:px-6 lg:grid lg:grid-cols-12 lg:items-start lg:gap-x-6 lg:pt-0 2xl:gap-x-8">
      <div data-testid="publicar-formulario" className="flex flex-1 flex-col md:max-w-[640px] lg:col-span-8 lg:max-w-none">
      <div className="flex-1 pb-2 lg:pb-10">
        {errorServidor && (
          <p
            role="alert"
            data-testid="error-servidor"
            className="mb-3 rounded-[var(--radius-card)] bg-warning-tint px-3 py-2.5 text-sm font-semibold text-warning-text"
          >
            {errorServidor}
          </p>
        )}
        <motion.div
          key={step}
          initial={reducedMotion ? false : { opacity: 0, x: dir * 40 }}
          animate={{ opacity: 1, x: 0 }}
          transition={reducedMotion ? { duration: 0 } : { duration: 0.25 }}
          className="tarjeta-compu"
        >
          {cabezaPaso}

          {ultimoPaso && sinRespuesta && (
            <div
              role="alert"
              data-testid="sin-respuesta"
              className="mb-3 rounded-[var(--radius-card)] bg-warning-tint px-3 py-2.5 text-sm font-semibold text-warning-text"
            >
              No sabemos si se publicó. Mirá tu Panel antes de volver a intentar.{" "}
              <Link href="/shifts" className="inline-flex min-h-11 items-center underline">
                Ir a mi Panel
              </Link>
            </div>
          )}
          {(recuperado || sinRespuesta) && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setDescartando(true)}
                disabled={submitting}
                className="mb-1 min-h-11 text-sm font-semibold text-ink-soft underline"
              >
                Empezar de nuevo
              </button>
            </div>
          )}

          {step === PASO_ARMAR && (
            <div className={cn(estilos.armar, "grid gap-x-7 gap-y-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start")}>
              {hoy && hidratado ? (
                <AlmanaqueEvento
                  id="evento-horario-dia"
                  hoy={hoy}
                  dia={cuando.dia}
                  onElegir={(dia) => cambiarCuando({ ...cuando, dia })}
                  // En la compu el total está en el «Resumen» del costado.
                  total={
                    roles.length > 0 && (
                      <div className={cn(almanaque.monto, "lg:hidden")} data-testid="total-evento">
                        <b>{faltaUnPago ? "—" : formatArs(pagos)}</b>
                        <span>{faltaUnPago ? "falta un pago" : `por ${plural(personas, "persona", "personas")}`}</span>
                      </div>
                    )
                  }
                />
              ) : (
                // Reserva el lugar del almanaque para que nada salte.
                <div className="min-h-[420px] rounded-[26px] bg-[#0a0a0a]" aria-hidden />
              )}
              <div className="flex min-w-0 flex-col">
                <Renglones titulo="Puestos">
                  {roles.map((rol) => {
                    const pago = Number(rol.payAmount);
                    const propio = horarioDe(rol);
                    const aviso = rol.propio ? avisoDelPuesto(rol.startAt, rol.endAt, startAt, endAt) : null;
                    return (
                      <Renglon
                        key={rol.key}
                        id={`rol-${rol.key}`}
                        aria-haspopup="dialog"
                        icono={<CuadroOficio position={rol.position} />}
                        titulo={SKILL_LABELS[rol.position]}
                        detalle={[
                          plural(rol.count, "persona", "personas"),
                          pago > 0 && rol.count > 1 ? `${formatArs(pago)} cada una` : null,
                          propio?.valido ? `entra ${horarioConDia(rol.startAt, propio.fin)}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        derecha={pago > 0 ? formatArs(pago * rol.count) : undefined}
                        onTocar={() => setHoja({ que: "puesto", key: rol.key })}
                      >
                        {!(pago > 0) && <span className="block text-caption font-bold text-danger-text">Falta el pago</span>}
                        {propio && !propio.valido && <span className="block text-caption font-bold text-danger-text">Corregí su horario</span>}
                        {aviso && <span className="block text-caption font-bold text-warning-text">{aviso}</span>}
                      </Renglon>
                    );
                  })}
                  {lugaresLibres > 0 && roles.length < LIMITES.rolesPorEventoMax && (
                    <Renglon
                      id="evento-puestos"
                      aria-haspopup="dialog"
                      icono={<CuadroMas />}
                      titulo={roles.length === 0 ? "Sumar un puesto" : "Sumar otro puesto"}
                      detalle={roles.length === 0 ? "Mozos, cocina, barra… con cuánto se paga" : undefined}
                      onTocar={() => setHoja({ que: "puesto", key: null })}
                    />
                  )}
                </Renglones>
                <p role="status" className="px-1 text-caption text-ink-soft empty:hidden" data-testid="tope-evento">
                  {lugaresLibres <= 0 &&
                    `Llegaste a ${LIMITES.puestosPorEventoMax} personas, el máximo por evento. Si necesitás más, publicalo en dos eventos.`}
                </p>
                <Renglones titulo="Horario y lugar">
                  <Renglon
                    id="evento-horario-entra"
                    aria-haspopup="dialog"
                    icono={
                      <CuadroPapel>
                        <ClockIcon size={19} />
                      </CuadroPapel>
                    }
                    titulo={cuando.entra && cuando.sale ? `${cuando.entra} a ${cuando.sale}` : "Horario"}
                    detalle={
                      cuando.entra && cuando.sale
                        ? [
                            horario.valido && horario.minutos != null ? duracion(horario.minutos) : null,
                            horario.valido && horario.fin.slice(0, 10) !== cuando.dia
                              ? `termina el ${diaDeSemana(horario.fin.slice(0, 10)).toLowerCase()} ${numeroDeDia(horario.fin.slice(0, 10))}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        : "A qué hora entran y salen"
                    }
                    onTocar={() => setHoja({ que: "horario" })}
                  >
                    {[horario.errorInicio, horario.errorFin].filter(Boolean).map((error) => (
                      <span key={error} role="alert" className="block text-caption font-bold text-danger-text">
                        {error}
                      </span>
                    ))}
                  </Renglon>
                  {!placeLoaded ? (
                    // Reserva el lugar del renglón del local para que no salte
                    // cuando llega el perfil.
                    <li className="min-h-[60px]" aria-hidden />
                  ) : (
                    <Renglon
                      id="evento-zona"
                      aria-haspopup="dialog"
                      icono={
                        <CuadroPapel>
                          <MapPinIcon size={19} />
                        </CuadroPapel>
                      }
                      titulo={lugar ?? "Lugar"}
                      detalle={
                        !hasPlace ? "Elegí la zona del evento" : usingCompanyPlace ? "En tu local" : "Avisamos a la gente que está cerca"
                      }
                      onTocar={() => setHoja({ que: "lugar" })}
                    />
                  )}
                </Renglones>
              </div>
            </div>
          )}

          {step === PASO_PUBLICAR && (
            <div className="space-y-3">
              {/* Con chequeo previo la comanda es el chequeo. */}
              <section aria-label={chequeo ? undefined : "Lo que vas a publicar"} className="space-y-3">
                <div id="evento-nombre">
                  <NombreEvento value={name} onChange={setName}>
                    {chequeo ? (
                      <p className="mt-2 text-sm text-white/75 lg:hidden" data-testid="total-evento">
                        {faltaUnPago ?? `${formatArs(pagos)} por ${plural(personas, "persona", "personas")}`}
                      </p>
                    ) : (
                      // En la compu la comanda está en el «Resumen» del costado.
                      <div data-theme="light" className={cn(estilos.papel, "lg:hidden")}>
                        <ComandaEvento conTotal startAt={startAt} endAt={endAt} lugar={lugar} roles={roles} />
                      </div>
                    )}
                  </NombreEvento>
                </div>
              </section>
              <div id="evento-extras">
                <Renglones titulo="Extras">
                  <RenglonLlave
                    icono={
                      <CuadroPapel>
                        <CoinsIcon size={19} />
                      </CuadroPapel>
                    }
                    titulo="Propinas"
                    nombre="Acepta propinas"
                    puesta={tips}
                    onCambiar={setTips}
                  />
                  <RenglonLlave
                    icono={
                      <CuadroPapel>
                        <UtensilsIcon size={19} />
                      </CuadroPapel>
                    }
                    titulo="Comida del personal"
                    nombre="Incluye comida del personal"
                    puesta={meal}
                    onCambiar={setMeal}
                  />
                  <RenglonLlave
                    icono={
                      <CuadroPapel>
                        <FlameIcon size={19} />
                      </CuadroPapel>
                    }
                    titulo="Urgente"
                    nombre="Urgente"
                    puesta={urgent}
                    onCambiar={setUrgent}
                  />
                  <RenglonCampo
                    icono={
                      <CuadroPapel>
                        <ShirtIcon size={19} />
                      </CuadroPapel>
                    }
                    titulo="Vestimenta"
                    nombre="Vestimenta (opcional)"
                    valor={dressCode}
                    onCambiar={setDressCode}
                    placeholder="Opcional"
                    maxLength={LIMITES.codigoVestimenta}
                  />
                </Renglones>
              </div>
              {chequeo && (
                <PreChequeoAsistente
                  aviso={chequeo.aviso}
                  renglones={renglonesChequeo}
                  supuestos={chequeo.supuestos}
                  confirmado={confirmado}
                  onConfirmar={setConfirmado}
                />
              )}
              {esCompu && <p className="text-caption text-ink-soft">{EL_PAGO_SOLO_SUBE}</p>}
            </div>
          )}
          {esCompu && pie}
        </motion.div>
      </div>
      {!esCompu && pie}
      </div>

      {/* Resumen del evento (lg+): como «Tu turno», lo que se va cargando. */}
      <aside aria-label="Resumen del evento" className="hidden lg:col-span-4 lg:block lg:self-stretch">
        <div data-testid="publicar-costado" className="tarjeta-compu tarjeta-compu-pegada">
          <div className="tarjeta-compu-cabeza">
            <h2 className="tarjeta-compu-titulo">Resumen</h2>
            <span className="pastilla-compu">
              Paso {step + 1} de {STEPS.length}
            </span>
          </div>
          <ComandaEvento
            nombre={name}
            startAt={startAt}
            endAt={endAt}
            lugar={lugar}
            roles={roles}
            extras={extrasDeLaComanda}
          />
        </div>
      </aside>
      </div>
      </div>

      <HojaPuesto
        abierta={hoja?.que === "puesto"}
        onCerrar={() => setHoja(null)}
        rol={rolAbierto}
        nuevo={puestoNuevo}
        onNuevo={setPuestoNuevo}
        onSumar={(puesto, cuantos, pago) => {
          setRoles((prev) => sumarPuesto(prev, puesto, cuantos, pago));
          setPuestoNuevo(PUESTO_NUEVO);
        }}
        onCambiar={(cambio) => rolAbierto && cambiarRol(rolAbierto.key, cambio)}
        onSacar={() => rolAbierto && sacarRol(rolAbierto.key)}
        tope={lugaresLibres + (rolAbierto?.count ?? 0)}
        inicioDelEvento={startAt}
        finDelEvento={endAt}
      />

      <HojaDeCarga
        abierta={hoja?.que === "horario"}
        onCerrar={() => setHoja(null)}
        titulo="Horario"
        onGuardar={() => setHoja(null)}
        pie={
          <Button type="submit" fullWidth>
            Listo
          </Button>
        }
      >
        <Horas id="hoja-horario" valor={cuando} onCambiar={cambiarCuando} errores={[horario.errorInicio, horario.errorFin]} />
      </HojaDeCarga>

      <HojaDeCarga
        abierta={hoja?.que === "lugar"}
        onCerrar={() => setHoja(null)}
        titulo="Lugar"
        onGuardar={() => setHoja(null)}
        pie={
          <Button type="submit" fullWidth>
            Listo
          </Button>
        }
      >
        {companyPlace ? (
          !usingCompanyPlace && (
            <button
              type="button"
              onClick={() => {
                setChangingPlace(false);
                setHoja(null);
              }}
              className="min-h-[44px] self-start text-left text-sm font-bold text-ink underline underline-offset-4"
            >
              Usar mi local: {companyPlace.label}
            </button>
          )
        ) : (
          <p className="text-sm text-ink-soft">
            <Link href="/profile/edit" className="font-semibold text-primary-text underline">
              Cargá tu local
            </Link>{" "}
            para que la tome sola la próxima vez.
          </p>
        )}
        <ElegirZona
          initialCity={usingCompanyPlace ? companyPlace?.city : pickedPlace?.city}
          onSelect={(loc) => {
            setPickedPlace(loc);
            setChangingPlace(true);
          }}
        />
      </HojaDeCarga>

      <Modal open={descartando} onClose={() => setDescartando(false)} title="¿Empezar de nuevo?">
        <p className="text-sm text-ink-soft">Se borra todo lo que cargaste para este evento.</p>
        <div className="mt-5 flex flex-col gap-2">
          <Button fullWidth variant="surface" size="lg" onClick={descartar}>
            Sí, borrar todo
          </Button>
          <Button fullWidth variant="ghost" onClick={() => setDescartando(false)}>
            Seguir como estaba
          </Button>
        </div>
      </Modal>

      <Modal open={preguntarPanel} onClose={() => setPreguntarPanel(false)} title="¿Ya miraste tu Panel?">
        <p className="text-sm text-ink-soft">
          No sabemos si el evento anterior se publicó. Si ya salió, publicar de nuevo crea otro.
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <Button fullWidth variant="surface" size="lg" onClick={() => router.push("/shifts")}>
            Ver mi Panel
          </Button>
          <Button fullWidth variant="ghost" onClick={() => submit(true)}>
            Publicar igual
          </Button>
        </div>
      </Modal>

      <ConfirmarPublicacion
        open={confirmando}
        titulo="¿Publicamos este evento?"
        resumen={resumenEnUnaLinea}
        publicando={submitting}
        onPublicar={() => submit()}
        onClose={() => {
          if (!submitting) setConfirmando(false);
        }}
      />
    </div>
  );
}

/** Publicado el evento: a cuánta gente se le avisó de verdad y para qué puestos
 *  no había nadie (ADR-0054). Sin el dato, nada. */
function AlcanceDelEvento({ evento }: { evento: EventResult }) {
  const { linea, faltan } = alcanceDelEvento(evento);
  return (
    <>
      {linea && (
        <p className="mt-1 font-semibold text-ink" data-testid="evento-alcance">
          {linea}
        </p>
      )}
      {faltan && (
        <p className="mt-3 max-w-xs rounded-[14px] bg-[var(--suave-campo)] p-4 text-sm leading-relaxed text-ink" data-testid="evento-sin-gente">
          {faltan}
        </p>
      )}
    </>
  );
}
