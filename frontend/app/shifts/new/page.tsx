"use client";

import { Suspense, memo, useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { api, ApiError, isEmailNotConfirmed, isServerBusy } from "@/lib/api";
import { useRequireAuth } from "@/lib/use-require-auth";
import { usePushPrompt } from "@/lib/push-prompt-context";
import { noSeSabe, useIdempotencyKeys, VIGENCIA_PUBLICAR_MS } from "@/lib/idempotency";
import { pasoAlcanzable, pasoDeUrl, urlDePaso } from "@/lib/paso-url";
import {
  CLAVE_KEYS_TURNO,
  avisoAlPublicarRetomado,
  avisoDelBorradorRetomado,
  borrarBorradorTurno,
  guardarBorradorTurno,
  leerBorradorTurno,
  mezclarConIA,
  queHacerConElTurnoRetomado,
  type BorradorTurno,
  type CampoTurno,
  type ChequeoAsistente,
} from "@/lib/borrador-turno";
import { EL_PAGO_SOLO_SUBE } from "@/lib/lo-acordado";
import { getErrorMessage, isPlanLimitError } from "@/lib/errors";
import {
  ParsedShiftDraft,
  SKILL_LABELS,
  Shift,
  WORKER_SKILLS,
  WorkerSkill,
} from "@/lib/types";

import {
  argentinaDateOf,
  argentinaISOToLocalInput,
  formatDuration,
  formatShiftDayLong,
  formatShiftTime,
  localInputToArgentinaISO,
} from "@/lib/datetime";
import { useEsCompu } from "@/lib/use-es-compu";
import { diasParaDuplicar, finConDiaResuelto, resolverHorario, terminaAlDiaSiguiente } from "@/lib/turno-horario";
import ComoHabilitarlo from "@/components/ComoHabilitarlo";
import { sePuedeUsar } from "@/lib/capacidades";
import { mensajeDeErrorDeDictado, useVoiceDictation } from "@/lib/use-voice-dictation";
import { AI_SHIFT_DRAFT_STORAGE_KEY } from "@/lib/use-ai-assistant";
import LocationPicker, { LocationSelection } from "@/components/LocationPicker";
import { useCompanyPlace } from "@/lib/company-place";
import PlanLimitModal from "@/components/subscription/PlanLimitModal";
import ShiftPublishedNextSteps from "@/components/ShiftPublishedNextSteps";
import ShiftDayHint from "@/components/ShiftDayHint";
import PedidoTarjeta from "@/components/PedidoTarjeta";
import PreChequeoAsistente, {
  ConfirmarPublicacion,
  faltanDe,
  type RenglonChequeo,
} from "@/components/PreChequeoAsistente";
import {
  Button,
  OidoLoader,
  PasosTachados,
  PesosInput,
  TextField,
  Toggle,
  useToast,
} from "@/components/ui";
import { pesosDesdeApi } from "@/lib/pesos";
import { LogoGlyph } from "@/components/Logo";
import {
  CheckIcon,
  ChevronLeftIcon,
  ClockIcon,
  FlameIcon,
  MapPinIcon,
  MicIcon,
  MicOffIcon,
  UtensilsIcon,
} from "@/components/icons";
import { useTapGuard } from "@/lib/use-tap-guard";
import { LIMITES } from "@/lib/limites";
import { LETRAS_APP } from "@/lib/letras";
import { formatArs } from "@/lib/format";
import { medir } from "@/lib/analitica";

// Sin paso "Personas": un turno = una persona (ADR-0003), así que esa
// pantalla mostraba siempre un 1 fijo y costaba un toque más en cada
// publicación (auditoría de interfaz 2026-10-11, U01).
const STEPS = ["Puesto", "Cuándo", "Pago", "Publicar"];
/** La pregunta de cada paso, en brocha sobre el cielo, y su bajada. */
const PREGUNTAS = ["¿Qué necesitás?", "¿Cuándo?", "¿Cuánto pagás?", "¿Dónde es?"];
const BAJADAS = [
  "Elegí el puesto a cubrir. Cada turno es para una persona: para varias, creá varios turnos o un evento.",
  "Inicio y fin de la jornada.",
  `Pago por la jornada completa, por persona (no por hora). ${EL_PAGO_SOLO_SUBE}`,
  "En tu local. Avisamos a la gente que está cerca.",
];
const BAJADA_ZONA = "Elegí la zona: completamos las coordenadas para recomendarte gente cerca.";
const STEP_CUANDO = 1;
const BASE_URL = "/shifts/new";

// Duplicar un turno (frontend puro, ver spec de crecimiento): movemos el
// horario +7 días (o más, si el original es viejo: `diasParaDuplicar`)
// manteniendo la misma hora de pared en Argentina.
function shiftDateBy(iso: string, days: number): string {
  const date = new Date(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
}

export default function NewShiftPage() {
  // Cambiar la `key` arranca el asistente de cero: así se suelta un borrador
  // retomado que ya no es un borrador (ver `comprobarRetomado`).
  const [vuelta, setVuelta] = useState(0);
  // useSearchParams exige un boundary de Suspense en build estático.
  return (
    <Suspense fallback={null}>
      <NewShiftWizard key={vuelta} empezarDeNuevo={() => setVuelta((v) => v + 1)} />
    </Suspense>
  );
}

function NewShiftWizard({ empezarDeNuevo }: { empezarDeNuevo: () => void }) {
  const { token, user } = useRequireAuth({ roles: ["employer"] });
  const owner = user?.id ?? null;
  const { requestOptIn } = usePushPrompt();
  const router = useRouter();
  const toast = useToast();
  // La compu (ADR-0033): las tarjetas, el encabezado de una fila y el pie
  // adentro de la última tarjeta. Lo que se resuelve con clases va en CSS.
  const esCompu = useEsCompu();
  // En la compu el pie vive adentro del paso (que se desmonta al cambiar): si
  // el paso se cambió con su botón, el foco vuelve al botón del paso nuevo.
  const foco = useRef(false);
  const searchParams = useSearchParams();
  const duplicateId = searchParams.get("duplicate");
  // El paso va en la dirección: «Atrás» del navegador vuelve al paso anterior.
  const pasoUrl = pasoDeUrl(searchParams.get("paso"), STEPS.length - 1);

  const [step, setStep] = useState(0);
  // En la compu «Tu turno» hace la página más alta que el paso: al cambiar de
  // paso se vuelve arriba, así la tarjeta nueva (y su pie) quedan a la vista y no
  // bajo la barra ni bajo el aviso del asistente.
  useEffect(() => {
    if (esCompu) window.scrollTo(0, 0);
  }, [step, esCompu]);
  useEffect(() => {
    if (!foco.current) return;
    // El paso nuevo se monta cuando termina la salida del anterior: se espera
    // a su pie (`data-paso` es el paso en pantalla, no el que se está yendo).
    let intentos = 0;
    const id = setInterval(() => {
      // Si la persona ya puso el foco en otro lado, no se le saca.
      const activo = document.activeElement;
      if (activo && activo !== document.body && !activo.closest("[data-pie]")) {
        clearInterval(id);
        foco.current = false;
        return;
      }
      const pie = document.querySelector<HTMLElement>(`[data-pie][data-paso="${step}"]`);
      const boton = pie?.querySelector<HTMLButtonElement>("button:not(:disabled)");
      // «Continuar» queda apagado un segundo tras cambiar de paso (`useTapGuard`):
      // se espera a que se prenda; si no se prende, el foco va al título del paso.
      if (!boton && ++intentos < 40) return;
      clearInterval(id);
      foco.current = false;
      if (boton) boton.focus();
      else document.querySelector<HTMLElement>("[data-paso-titulo]")?.focus();
    }, 50);
    return () => clearInterval(id);
  }, [step]);
  // Campos que la persona tocó a mano: la IA no los pisa (G15, U057/U135).
  const tocados = useRef<Set<CampoTurno>>(new Set());
  const [hidratado, setHidratado] = useState(false);
  const [dir, setDir] = useState(1);
  const [position, setPosition] = useState<WorkerSkill | null>(null);
  // Por ahora, un turno = una persona (R1.4): la cantidad queda fija.
  const quantity = 1;
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [payAmount, setPayAmount] = useState("");
  // Sin tildar: las propinas se marcan si el comercio las ofrece, como el
  // backend y el asistente (recorrida previa a la beta, 2026-12-19).
  const [tips, setTips] = useState(false);
  const [meal, setMeal] = useState(false);
  const [urgent, setUrgent] = useState(false);
  const [dressCode, setDressCode] = useState("");
  const [city, setCity] = useState("");
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  // Dirección del local, para no pedirle la zona en cada turno (auditoría de
  // interfaz 2026-10-11, U04/B03). `changingPlace` muestra el selector para
  // publicar en otra zona.
  const {
    place: companyPlace,
    loaded: companyPlaceLoaded,
    error: companyPlaceError,
    direccionSinUbicar,
  } = useCompanyPlace(token);
  const [changingPlace, setChangingPlace] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [planLimitMessage, setPlanLimitMessage] = useState<string | null>(null);
  // Turno por texto libre (P2, auditoría de producto 2026-08-10): la IA sólo
  // PRECARGA estos mismos campos de estado — el comercio sigue revisando y
  // confirmando cada paso a mano antes de publicar. Nunca crea el turno.
  const [describeText, setDescribeText] = useState("");
  const [parsingText, setParsingText] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [missingFields, setMissingFields] = useState<string[]>([]);
  // Chequeo previo y doble confirmación (2026-12-19): si los datos los cargó
  // el asistente, el último paso muestra qué cargó y qué supuso, y no se
  // publica sin «Está todo bien» y sin la confirmación final. `chequeo` va
  // en el borrador: una recarga no lo saltea.
  const [chequeo, setChequeo] = useState<ChequeoAsistente | null>(null);
  const [confirmado, setConfirmado] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  // «Editar» desde el chequeo: el paso corregido vuelve directo al chequeo.
  const [volverAlChequeo, setVolverAlChequeo] = useState(false);
  // Dictado por voz (pedido de Julieta: "es donde más se aprovecha" un
  // asistente de IA — más rápido hablar el turno que tipearlo).
  // Lo dictado cae en el mismo renglón que lo escrito: la persona lo ve, lo
  // corrige y recién después toca «Completar». `revisarDictado` se lo recuerda
  // hasta que edita o completa (el dictado del navegador se equivoca con
  // números y horarios, y un pedido mal oído arma mal el turno).
  const [revisarDictado, setRevisarDictado] = useState(false);
  const {
    listening,
    capacidad: capacidadDictado,
    toggle: toggleDictation,
    interim: dictadoEnVivo,
    error: errorDeDictado,
  } = useVoiceDictation((transcript) => {
    setDescribeText((prev) => (prev ? `${prev} ${transcript}` : transcript).slice(0, 500));
    setRevisarDictado(true);
  });
  // Pantalla "esto es lo que sigue" (Fix 2, docs/planning/PULIDO_ROADMAP.md): se
  // guarda el id recién publicado y se navega recién cuando el comercio
  // interactúa con la pantalla (no de inmediato), a diferencia del
  // `router.push` automático que había antes.
  const [publishedShiftId, setPublishedShiftId] = useState<string | null>(null);
  // Cómo quedó al publicarlo: de acá sale a cuánta gente se le avisó.
  const [publicado, setPublicado] = useState<Shift | null>(null);
  // Una vez publicado, este montaje no vuelve a guardar el borrador: cerrar la
  // confirmación pone `publishedShiftId` en null antes de desmontar, y sin esto
  // el formulario del turno ya publicado se reescribiría en sessionStorage.
  const yaPublicado = useRef(false);

  // Primera acción significativa del comercio, no al aterrizar (ver
  // docs/reference/ACCESO_MODERNO.md): al salir de la confirmación «Turno publicado»
  // se pregunta si quiere enterarse por push apenas alguien se postule. Va en la
  // limpieza del efecto para cubrir los tres caminos (Cerrar/Escape, «Ver mi turno»
  // y Atrás, que desmonta la pantalla sin pasar por ningún botón) y recién al
  // cerrar: con las dos capas abiertas a la vez las trampas de foco se pisan.
  useEffect(() => {
    if (!publishedShiftId) return;
    return () => requestOptIn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publishedShiftId]);
  const reducedMotion = useReducedMotion();
  const { keyFor, clear: clearIdempotencyKey, reservaColgada } = useIdempotencyKeys(CLAVE_KEYS_TURNO, {
    vigenciaMs: VIGENCIA_PUBLICAR_MS,
  });
  // Un intento del asistente crea UN solo turno (2026-11-12). Publicar son
  // dos pedidos (crear el borrador y publicarlo) y cualquiera puede fallar o
  // perder la respuesta. Antes el asistente se olvidaba del borrador apenas
  // lo creaba, así que reintentar creaba otro: dos turnos iguales publicados,
  // o uno publicado y un borrador suelto en el panel. Ahora, mientras la
  // persona siga acá, el reintento retoma donde quedó:
  //  - `draft`: el borrador ya creado y los datos que tiene guardados
  //    (`saved`; `null` si una edición quedó sin respuesta y no se sabe).
  //  - `pendingCreate`: el pedido de crear que quedó sin respuesta. Se repite
  //    TAL CUAL (misma key, mismo cuerpo) para que el servidor devuelva el
  //    borrador si lo había creado; con el cuerpo cambiado respondería 422
  //    ("misma clave, pedido distinto"). Lo que cambió en el formulario va
  //    después, como edición del borrador.
  const draft = useRef<{ id: string; saved: string | null } | null>(null);
  const pendingCreate = useRef<Record<string, unknown> | null>(null);
  // El borrador retomado ya no valía y este montaje se descarta: no vuelve a
  // escribir en sessionStorage (un pedido que venía en viaje podría).
  const descartado = useRef(false);
  // `comprobarRetomado` contesta tarde (el servidor puede estar despertándose):
  // si para entonces la persona se fue de la pantalla no se toca nada, y si ya
  // está cargando otro turno encima no se le borra lo que escribió.
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);
  const formularioAlArrancar = useRef<string | null>(null);
  const formularioAhora = useRef<string | null>(null);
  // Lo último que se guardó: `comprobarRetomado` corre con los valores del
  // render en que arrancó, que son de antes de retomar el borrador.
  const ultimaFoto = useRef<BorradorTurno | null>(null);

  // Duplicar: precarga el wizard con los datos del turno original (fechas
  // +7 días, misma hora) y lo deja listo en el último paso para revisar y
  // publicar. Sólo frontend: reusa este mismo formulario y el POST de alta.
  useEffect(() => {
    if (!duplicateId || !token) return;
    let cancelled = false;
    (async () => {
      try {
        const original = await api.get<Shift>(`/shifts/${duplicateId}`, token);
        if (cancelled) return;
        setPosition(original.position);
        const dias = diasParaDuplicar(original.start_at);
        setStartAt(argentinaISOToLocalInput(shiftDateBy(original.start_at, dias)));
        setEndAt(argentinaISOToLocalInput(shiftDateBy(original.end_at, dias)));
        setPayAmount(pesosDesdeApi(original.pay_amount));
        setTips(original.tips);
        setMeal(original.meal);
        // Si lo marcó Oído porque empezaba pronto, el nuevo no nace urgente.
        setUrgent(original.urgent && original.urgent_at == null);
        setDressCode(original.dress_code ?? "");
        setCity(original.city ?? "");
        setLatitude(original.latitude);
        setLongitude(original.longitude);
        // Abre en «Cuándo»: la fecha es lo único que casi seguro hay que
        // cambiar de un turno duplicado (G14, U060); el resto ya viene cargado.
        setStep(STEP_CUANDO);
        router.replace(urlDePaso(BASE_URL, STEP_CUANDO), { scroll: false });
        toast("Turno duplicado: elegí la fecha y revisá los datos");
      } catch (err) {
        toast(getErrorMessage(err, "No se pudo duplicar el turno"), "error");
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duplicateId, token]);

  // Precarga la ubicación con la del local. No pisa una ubicación ya elegida
  // (duplicar un turno trae la suya). Si el local no tiene coordenadas, el
  // último paso pide elegir la zona.
  useEffect(() => {
    if (!companyPlace || latitude != null) return;
    setCity(companyPlace.city);
    setLatitude(companyPlace.latitude);
    setLongitude(companyPlace.longitude);
    // Sólo al llegar el perfil: después, la ubicación la decide el comercio.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyPlace]);

  function tocar(campo: CampoTurno) {
    tocados.current.add(campo);
  }

  // Lo último que se ve en pantalla, para leerlo cuando vuelve una respuesta
  // lenta (la IA puede tardar y la persona seguir cargando mientras tanto).
  const ultimo = useRef({
    step: 0,
    valores: { position, startAt, endAt, payAmount, tips, meal, urgent, dressCode },
  });
  useEffect(() => {
    ultimo.current = {
      step,
      valores: { position, startAt, endAt, payAmount, tips, meal, urgent, dressCode },
    };
  });

  // Borrador en sessionStorage (se borra al publicar y al cerrar sesión).
  function instantanea(): BorradorTurno {
    return {
      owner,
      position,
      startAt,
      endAt,
      payAmount,
      tips,
      meal,
      urgent,
      dressCode,
      city,
      latitude,
      longitude,
      describeText,
      tocados: Array.from(tocados.current),
      servidor: draft.current,
      pendingCreate: pendingCreate.current,
      asistente: chequeo,
    };
  }
  function guardarBorrador() {
    if (!descartado.current) guardarBorradorTurno(instantanea());
  }
  useEffect(() => {
    // Sin persona (sesión vencida) no se guarda: quedaría sin dueño y al
    // volver a entrar la misma cuenta lo tomaría por ajeno.
    if (!hidratado || !user || publishedShiftId || yaPublicado.current) return;
    // La primera pasada ve el formulario tal como se retomó (o vacío).
    const foto = JSON.stringify([position, startAt, endAt, payAmount, tips, meal, urgent, dressCode, city, latitude, longitude, describeText]);
    if (formularioAlArrancar.current === null) formularioAlArrancar.current = foto;
    formularioAhora.current = foto;
    ultimaFoto.current = instantanea();
    guardarBorrador();
    // `instantanea` lee estos mismos valores.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidratado, user, publishedShiftId, owner, position, startAt, endAt, payAmount, tips, meal, urgent, dressCode, city, latitude, longitude, describeText, chequeo]);

  // Cualquier dato que cambie después de «Está todo bien» pide confirmarlo de nuevo.
  useEffect(() => {
    setConfirmado(false);
  }, [position, startAt, endAt, payAmount, tips, meal, urgent, dressCode, city, latitude, longitude]);

  // La IA completa SÓLO lo que la persona no tocó, y sólo salta de paso si
  // sigue donde estaba al pedir: una respuesta lenta no pisa lo cargado a mano
  // ni la arrastra a otra pantalla (G15, U057/U135).
  function applyParsedDraft(
    parsed: ParsedShiftDraft,
    pasoAlPedir: number,
    reemplazar = false,
    alChequeo = false
  ) {
    const actual = ultimo.current;
    const v = mezclarConIA(
      actual.valores,
      {
        position: parsed.position,
        startAt: parsed.start_at ? argentinaISOToLocalInput(parsed.start_at) : "",
        endAt: parsed.end_at ? argentinaISOToLocalInput(parsed.end_at) : "",
        payAmount: pesosDesdeApi(parsed.pay_amount),
        tips: parsed.tips,
        meal: parsed.meal,
        urgent: parsed.urgent,
        dressCode: parsed.dress_code,
      },
      tocados.current
    );
    setPosition(v.position);
    setStartAt(v.startAt);
    setEndAt(v.endAt);
    setPayAmount(v.payAmount);
    setTips(v.tips);
    setMeal(v.meal);
    setUrgent(v.urgent);
    setDressCode(v.dressCode);
    setChequeo({ supuestos: parsed.assumptions ?? [], aviso: parsed.aviso ?? null });
    setConfirmado(false);

    // Desde el asistente general (`/assistant`) se cae siempre en el chequeo
    // previo, aunque falte algo: ahí se ve qué falta y cada dato tiene su
    // «Editar».
    if (alChequeo) {
      go(STEPS.length - 1, reemplazar);
      toast("Cargamos tu pedido — revisalo antes de publicar");
      return;
    }

    // Salta directo al primer paso que todavía no está resuelto, en vez de
    // dejar el wizard en el paso 1 con todo ya completo (reporte real de
    // Julieta: "no tiene sentido, en el paso uno ya se bloquea"). Mismo
    // criterio que "Duplicar turno": el destino depende de qué falta.
    const hasWhen = resolverHorario(v.startAt, v.endAt).valido;
    const hasPay = Number(v.payAmount) > 0;
    const todo = v.position !== null && hasWhen && hasPay;
    const sigueAhi = actual.step === pasoAlPedir;
    if (sigueAhi) {
      const destino =
        v.position === null ? 0 : !hasWhen ? STEP_CUANDO : !hasPay ? 2 : STEPS.length - 1;
      if (destino !== actual.step) go(destino, reemplazar);
    }

    toast(
      !sigueAhi
        ? "Completamos lo que no habías cargado — revisá los datos"
        : todo
          ? "Completamos todo — revisá la zona y publicá"
          : "Completamos lo que pudimos — seguí desde donde quedó"
    );
  }

  async function parseWithAI() {
    if (!token || !describeText.trim()) return;
    setRevisarDictado(false);
    setParseError(null);
    setMissingFields([]);
    setParsingText(true);
    const pasoAlPedir = ultimo.current.step;
    try {
      const draft = await api.post<ParsedShiftDraft>(
        "/shifts/parse-text",
        { text: describeText.trim() },
        token
      );
      applyParsedDraft(draft, pasoAlPedir);
      // Preguntar lo que falta en vez de dejar al comercio adivinar por qué
      // el wizard frenó donde frenó (Julieta, 2026-08-17: "si algo no se
      // dijo, que pregunte qué falta para poder completar"). El backend
      // manda la lista ya en palabras; acá sólo se arma la frase.
      setMissingFields(draft.missing ?? []);
    } catch (err) {
      setParseError(getErrorMessage(err, "No pudimos interpretar el texto. Completá los datos a mano."));
    } finally {
      setParsingText(false);
    }
  }

  // Al montar (cuando ya se sabe quién es la persona), una sola vez:
  //  - Handoff del asistente (AIAssistantBar, fuera del wizard): ya parseó el
  //    texto con IA en otra pantalla y manda el draft guardado; se aplica y se
  //    limpia el rastro (storage + querystring) para que un refresh no lo
  //    reaplique.
  //  - Duplicar: manda sobre cualquier borrador viejo.
  //  - Si no, se retoma el borrador de esta pestaña (BK-7DCC7E4AB945): el
  //    formulario, el turno ya creado en el servidor y el pedido pendiente, con
  //    las mismas keys de idempotencia. El paso sale de `?paso=`, sin saltear
  //    pasos incompletos.
  useEffect(() => {
    if (hidratado || !user) return;
    setHidratado(true);
    if (searchParams.get("ai") === "1") {
      borrarBorradorTurno();
      let raw: string | null = null;
      try {
        raw = sessionStorage.getItem(AI_SHIFT_DRAFT_STORAGE_KEY);
        sessionStorage.removeItem(AI_SHIFT_DRAFT_STORAGE_KEY);
      } catch {
        // Sin almacenamiento no hay draft que aplicar.
      }
      router.replace(BASE_URL, { scroll: false });
      if (!raw) return;
      try {
        applyParsedDraft(JSON.parse(raw) as ParsedShiftDraft, 0, true, true);
      } catch {
        // Draft corrupto/inesperado: no rompe el wizard, el comercio completa a mano.
      }
      return;
    }
    if (duplicateId) {
      borrarBorradorTurno();
      return;
    }
    const b = leerBorradorTurno(owner);
    if (!b) {
      if (pasoUrl > 0) router.replace(BASE_URL, { scroll: false });
      return;
    }
    setPosition(b.position);
    setStartAt(b.startAt);
    setEndAt(b.endAt);
    setPayAmount(pesosDesdeApi(b.payAmount));
    setTips(b.tips);
    setMeal(b.meal);
    setUrgent(b.urgent);
    setDressCode(b.dressCode);
    setCity(b.city);
    setLatitude(b.latitude);
    setLongitude(b.longitude);
    setDescribeText(b.describeText);
    setChequeo(b.asistente ?? null);
    tocados.current = new Set(b.tocados);
    draft.current = b.servidor;
    pendingCreate.current = b.pendingCreate;
    // Con chequeo previo el último paso se alcanza aunque falte algo: es
    // donde se ve qué falta.
    const paso =
      b.asistente && pasoUrl === STEPS.length - 1
        ? pasoUrl
        : pasoAlcanzable(pasoUrl, [
            b.position !== null,
            resolverHorario(b.startAt, b.endAt).valido,
            Number(b.payAmount) > 0,
          ]);
    setStep(paso);
    if (paso !== pasoUrl) router.replace(urlDePaso(BASE_URL, paso), { scroll: false });
    if (b.servidor && token) void comprobarRetomado(b.servidor.id);
    // Una sola vez: el resto de las dependencias se lee en ese momento.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // El borrador retomado está atado a un turno del servidor que pudo dejar de
  // ser borrador mientras tanto: se publicó o se canceló desde el Panel, en
  // otra pestaña o en otro dispositivo. Si pasó, este formulario es el de un
  // turno que ya salió: se suelta y el asistente arranca de cero. Antes se
  // retomaba igual, y cargar otro turno encima cambiaba el publicado
  // (2026-12-26). Sin red no se sabe: lo ataja la misma comprobación al
  // publicar. Un borrador borrado (404) sigue como estaba: se conserva el
  // formulario y el próximo intento crea otro.
  async function comprobarRetomado(id: string) {
    let enServidor: Shift;
    try {
      enServidor = await api.getFresco<Shift>(`/shifts/${id}`, token);
    } catch {
      return;
    }
    // Sólo con un estado a la vista que no sea borrador: descartar lo cargado
    // por una respuesta rara sería peor que retomarlo. Si la persona ya se fue
    // de la pantalla no se toca nada (la próxima vez se vuelve a mirar), y si
    // mientras tanto lo resolvió «Publicar» no hay nada que soltar.
    if (typeof enServidor?.status !== "string" || enServidor.status === "borrador") return;
    if (!montado.current || draft.current?.id !== id) return;
    if (formularioAhora.current !== formularioAlArrancar.current) {
      // Ya está cargando otro turno encima: lo escrito se queda, sin atar al
      // turno que salió. El próximo «Publicar» crea uno nuevo.
      clearIdempotencyKey("create-shift");
      clearIdempotencyKey(id);
      pendingCreate.current = null;
      draft.current = null;
      if (ultimaFoto.current) {
        guardarBorradorTurno({ ...ultimaFoto.current, servidor: null, pendingCreate: null });
      }
      toast(avisoDelBorradorRetomado(enServidor.status));
      return;
    }
    descartado.current = true;
    borrarBorradorTurno();
    toast(avisoDelBorradorRetomado(enServidor.status));
    empezarDeNuevo();
  }

  // El navegador cambió el paso (Atrás/Adelante): la pantalla lo sigue.
  useEffect(() => {
    if (!hidratado || pasoUrl === step) return;
    // Con el turno ya publicado «Atrás» no vuelve a un paso del asistente: se
    // va al panel (adonde lleva «Ver mi turno»), sin depender del largo del
    // historial. Al desmontar se ofrece el aviso de notificaciones.
    if (publishedShiftId) {
      router.replace("/shifts");
      return;
    }
    const paso =
      chequeo && pasoUrl === STEPS.length - 1
        ? pasoUrl
        : pasoAlcanzable(pasoUrl, [position !== null, horario.valido, Number(payAmount) > 0]);
    setDir(paso > step ? 1 : -1);
    setStep(paso);
    if (paso !== pasoUrl) router.replace(urlDePaso(BASE_URL, paso), { scroll: false });
    // Sólo reacciona a un cambio de la dirección.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pasoUrl, hidratado]);

  // Cambiar de paso pasa por la guarda (U006): el botón de acción ocupa
  // siempre el mismo lugar, y el segundo toque de un doble toque sobre
  // «Continuar» caería sobre «Publicar turno» y publicaría sin revisar.
  const tapGuard = useTapGuard();
  const idMotivoPie = useId();

  function go(next: number, reemplazar = false) {
    if (next === STEPS.length - 1) setVolverAlChequeo(false);
    setDir(next > step ? 1 : -1);
    setStep(next);
    const url = urlDePaso(BASE_URL, next);
    if (reemplazar) {
      router.replace(url, { scroll: false });
    } else {
      router.push(url, { scroll: false });
    }
  }

  // Elegir el puesto avanza solo: el botón Continuar quedaba debajo de la
  // grilla, fuera de pantalla en celulares (auditoría de interfaz 2026-10-11,
  // U02). La grilla es `memo`: recibe un callback estable que lee siempre la
  // versión más nueva de esta lógica, así tipear en «Describí tu turno» no la
  // vuelve a dibujar entera.
  const elegirPuestoRef = useRef<(skill: WorkerSkill) => void>(() => {});
  useEffect(() => {
    elegirPuestoRef.current = (skill) =>
      void tapGuard.run(() => {
        tocar("position");
        setPosition(skill);
        go(1);
      });
  });
  const elegirPuesto = useCallback((skill: WorkerSkill) => elegirPuestoRef.current(skill), []);

  function goGuarded(next: number) {
    void tapGuard.run(() => go(next));
  }

  // Sin ubicación el turno no aparece en el mapa ni se puede avisar a gente
  // cerca (auditoría de interfaz 2026-10-11, B03): el último paso la exige.
  const hasPlace = latitude != null && longitude != null;
  const usingCompanyPlace =
    !changingPlace &&
    companyPlace != null &&
    latitude === companyPlace.latitude &&
    longitude === companyPlace.longitude;
  // El horario con la regla del servidor (inicio no pasado, 1 a 16 h) y el fin
  // de «21:00 a 02:00» resuelto al día siguiente (G14).
  const horario = resolverHorario(startAt, endAt);
  const canNext =
    (step === 0 && position !== null) ||
    (step === STEP_CUANDO && horario.valido) ||
    (step === 2 && Number(payAmount) > 0) ||
    (step === 3 && hasPlace);

  // «Me falta saber…» se dice donde la persona está: el wizard salta de paso
  // al completar con IA, y en el paso 0 el aviso quedaba fuera de vista (U061).
  // En el paso 0 lo muestra el recuadro de «Describí tu turno».
  // Se apaga cuando la persona completa a mano lo que este paso pedía.
  const resueltoAca =
    (step === STEP_CUANDO && horario.valido) ||
    (step === 2 && Number(payAmount) > 0) ||
    (step === 3 && hasPlace);
  const avisoFalta =
    step > 0 && missingFields.length > 0 && !resueltoAca ? (
      <p role="status" className="mt-2 rounded-[var(--radius-card)] bg-warning-tint px-3 py-2 text-sm font-medium text-warning-text">
        Me falta saber {missingFields.join(", ")}. Completalo acá.
      </p>
    ) : null;

  // Duración del turno, derivada de inicio/fin (feedback de Julieta 2026-08-06:
  // "no se entiende si es 1 día o más"). Se muestra en vivo en el paso "Cuándo"
  // y habilita el equivalente por hora del paso "Pago" ("¿es por hora o por
  // turno?"). Null mientras falte un extremo o el rango sea inválido.
  const durationMinutes = horario.minutos;
  // Un turno es UNA sola jornada de trabajo: de 1 a 16 horas (G14), y fuera de
  // ese rango el mensaje aparece al lado del campo (`horario.errorFin`).
  //
  // El rango en texto ya NO se arma acá: cada campo muestra su propio día en
  // palabras (`ShiftDayHint`), que es donde se comete el error y donde hay que
  // avisarlo. `formatShiftRange` sigue usándose más abajo, en la vista previa
  // de escritorio, donde sí hace falta el rango completo en una línea.
  // Por qué «Continuar» está gris, en una línea sobre el botón: nunca queda
  // gris sin decir qué falta (G14, U060). Los errores del horario además salen
  // al lado de su campo.
  // Desde «Editar» el botón vuelve al chequeo igual: el motivo queda como aviso.
  const paraSeguir = volverAlChequeo ? "" : " para seguir";
  const motivoBloqueo =
    step === 0 && position === null
      ? `Elegí un puesto${paraSeguir}.`
      : step === STEP_CUANDO && !horario.valido
        ? startAt === ""
          ? `Elegí cuándo empieza el turno${paraSeguir}.`
          : endAt === ""
            ? `Elegí cuándo termina el turno${paraSeguir}.`
            : `Corregí el horario${paraSeguir}.`
        : step === 2 && !(Number(payAmount) > 0)
          ? `Escribí cuánto pagás${paraSeguir}.`
          : null;
  const ultimoPaso = step === STEPS.length - 1;
  const lugarPedido = (usingCompanyPlace && companyPlace ? companyPlace.label : city) || null;
  const payAmountNum = Number(payAmount);
  const inicioIso = horario.valido ? localInputToArgentinaISO(startAt) : null;
  const finIso = horario.valido ? localInputToArgentinaISO(horario.fin) : null;
  const extras = [
    tips ? "Con propinas" : "Sin propinas",
    meal ? "Comida del personal" : null,
    urgent ? "Urgente" : null,
    dressCode.trim() ? `Vestimenta: ${dressCode.trim()}` : null,
  ].filter((e): e is string => e !== null);
  const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);
  // Lo cargado se muestra aunque el horario todavía no cierre (2026-12-20:
  // con el fin vacío, el Día y el Desde figuraban «Falta completar» aunque el
  // inicio estaba cargado). Lo que falta o está mal va en `falta`.
  const inicioVisible = startAt ? localInputToArgentinaISO(startAt) : null;
  const finVisible = endAt ? localInputToArgentinaISO(horario.fin || endAt) : null;
  const faltaInicio = startAt === "" ? "Cuándo empieza" : horario.errorInicio ? "Un horario válido" : null;
  const renglonesChequeo: RenglonChequeo[] = [
    {
      clave: "puesto",
      etiqueta: "Puesto",
      valor: position ? SKILL_LABELS[position] : null,
      falta: position ? null : "El puesto",
      onEditar: () => editarDesdeChequeo(0),
    },
    {
      clave: "dia",
      etiqueta: "Día",
      valor: inicioVisible ? mayuscula(formatShiftDayLong(inicioVisible)) : null,
      detalle: horario.errorInicio,
      falta: faltaInicio,
      onEditar: () => editarDesdeChequeo(STEP_CUANDO),
    },
    {
      clave: "desde",
      etiqueta: "Desde",
      valor: inicioVisible ? formatShiftTime(inicioVisible) : null,
      falta: faltaInicio,
      onEditar: () => editarDesdeChequeo(STEP_CUANDO),
    },
    {
      clave: "hasta",
      etiqueta: "Hasta",
      valor: finVisible
        ? `${formatShiftTime(finVisible)}${inicioVisible && argentinaDateOf(finVisible) !== argentinaDateOf(inicioVisible) ? " del día siguiente" : ""}`
        : null,
      detalle:
        horario.errorFin ?? (durationMinutes != null ? `Jornada de ${formatDuration(durationMinutes)}` : null),
      falta: endAt === "" ? "Cuándo termina" : horario.errorFin ? "Un horario válido" : null,
      onEditar: () => editarDesdeChequeo(STEP_CUANDO),
    },
    {
      clave: "pago",
      etiqueta: "Pago",
      valor: payAmountNum > 0 ? formatArs(payAmountNum) : null,
      falta: payAmountNum > 0 ? null : "El pago",
      onEditar: () => editarDesdeChequeo(2),
    },
    {
      clave: "extras",
      etiqueta: "Extras",
      valor: extras.join(" · "),
      onEditar: () => editarDesdeChequeo(2),
    },
    // La zona se elige arriba, en este mismo paso: sin «Editar».
    { clave: "donde", etiqueta: "Dónde", valor: hasPlace ? lugarPedido : null, falta: hasPlace ? null : "La zona" },
  ];
  // Chequeo previo: lo que falta sale de los mismos renglones que se ven
  // (`faltanDe`), con lo cargado AHORA: se va apagando al completar.
  const faltan = faltanDe(renglonesChequeo);
  const conChequeo = chequeo !== null;
  const puedePublicar = hasPlace && (!conChequeo || (confirmado && faltan.length === 0));
  const motivoPublicar = !hasPlace
    ? "Elegí la zona del turno para publicar."
    : !conChequeo
    ? null
    : faltan.length > 0
      ? "Completá lo que falta para publicar."
      : !confirmado
        ? "Marcá «Está todo bien» para publicar."
        : null;
  function editarDesdeChequeo(paso: number) {
    void tapGuard.run(() => {
      setVolverAlChequeo(true);
      go(paso);
    });
  }
  // El pie del formulario. En el celular va debajo de la hoja; en la compu,
  // adentro de la última tarjeta, con «Paso N de 4» y el motivo a la izquierda.
  const pie = (
    <div data-pie data-paso={step} className={esCompu ? "pie-compu" : "pt-3"}>
      {esCompu ? (
        <p className="pie-compu-texto">
          Paso {step + 1} de {STEPS.length}
          {!ultimoPaso && motivoBloqueo && (
            <>
              {" · "}
              <span id={idMotivoPie} data-testid="motivo-continuar">{motivoBloqueo}</span>
            </>
          )}
          {ultimoPaso && motivoPublicar && (
            <>
              {" · "}
              <span id={idMotivoPie} data-testid="motivo-publicar">{motivoPublicar}</span>
            </>
          )}
        </p>
      ) : (
        !ultimoPaso &&
        motivoBloqueo && (
          <p id={idMotivoPie} className="mb-2 text-center text-sm text-ink-soft" data-testid="motivo-continuar">
            {motivoBloqueo}
          </p>
        )
      )}
      {!esCompu && ultimoPaso && motivoPublicar && (
        <p id={idMotivoPie} className="mb-2 text-center text-sm text-ink-soft" data-testid="motivo-publicar">
          {motivoPublicar}
        </p>
      )}
      {!ultimoPaso ? (
        <Button
          fullWidth={!esCompu}
          size="lg"
          className={esCompu ? "boton-compu boton-compu-ambar min-w-[220px]" : undefined}
          // Desde «Editar» se vuelve al chequeo aunque el paso quede a medias:
          // todo lo cargado se conserva y el chequeo dice qué falta.
          disabled={(!canNext && !volverAlChequeo) || tapGuard.locked}
          // El motivo va sobre el botón (en la compu, a la izquierda): G14, U060.
          aria-describedby={!canNext && motivoBloqueo ? idMotivoPie : undefined}
          onClick={() => {
            foco.current = esCompu;
            goGuarded(volverAlChequeo ? STEPS.length - 1 : step + 1);
          }}
        >
          {volverAlChequeo ? "Volver al chequeo" : "Continuar"}
        </Button>
      ) : (
        <Button
          fullWidth={!esCompu}
          size="lg"
          className={esCompu ? "boton-compu boton-compu-ambar min-w-[220px]" : undefined}
          loading={submitting && !confirmando}
          textoCargando="Publicando…"
          disabled={!puedePublicar || tapGuard.locked}
          aria-describedby={!puedePublicar && motivoPublicar ? idMotivoPie : undefined}
          // Con chequeo previo, «Publicar» pide la confirmación final.
          onClick={conChequeo ? () => setConfirmando(true) : publish}
        >
          Publicar turno
        </Button>
      )}
    </div>
  );
  // La cabeza de la tarjeta del formulario (pasos 2 a 4): la pregunta del paso.
  const cabezaPaso = esCompu && (
    <div className="tarjeta-compu-cabeza">
      <h2 className="tarjeta-compu-titulo" data-paso-titulo tabIndex={-1}>
        {PREGUNTAS[step]}
      </h2>
    </div>
  );
  const claseVuelta = esCompu
    ? "vuelta-compu boton-compu boton-compu-sec disabled:opacity-50"
    : "boton-vidrio h-10 w-10 shrink-0 disabled:opacity-50";
  const payPerHour =
    durationMinutes != null && durationMinutes > 0 && Number(payAmount) > 0
      ? Math.round(Number(payAmount) / (durationMinutes / 60))
      : null;

  async function publish() {
    if (!token || position === null) return;
    // El horario se pudo volver inválido después de pasar por «Cuándo» (pasó
    // el tiempo, o se tocó desde otro lado): se vuelve a ese paso.
    if (!horario.valido) {
      setConfirmando(false);
      go(STEP_CUANDO);
      return;
    }
    setSubmitting(true);
    const payload = {
      position,
      quantity,
      start_at: localInputToArgentinaISO(startAt),
      end_at: localInputToArgentinaISO(horario.fin),
      pay_amount: payAmount,
      currency: "ARS",
      tips,
      meal,
      urgent,
      dress_code: dressCode || null,
      // La dirección exacta sólo viaja si el turno es en el local (lo que dice
      // el resumen: «Así lo van a ver»). En otra zona elegida a mano no hay
      // calle, y no se arrastra la del local.
      address: usingCompanyPlace ? (companyPlace?.address ?? null) : null,
      city: city || null,
      latitude,
      longitude,
    };
    try {
      // Hubo un intento antes de este toque (un turno ya creado, o un pedido
      // de crear que quedó sin respuesta): ese turno pudo publicarse o
      // cancelarse por otro lado mientras tanto.
      const habiaIntento = draft.current !== null || pendingCreate.current !== null;
      let current = draft.current;
      if (!current) {
        // Idempotencia (D3, auditoría de producto/UI 2026-08-09): key estable
        // por intento del asistente (no por-turno: el turno todavía no existe
        // en el primer intento). Un reintento tras un corte que sí llegó a
        // crear el turno recibe el mismo borrador, no uno nuevo.
        const habiaPendiente = pendingCreate.current !== null;
        const createBody = pendingCreate.current ?? payload;
        pendingCreate.current = createBody;
        // Se guarda ANTES de mandar: si la respuesta se pierde y la página se
        // recarga, el reintento repite este mismo pedido con la misma key.
        const keyCrear = keyFor("create-shift");
        guardarBorrador();
        let created: { id: string };
        try {
          created = await api.post<{ id: string }>(
            "/shifts",
            createBody,
            token,
            undefined,
            keyCrear
          );
        } catch (err) {
          // La key quedó colgada en el servidor: el próximo toque manda lo que
          // está en pantalla, con otra.
          if (reservaColgada("create-shift", err)) {
            pendingCreate.current = null;
            guardarBorrador();
            toast(
              "No pudimos confirmar el intento anterior. Tocá de nuevo para publicar y después mirá en tu Panel que no haya quedado un borrador repetido.",
              "error",
              9000
            );
            return;
          }
          // Si no se sabe si el borrador se creó (`noSeSabe`), el pedido queda
          // pendiente para repetirlo igual. Un «no» del servidor es definitivo:
          // el próximo intento sale con el formulario corregido. El 429 y el
          // «servidor ocupado» no dicen nada de un intento anterior en duda.
          const unresolved =
            noSeSabe(err) ||
            (habiaPendiente && (isServerBusy(err) || (err instanceof ApiError && err.status === 429)));
          if (!unresolved) {
            pendingCreate.current = null;
            clearIdempotencyKey("create-shift");
            guardarBorrador();
          }
          throw err;
        }
        current = { id: created.id, saved: JSON.stringify(createBody) };
        draft.current = current;
        pendingCreate.current = null;
        guardarBorrador();
      }
      // Si la persona cambió algo después de un intento que no terminó, el
      // borrador se pone al día antes de publicar: se publica lo que está
      // viendo en el resumen, no lo que había cuando se creó.
      const wanted = JSON.stringify(payload);
      // Un turno que no nació en este mismo toque se mira antes de tocarlo:
      // si ya no es un borrador, guardarle el formulario sería editar un
      // turno publicado (el servidor lo permite mientras nadie esté asignado:
      // es «Editar» del Panel) y a quien se postuló le cambiaría lo que
      // aceptó. Pasaba al volver a «Publicar turno» después de publicar el
      // borrador desde el Panel (2026-12-26).
      if (habiaIntento) {
        const enServidor = await api.getFresco<Shift>(`/shifts/${current.id}`, token);
        if (descartado.current) return;
        const queHacer = queHacerConElTurnoRetomado(enServidor.status, current.saved === wanted);
        if (queHacer !== "seguir") {
          clearIdempotencyKey("create-shift");
          clearIdempotencyKey(current.id);
          pendingCreate.current = null;
          draft.current = null;
          if (queHacer === "ya_publicado") {
            // Es el turno del resumen y ya está publicado: se muestra la
            // confirmación con lo que tiene el servidor, sin mandar nada.
            borrarBorradorTurno();
            yaPublicado.current = true;
            setPublicado(enServidor);
            setPublishedShiftId(current.id);
          } else {
            // Se conserva el formulario, ya sin atar a ese turno: el próximo
            // «Publicar» crea uno nuevo.
            guardarBorrador();
            toast(avisoAlPublicarRetomado(enServidor.status), "error", 9000);
          }
          return;
        }
      }
      if (current.saved !== wanted) {
        // Hasta que el servidor confirme no se sabe qué quedó guardado: si la
        // respuesta se pierde, el próximo intento vuelve a guardar.
        current.saved = null;
        guardarBorrador();
        await api.put(`/shifts/${current.id}`, payload, token);
        current.saved = wanted;
        guardarBorrador();
      }
      // Idempotencia (product/IDEMPOTENCIA_SPEC.md): protege el POST de
      // publicación en sí (el borrador ya tiene un id propio, así que la key
      // es por-turno). Si el primer publicar llegó y se perdió la respuesta,
      // el servidor devuelve la que ya dio en vez de publicar de nuevo.
      let publicadoAhora: Shift;
      try {
        publicadoAhora = await api.post<Shift>(
          `/shifts/${current.id}/publish`,
          undefined,
          token,
          undefined,
          keyFor(current.id)
        );
      } catch (err) {
        if (reservaColgada(current.id, err)) {
          toast("No pudimos confirmar el intento anterior. Tocá de nuevo para publicar.", "error", 9000);
          return;
        }
        // Ya estaba publicado (el intento anterior terminó mientras tanto):
        // no es un error, se muestra la confirmación.
        if (!(err instanceof ApiError && err.status === 400 && /ya está publicado/i.test(err.message))) {
          throw err;
        }
        publicadoAhora = await api.getFresco<Shift>(`/shifts/${current.id}`, token);
      }
      // Recién acá terminó el intento: las keys y el borrador se sueltan
      // cuando todo el paso salió bien, no entre un pedido y el otro.
      clearIdempotencyKey("create-shift");
      clearIdempotencyKey(current.id);
      draft.current = null;
      borrarBorradorTurno();
      // El pedido de notificaciones no se hace acá sino al cerrar la confirmación
      // (efecto de `publishedShiftId`, más arriba).
      // Reemplaza el toast + redirect inmediato por la pantalla "esto es lo
      // que sigue" (Fix 2): el `router.push` queda a cargo de esa pantalla.
      yaPublicado.current = true;
      medir("turno_publicado", { origen: "turno" });
      setPublicado(publicadoAhora);
      setPublishedShiftId(current.id);
    } catch (err) {
      // El borrador que se retomó tras una recarga ya no existe en el servidor
      // (se borró o se publicó desde otro lado): el próximo intento crea uno.
      if (err instanceof ApiError && err.status === 404 && draft.current) {
        clearIdempotencyKey(draft.current.id);
        // También la key y el pedido de crear: con la misma key el servidor
        // devolvería la respuesta guardada, con el id muerto, y daría 404 sin fin.
        clearIdempotencyKey("create-shift");
        pendingCreate.current = null;
        draft.current = null;
        guardarBorrador();
      }
      // El 402 sólo lo da publicar (tope o plan sin pagar): el turno ya quedó
      // creado como borrador y se puede publicar más tarde desde el panel una
      // vez que se mejore el plan (ver /shifts).
      if (isPlanLimitError(err)) {
        setPlanLimitMessage(getErrorMessage(err));
      } else if (isEmailNotConfirmed(err)) {
        // Falta confirmar el email: el aviso con «Reenviar mail» ya se abrió
        // (`components/EmailSinConfirmar.tsx`). Lo cargado no se pierde.
      } else {
        toast(getErrorMessage(err, "No se pudo publicar"), "error");
      }
    } finally {
      setSubmitting(false);
      setConfirmando(false);
    }
  }

  const resumenEnUnaLinea = [
    position ? SKILL_LABELS[position] : null,
    inicioIso && finIso
      ? `${formatShiftDayLong(inicioIso)}, ${formatShiftTime(inicioIso)} → ${formatShiftTime(finIso)}`
      : null,
    payAmountNum > 0 ? formatArs(payAmountNum) : null,
    lugarPedido,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className={`${LETRAS_APP} estilo-suave pagina-compu lienzo-compu mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col px-4 pt-4 md:min-h-0 lg:min-h-[calc(100dvh-var(--chrome-top))]`}>
    <div className="pantalla-compu flex flex-1 flex-col">
      {/* La dirección suave (ADR-0028, 2026-11-19; Julieta eligió «la hoja
          sobre el cielo» entre varias pruebas: sin cielo «sigue pareciendo muy
          plano», con filetes y sombra dura «muy duro»). Arriba el cielo con la
          vuelta, los pasos con palabras tachando lo hecho y la pregunta del
          paso en letra grande; abajo, la hoja blanca con el paso. Antes,
          barritas de progreso en ámbar y el título en serif adentro de cada
          paso. */}
      {/* ADR-0032: desde `md` el cielo es una franja de borde a borde y la hoja mide la grilla; desde `lg` el formulario (7 columnas) y la vista previa (5) comparten la hoja, sin hueco entre los dos (revisión del 2026-11-30, R6: antes el formulario se cortaba en 640 px; en tablet sigue ese tope). El contenedor pegado de la vista previa tiene lugar para la sombra de la tarjeta: con 8 px la recortaba y se veía una caja gris. */}
      {/* ADR-0033 (2026-12-01): desde `lg` el cielo es el encabezado de una fila sobre el lienzo (`.cielo-compu`: la vuelta, «Publicar turno» con la bajada del paso y, a la derecha, los pasos como pastillas) y la hoja deja de serlo (`.hoja-tarjetas`): el formulario va en tarjetas de 8 columnas y «Tu turno» en 4. */}
      <div className="app-cielo cielo-franja cielo-compu -mx-4 -mt-4 px-4 pb-14 pt-4 md:mx-0 md:mt-0 md:pt-5">
      <div className="flex items-center gap-3 lg:contents">
        {step > 0 ? (
          <button
            // Si vino de «Editar» en el chequeo, la vuelta es al chequeo y no al
            // paso anterior: antes llevaba hasta el primer paso (2026-12-20).
            onClick={() => goGuarded(volverAlChequeo && !ultimoPaso ? STEPS.length - 1 : step - 1)}
            disabled={tapGuard.locked}
            aria-label="Atrás"
            className={claseVuelta}
          >
            <ChevronLeftIcon size={18} />
          </button>
        ) : (
          <button
            onClick={() => router.push("/shifts")}
            aria-label="Cerrar"
            className={claseVuelta}
          >
            <ChevronLeftIcon size={18} />
          </button>
        )}
        <PasosTachados active={step} labels={STEPS} tono="cielo" pastillas className="cola-compu min-w-0 flex-1" />
      </div>
      <h1 className="titulo-pantalla encabezado-compu-titulo mt-5 break-words">
        {esCompu ? "Publicar turno" : PREGUNTAS[step]}
      </h1>
      {avisoFalta}
      <p className="encabezado-compu-bajada mt-1.5 text-sm">
        {step === 3 && !(usingCompanyPlace && companyPlace) ? BAJADA_ZONA : BAJADAS[step]}
      </p>
      </div>


      {/* Pasos */}
      <div className="hoja hoja-grilla hoja-tarjetas grilla-compu -mx-4 -mt-8 flex flex-1 flex-col px-4 pb-4 pt-1 md:mx-0 md:flex-none md:px-6 lg:grid lg:grid-cols-12 lg:items-start lg:gap-x-6 2xl:gap-x-8">
      <div data-testid="publicar-formulario" className="flex flex-1 flex-col md:max-w-[640px] lg:col-span-8 lg:max-w-none">
      {/* `-mx-4 px-4 pb-6`: la caja recorta (la animación de un paso al otro) y
          cortaba las sombras de las teclas y de la tarjeta. Desde `lg` la
          sombra de las tarjetas pide 24 px de aire a cada lado y abajo, y 20
          arriba (que el `-mt-5` devuelve para que la tarjeta arranque a la
          altura del costado). */}
      <div className="relative -mx-4 flex-1 overflow-hidden px-4 pb-6 pt-5 lg:-ml-6 lg:-mr-5 lg:-mt-5 lg:pl-6 lg:pr-5 lg:pb-10">
        <AnimatePresence mode="wait" custom={dir}>
          <motion.div
            key={step}
            custom={dir}
            initial={reducedMotion ? false : { opacity: 0, x: dir * 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: reducedMotion ? 0 : dir * -40 }}
            transition={reducedMotion ? { duration: 0 } : { duration: 0.25 }}
            className="h-full"
          >
            {step === 0 && (
              <div>
                {esCompu && <h2 className="sr-only">{PREGUNTAS[0]}</h2>}
                {/* Turno por texto libre (P2, auditoría de producto 2026-08-10):
                    la IA sólo PRECARGA los pasos siguientes — nunca publica nada
                    sola, el comercio revisa y confirma cada paso a mano. */}
                <div className="nota-ayuda tarjeta-compu tarjeta-cielo p-4">
                  <div className="tarjeta-compu-cabeza">
                    <p className="tarjeta-compu-titulo flex items-center gap-1.5 text-sm font-semibold text-ink">
                      {!esCompu && <LogoGlyph size={14} color="var(--color-primary-text)" />} Describilo y lo completamos
                    </p>
                    <span className="pastilla-compu pastilla-compu-blanca hidden">Asistente</span>
                  </div>
                  <div className="relative mt-2 lg:mt-0">
                    <textarea
                      value={describeText}
                      onChange={(e) => {
                        setDescribeText(e.target.value);
                        setRevisarDictado(false);
                      }}
                      rows={3}
                      maxLength={LIMITES.pedidoAsistente}
                      placeholder="Ej: necesito un mozo el sábado a la noche, se paga 45000"
                      className={`campo w-full resize-none rounded-[var(--radius-input)] px-3.5 py-2.5 text-sm text-ink outline-none ${
                        "pr-10"
                      }`}
                    />
                    {(capacidadDictado.puedeIntentar || listening) && (
                      <button
                        type="button"
                        onClick={toggleDictation}
                        aria-label={listening ? "Detener dictado" : "Dictar por voz"}
                        aria-pressed={listening}
                        className={`absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full transition ${
                          listening
                            ? "animate-pulse bg-danger text-white"
                            : "bg-card text-ink-soft ring-1 ring-line"
                        }`}
                      >
                        {listening ? <MicOffIcon size={14} /> : <MicIcon size={14} />}
                      </button>
                    )}
                  </div>
                  {!sePuedeUsar(capacidadDictado.estado) && (
                    <ComoHabilitarlo
                      capacidad="microfono"
                      lectura={capacidadDictado}
                      alternativa="escribí el pedido"
                      className="mt-1.5 text-xs text-ink-soft"
                    />
                  )}
                  <div className="mt-2 flex items-center justify-between gap-2">
                    {listening ? (
                      <p role="status" className="min-w-0 text-xs font-semibold text-primary-text">
                        Escuchando…
                        {dictadoEnVivo && (
                          <span data-testid="dictado-en-vivo" className="font-normal text-ink-soft">
                            {" "}
                            «{dictadoEnVivo}»
                          </span>
                        )}
                      </p>
                    ) : errorDeDictado && errorDeDictado !== "permiso" ? (
                      <p role="status" data-testid="dictado-error" className="text-xs text-danger-text">
                        {mensajeDeErrorDeDictado(errorDeDictado)}
                      </p>
                    ) : revisarDictado && describeText.trim() && !parsingText && !parseError ? (
                      <p role="status" data-testid="dictado-revisar" className="text-xs font-medium text-warning-text">
                        Revisá lo que escuchamos y corregilo si hace falta.
                      </p>
                    ) : parsingText ? (
                      <OidoLoader size="sm" label="Leyendo tu pedido…" />
                    ) : parseError ? (
                      <p className="text-xs text-danger-text">{parseError}</p>
                    ) : (
                      // Falta algo para publicar: se pregunta en vez de dejar
                      // al comercio adivinar por qué el wizard frenó donde
                      // frenó. En ámbar (no rojo): no es un error, es una
                      // pregunta — lo que sí se entendió ya quedó precargado.
                      missingFields.length > 0 && (
                        <p className="text-xs font-medium text-warning-text">
                          Me falta saber {missingFields.join(", ")}. Completalo abajo.
                        </p>
                      )
                    )}
                    {/* Liso y no ámbar: el ámbar de la pantalla es «Continuar». */}
                    <Button
                      type="button"
                      size="sm"
                      variant="surface"
                      className={esCompu ? "boton-compu boton-compu-vidrio ml-auto" : "ml-auto"}
                      disabled={!describeText.trim()}
                      loading={parsingText}
                      onClick={parseWithAI}
                    >
                      Completar
                    </Button>
                  </div>
                </div>

                <div className="tarjeta-compu mt-7 lg:mt-5">
                  <div className="tarjeta-compu-cabeza">
                    <p className="tarjeta-compu-titulo text-body font-bold text-ink">O elegí el puesto</p>
                    <span className="pastilla-compu hidden">{WORKER_SKILLS.length} rubros</span>
                  </div>
                  <RejillaPuestos position={position} locked={tapGuard.locked} onPick={elegirPuesto} />
                  {esCompu && pie}
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="tarjeta-compu">
                {cabezaPaso}
                {/* `text-ink` NO es decorativo: sin él, el input hereda la
                    tinta del lienzo (oscura en los dos temas) y adentro de una
                    tarjeta oscura queda texto oscuro sobre fondo oscuro —
                    ILEGIBLE. Julieta lo reportó como "en el modo oscuro cuando
                    ponés la hora no se ve" (2026-09-16). Es la deuda F1
                    (inputs crudos fuera del sistema de tokens); el `TextField`
                    del Design System ya lo trae, estos dos no lo tenían. */}
                <div className="mt-6 flex flex-col gap-4 lg:mt-0 lg:grid lg:grid-cols-2 lg:gap-5">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-semibold text-ink">Inicio</span>
                    <input
                      type="datetime-local"
                      value={startAt}
                      onChange={(e) => {
                        tocar("startAt");
                        setStartAt(e.target.value);
                        // «De 21:00 a 02:00»: el fin pasa solo al día siguiente.
                        setEndAt((fin) => finConDiaResuelto(e.target.value, fin));
                      }}
                      aria-invalid={horario.errorInicio ? true : undefined}
                      aria-describedby={horario.errorInicio ? "error-inicio" : undefined}
                      className="campo min-h-[48px] rounded-[var(--radius-input)] px-4 text-body text-ink"
                    />
                    {horario.errorInicio && (
                      <p id="error-inicio" role="alert" className="text-sm font-semibold text-danger-text">
                        {horario.errorInicio}
                      </p>
                    )}
                    <ShiftDayHint value={startAt} />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-semibold text-ink">Fin</span>
                    <input
                      type="datetime-local"
                      value={endAt}
                      onChange={(e) => {
                        tocar("endAt");
                        setEndAt((fin) => finConDiaResuelto(startAt, e.target.value, fin));
                      }}
                      aria-invalid={horario.errorFin ? true : undefined}
                      aria-describedby={horario.errorFin ? "error-fin" : undefined}
                      className="campo min-h-[48px] rounded-[var(--radius-input)] px-4 text-body text-ink"
                    />
                    {horario.errorFin ? (
                      <p id="error-fin" role="alert" className="text-sm font-semibold text-danger-text">
                        {horario.errorFin}
                      </p>
                    ) : (
                      <ShiftDayHint value={horario.fin} alDiaSiguiente={horario.alDiaSiguiente || terminaAlDiaSiguiente(startAt, horario.fin)} />
                    )}
                  </label>
                </div>
                {/* Antes este bloque repetía el rango completo en dd/mm. Ahora
                    cada campo ya dice su día en palabras justo debajo, así que
                    repetirlo acá era decir lo mismo dos veces con peor formato.
                    Queda sólo el dato DERIVADO, que es el que no está en ningún
                    otro lado: cuántas horas dura la jornada. */}
                {durationMinutes != null && (
                  <div className="chip-suave mt-3">
                    <ClockIcon size={15} className="text-ink-soft" />
                    Jornada de {formatDuration(durationMinutes)}
                  </div>
                )}
                {esCompu && pie}
              </div>
            )}

            {step === 2 && (
              <div className="tarjeta-compu">
                {cabezaPaso}
                <div className="foco-contenedor campo mt-6 flex lg:mt-0 lg:max-w-md items-center gap-2 rounded-[var(--radius-input)] px-4">
                  <span className="text-2xl font-bold text-ink-soft">$</span>
                  <PesosInput
                    aria-label="Pago por la jornada, en pesos"
                    value={payAmount}
                    onChange={(monto) => {
                      tocar("payAmount");
                      setPayAmount(monto);
                    }}
                    placeholder="48.000"
                    focoContenedor
                    className="min-h-[56px] w-full bg-transparent text-2xl font-extrabold text-ink outline-none"
                  />
                </div>
                {payPerHour != null && durationMinutes != null && (
                  <p className="mt-2 text-sm text-ink-soft">
                    ≈ {formatArs(payPerHour)} por hora
                    <span> · jornada de {formatDuration(durationMinutes)}</span>
                  </p>
                )}
                <div className="mt-5 flex flex-col gap-3">
                  <Toggle label="Acepta propinas" checked={tips} onChange={(v) => {
                      tocar("tips");
                      setTips(v);
                    }} />
                  <Toggle
                    label="Incluye comida del personal"
                    checked={meal}
                    onChange={(v) => {
                      tocar("meal");
                      setMeal(v);
                    }}
                    icon={<UtensilsIcon size={16} className="text-ink-soft" />}
                  />
                  <Toggle
                    label="Urgente"
                    checked={urgent}
                    onChange={(v) => {
                      tocar("urgent");
                      setUrgent(v);
                    }}
                    icon={<FlameIcon size={16} className="text-danger-text" />}
                  />
                </div>
                <div className="mt-5">
                  <TextField
                    label="Vestimenta (opcional)"
                    value={dressCode}
                    onChange={(v) => {
                      tocar("dressCode");
                      setDressCode(v);
                    }}
                    placeholder="Ej: camisa negra"
                    maxLength={LIMITES.codigoVestimenta}
                  />
                </div>
                {esCompu && pie}
              </div>
            )}

            {step === 3 && (
              <div className="tarjeta-compu">
                {cabezaPaso}
                {usingCompanyPlace && companyPlace ? (
                  <>
                    <div className="campo mt-5 flex lg:mt-0 items-center gap-3 rounded-[var(--radius-input)] px-4 py-3">
                      <MapPinIcon size={18} className="shrink-0 text-primary-text" />
                      <span className="min-w-0 flex-1 text-sm font-semibold text-ink">
                        {companyPlace.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => setChangingPlace(true)}
                        className="min-h-[44px] shrink-0 px-2 text-sm font-semibold text-primary-text underline"
                      >
                        Cambiar
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    {/* Sin dirección del local (por ejemplo, la cuenta de
                        «Explorar sin cuenta»): se dice por qué pide la zona y
                        dónde se carga, para no pedirla en cada turno. */}
                    {companyPlaceLoaded && !companyPlaceError && !companyPlace && (
                      <p data-testid="local-sin-direccion" className="mt-5 text-sm text-ink-soft lg:mt-0">
                        {direccionSinUbicar ? (
                          <>
                            No pudimos ubicar la dirección de tu local ({direccionSinUbicar}): elegí la
                            zona o{" "}
                            <Link href="/profile/edit" className="font-semibold text-primary-text underline">
                              revisala en tu perfil
                            </Link>
                            .
                          </>
                        ) : (
                          <>
                            Tu local no tiene la dirección cargada: elegí la zona o{" "}
                            <Link href="/profile/edit" className="font-semibold text-primary-text underline">
                              cargala en tu perfil
                            </Link>
                            .
                          </>
                        )}
                      </p>
                    )}
                    <div className="mt-5 lg:mt-0">
                      <LocationPicker
                        initialCity={city}
                        onSelect={(loc: LocationSelection) => {
                          tocar("place");
                          setCity(loc.city);
                          setLatitude(loc.latitude);
                          setLongitude(loc.longitude);
                        }}
                      />
                    </div>
                    {city && hasPlace && (
                      <p className="chip-suave mt-3">
                        <MapPinIcon size={15} /> {city}
                      </p>
                    )}
                    {!hasPlace && (
                      <p className="mt-3 text-sm text-ink-soft">
                        Elegí la zona para poder avisar a gente cerca.
                      </p>
                    )}
                  </>
                )}
                {/* El pedido como lo van a ver, con el pago grande. Siempre
                    cuándo es, también en el celular (donde la vista previa
                    lateral no se ve): G14, U060. */}
                {chequeo && (
                  <PreChequeoAsistente
                    className="mt-6"
                    aviso={chequeo.aviso}
                    renglones={renglonesChequeo}
                    supuestos={chequeo.supuestos}
                    confirmado={confirmado}
                    onConfirmar={setConfirmado}
                  />
                )}
                <PedidoTarjeta
                  className={chequeo ? "hidden" : "mt-6 lg:hidden"}
                  apunte="Así lo van a ver"
                  position={position}
                  startIso={horario.valido ? localInputToArgentinaISO(startAt) : null}
                  endIso={horario.valido ? localInputToArgentinaISO(horario.fin) : null}
                  durationMinutes={durationMinutes}
                  place={(usingCompanyPlace && companyPlace ? companyPlace.label : city) || null}
                  quantity={quantity}
                  payAmount={Number(payAmount || 0)}
                  tips={tips}
                  meal={meal}
                  dressCode={dressCode}
                  urgent={urgent}
                />
                {esCompu && pie}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Acción: en la compu el pie va adentro de la última tarjeta. */}
      {!esCompu && pie}
      </div>

      {/* Vista previa (lg+): antes el wizard quedaba como una tarjeta angosta
          flotando en el medio de la pantalla en desktop, sin ningún uso del
          espacio de los costados. En vez de sólo ensanchar el formulario (no
          tiene sentido estirar inputs/botones táctiles a todo el ancho), se
          suma este panel fijo al lado con lo mismo que ya se mostraba recién
          en el resumen del último paso — visible desde el principio, se va
          completando a medida que el comercio avanza. */}
      <div className="hidden lg:col-span-4 lg:block lg:self-stretch">
        {/* «Tu turno» (ADR-0033): una tarjeta a la altura de su contenido, pegada arriba
            al recorrer el formulario. Sin contenedor con scroll ni márgenes
            negativos (ese contenedor dibujaba la caja gris). */}
        <div data-testid="publicar-costado" className="tarjeta-compu tarjeta-compu-pegada">
          <div className="tarjeta-compu-cabeza">
            <h2 className="tarjeta-compu-titulo">Tu turno</h2>
            <span className="pastilla-compu">
              Paso {step + 1} de {STEPS.length}
            </span>
          </div>
          <PedidoTarjeta
            aria-label="Vista previa del turno"
            position={position}
            startIso={startAt && (horario.valido ? horario.fin : endAt) ? localInputToArgentinaISO(startAt) : null}
            endIso={
              startAt && (horario.valido ? horario.fin : endAt)
                ? localInputToArgentinaISO(horario.valido ? horario.fin : endAt)
                : null
            }
            durationMinutes={durationMinutes}
            place={lugarPedido}
            quantity={quantity}
            payAmount={payAmountNum > 0 ? payAmountNum : null}
            tips={tips}
            meal={meal}
            dressCode={dressCode}
            urgent={urgent}
          />
          <dl className="renglones-compu mt-3">
            <div>
              <dt>Puesto</dt>
              <dd data-falta={position ? undefined : ""}>{position ? SKILL_LABELS[position] : "En el paso 1"}</dd>
            </div>
            <div>
              <dt>Cuándo</dt>
              <dd className="first-letter:uppercase" data-falta={horario.valido ? undefined : ""}>
                {horario.valido
                  ? `${formatShiftDayLong(localInputToArgentinaISO(startAt))} · ${formatShiftTime(localInputToArgentinaISO(startAt))} → ${formatShiftTime(localInputToArgentinaISO(horario.fin))}`
                  : "En el paso 2"}
              </dd>
            </div>
            <div>
              <dt>Dónde</dt>
              <dd data-falta={lugarPedido ? undefined : ""}>{lugarPedido ?? "En el paso 4"}</dd>
            </div>
            <div>
              <dt>Pago</dt>
              <dd data-falta={payAmountNum > 0 ? undefined : ""}>
                {payAmountNum > 0 ? formatArs(payAmountNum) : "En el paso 3"}
              </dd>
            </div>
          </dl>
          {urgent && (
            <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft">
              <FlameIcon size={13} className="text-danger-text" /> Se muestra como urgente en la lista de turnos
            </p>
          )}
        </div>
      </div>
      </div>
    </div>

      <PlanLimitModal
        open={planLimitMessage !== null}
        message={planLimitMessage}
        onClose={() => {
          setPlanLimitMessage(null);
          // El borrador ya existe: lo puede publicar desde el panel cuando
          // mejore el plan (o si el límite se liberó al empezar un mes nuevo).
          router.push("/shifts");
        }}
      />

      <ConfirmarPublicacion
        open={confirmando}
        titulo="¿Publicamos este turno?"
        resumen={resumenEnUnaLinea}
        publicando={submitting}
        onPublicar={publish}
        onClose={() => {
          if (!submitting) setConfirmando(false);
        }}
      />

      <ShiftPublishedNextSteps
        open={publishedShiftId !== null}
        turno={publicado}
        onClose={() => {
          setPublishedShiftId(null);
          router.push("/shifts");
        }}
        onViewShift={() => {
          const id = publishedShiftId;
          setPublishedShiftId(null);
          if (id) router.push(`/shifts/${id}/candidates`);
        }}
      />
    </div>
  );
}


/** La grilla de puestos del primer paso. Va aparte y con `memo` para que
 * tipear en «Describí tu turno» no la redibuje (medido en
 * docs/reference/RENDIMIENTO.md). */
const RejillaPuestos = memo(function RejillaPuestos({
  position,
  locked,
  onPick,
}: {
  position: WorkerSkill | null;
  locked: boolean;
  onPick: (skill: WorkerSkill) => void;
}) {
  // Fichas rectas con el nombre, como los oficios de la bienvenida; el
  // elegido, lleno en azul hondo (dirección «con relieve», 2026-11-19).
  // Antes, tarjetas redondeadas con un ícono por puesto: Julieta los vio
  // «muy genéricos», y la brocha queda para los títulos.
  return (
    <div className="mt-3 grid grid-cols-2 gap-3 lg:mt-0 lg:grid-cols-5">
      {WORKER_SKILLS.map((skill) => {
        const active = position === skill;
        return (
          <motion.button
            key={skill}
            whileTap={{ scale: 0.97 }}
            disabled={locked}
            aria-pressed={active}
            onClick={() => onPick(skill)}
            className="tecla inline-flex min-h-[52px] items-center justify-center gap-1.5 px-3 py-2.5 text-center text-sm font-semibold text-ink disabled:opacity-60"
          >
            {active && <CheckIcon size={15} className="shrink-0" />}
            {SKILL_LABELS[skill]}
          </motion.button>
        );
      })}
    </div>
  );
});

