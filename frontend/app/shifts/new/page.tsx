"use client";

import { Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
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
  hayBorradorTurno,
  leerBorradorTurno,
  mezclarConIA,
  queHacerConElTurnoRetomado,
  type BorradorTurno,
  type CampoTurno,
  type ChequeoAsistente,
  type ConflictoTurno,
} from "@/lib/borrador-turno";
import { EL_PAGO_SOLO_SUBE } from "@/lib/lo-acordado";
import { getErrorMessage, isNotFound, isPlanLimitError } from "@/lib/errors";
import { ParsedShiftDraft, SKILL_LABELS, Shift, WorkerSkill } from "@/lib/types";
import {
  argentinaDateOf,
  argentinaISOToLocalInput,
  formatDuration,
  formatShiftDayLong,
  formatShiftTime,
  localInputToArgentinaISO,
} from "@/lib/datetime";
import { armarCuando, hoyEnArgentina, partesDe, sumarDias, type Cuando } from "@/lib/cuando";
import { useEsCompu } from "@/lib/use-es-compu";
import { useHoy } from "@/lib/use-hoy";
import { diasParaDuplicar, resolverHorario } from "@/lib/turno-horario";
import { barrioDe, ESTADOS, type Local } from "@/lib/locales";
import {
  diasPedidos,
  esRechazoDelLugar,
  localPorDefecto,
  motivoDelLocal,
  ultimoPagoDe,
  ultimoPedido,
} from "@/lib/pedir-turno";
import ComoHabilitarlo from "@/components/ComoHabilitarlo";
import { sePuedeUsar } from "@/lib/capacidades";
import { mensajeDeErrorDeDictado, useVoiceDictation } from "@/lib/use-voice-dictation";
import { AI_SHIFT_DRAFT_STORAGE_KEY } from "@/lib/use-ai-assistant";
import PlanLimitModal from "@/components/subscription/PlanLimitModal";
import ShiftPublishedNextSteps from "@/components/ShiftPublishedNextSteps";
import { camposDelSupuesto, conflictosDelTexto } from "@/lib/conflictos-turno";
import PreChequeoAsistente, {
  ConfirmarPublicacion,
  faltanDe,
  type RenglonChequeo,
} from "@/components/PreChequeoAsistente";
import AlmanaqueEvento from "@/components/evento/AlmanaqueEvento";
import ComandaEvento from "@/components/evento/ComandaEvento";
import HojaLocal from "@/components/company/HojaLocal";
import { Pastilla } from "@/components/admin/PiezasPersonas";
import Horas from "@/components/turno/Horas";
import { CuadroDelPuesto, HojaLugar, HojaPago, HojaPuestoTurno } from "@/components/turno/HojasDelTurno";
import {
  BloqueNegro,
  Button,
  CuadroMas,
  CuadroPapel,
  HojaDeCarga,
  Modal,
  OidoLoader,
  PasosTachados,
  Renglon,
  RenglonCampo,
  Renglones,
  RenglonLlave,
  useToast,
} from "@/components/ui";
import { formatearPesos, pesosDesdeApi } from "@/lib/pesos";
import almanaque from "@/components/almanaque/almanaque.module.css";
import delEvento from "@/components/evento/evento.module.css";
import piezas from "@/components/ui/piezas.module.css";
import estilos from "@/components/turno/pedir.module.css";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  CoinsIcon,
  FlameIcon,
  MapPinIcon,
  MicIcon,
  MicOffIcon,
  OrejaIcon,
  PencilIcon,
  ShirtIcon,
  UtensilsIcon,
} from "@/components/icons";
import { useTapGuard } from "@/lib/use-tap-guard";
import { LIMITES } from "@/lib/limites";
import { LETRAS_APP } from "@/lib/letras";
import { formatArs } from "@/lib/format";
import { medir } from "@/lib/analitica";
import { cn } from "@/lib/cn";

// Dos pantallas, con la forma de «Publicar para un evento» (dibujo 15): «El
// turno» (el día en el almanaque y un renglón por dato, que vienen como la
// última vez) y «Publicar» (la comanda y los extras).
const STEPS = ["El turno", "Publicar"];
const PREGUNTAS = ["¿Qué necesitás?", "¿Publicamos?"];
const BAJADAS = ["Cada turno es para una persona: para varias, creá un evento.", "Revisalo y publicalo."];
const PASO_PUBLICAR = STEPS.length - 1;
const BASE_URL = "/shifts/new";

type Hoja = "puesto" | "pago" | "horario" | "lugar" | "local" | "palabras" | null;

const SIN_CUANDO: Cuando = { dia: "", entra: "", sale: "" };

// Duplicar un turno (frontend puro, ver spec de crecimiento): movemos el
// horario +7 días (o más, si el original es viejo: `diasParaDuplicar`)
// manteniendo la misma hora de pared en Argentina.
function shiftDateBy(iso: string, days: number): string {
  const date = new Date(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
}

const partesDelTurno = (turno: Pick<Shift, "start_at" | "end_at">) =>
  partesDe(argentinaISOToLocalInput(turno.start_at), argentinaISOToLocalInput(turno.end_at));

const NOTA_DEL_DIA = "Entendí que es el ";

/** Un valor del chequeo, como se lee: «martes 5», «$45.000». */
function enPalabras(campo: ConflictoTurno["campo"], valor: string) {
  if (campo === "position") return SKILL_LABELS[valor as WorkerSkill] ?? valor;
  if (campo === "payAmount") return formatArs(Number(valor));
  if (campo !== "dia") return valor;
  const largo = formatShiftDayLong(localInputToArgentinaISO(`${valor}T12:00`));
  return `${largo.split(/[ ,]/)[0]} ${Number(valor.slice(8))}`;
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
  const hoy = useHoy();
  // En la compu el pie vive adentro del paso (que se desmonta al cambiar): si
  // el paso se cambió con su botón, el foco vuelve al botón del paso nuevo.
  const foco = useRef(false);
  const searchParams = useSearchParams();
  const duplicateId = searchParams.get("duplicate");
  // El paso va en la dirección: «Atrás» del navegador vuelve al paso anterior.
  const pasoUrl = pasoDeUrl(searchParams.get("paso"), STEPS.length - 1);

  const [step, setStep] = useState(0);
  // Cada paso arranca arriba: así la pantalla nueva (y su pie) quedan a la
  // vista y no bajo la barra ni bajo el aviso del asistente.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);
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
  // El día y las horas que se tocan; de acá salen el inicio y el fin.
  const [cuando, setCuando] = useState<Cuando>(SIN_CUANDO);
  const { inicio: startAt, fin: endAt } = armarCuando(cuando);
  const [payAmount, setPayAmount] = useState("");
  // Sin tildar: las propinas se marcan si el comercio las ofrece, como el
  // backend y el asistente (recorrida previa a la beta, 2026-12-19).
  const [tips, setTips] = useState(false);
  const [meal, setMeal] = useState(false);
  // Lo marcado; lo que vale es `urgent` (ver `urgenteDe`).
  const [urgentePuesto, setUrgent] = useState(false);
  const [dressCode, setDressCode] = useState("");
  // El local elegido (ADR-0063). `null` = el que corresponde por defecto.
  const [locationId, setLocationId] = useState<string | null>(null);
  // Los locales del comercio: `null` = todavía no llegaron.
  const [locales, setLocales] = useState<Local[] | null>(null);
  const [errorDeLocales, setErrorDeLocales] = useState<"sin_perfil" | "fallo" | null>(null);
  // Si el servidor exige un local validado. Sin respuesta, apagado: la regla
  // la aplica igual el servidor.
  const [obligatorio, setObligatorio] = useState(false);
  // Lo que contestó el servidor al publicar, si era por el lugar.
  const [errorDeLugar, setErrorDeLugar] = useState<string | null>(null);
  // Los turnos del comercio: la última vez y los días ya pedidos.
  const [mios, setMios] = useState<Shift[] | null>(null);
  // Un turno que se empieza de cero (ni borrador, ni duplicado, ni asistente)
  // viene como el último publicado.
  const [deCero, setDeCero] = useState(false);
  const [puestoDeLaUltima, setPuestoDeLaUltima] = useState(false);
  // Qué quedó puesto «como la última vez»: si el asistente no lo trae, el
  // chequeo lo dice.
  const deLaUltima = useRef<Set<CampoTurno>>(new Set());
  // Hay algo propio que guardar: lo que trajo la última vez, sin tocar nada,
  // no es un turno «a medio cargar».
  const propio = useRef(false);
  const [duplicar, setDuplicar] = useState<string | null>(null);
  const [preguntaDuplicado, setPreguntaDuplicado] = useState(false);
  const [hoja, setHoja] = useState<Hoja>(null);
  const [vezDeHoja, setVezDeHoja] = useState(0);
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
  const urgenteDe = chequeo?.urgenteDe;
  const urgenteDeOtroDia = Boolean(urgenteDe && cuando.dia && cuando.dia !== urgenteDe.dia);
  const urgent = urgenteDe && urgenteDeOtroDia ? urgenteDe.antes : urgentePuesto;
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
  // Este montaje ya escribió el borrador.
  const yaGuardado = useRef(false);
  // Lo último que se guardó: `comprobarRetomado` corre con los valores del
  // render en que arrancó, que son de antes de retomar el borrador.
  const ultimaFoto = useRef<BorradorTurno | null>(null);


  const cargarLocales = useCallback(() => {
    if (!token) return;
    setErrorDeLocales(null);
    api
      .getFresco<Local[]>("/companies/me/locations", token)
      .then((lista) => setLocales(lista))
      // 404: todavía no cargó su comercio.
      .catch((err) => setErrorDeLocales(isNotFound(err) ? "sin_perfil" : "fallo"));
    // Si no contesta (o es un servidor de antes), la regla se toma apagada.
    api
      .getFresco<{ locales_validados_obligatorio: boolean }>("/shifts/publish-rules", token)
      .then((reglas) => setObligatorio(reglas?.locales_validados_obligatorio === true))
      .catch(() => {});
  }, [token]);
  useEffect(() => {
    cargarLocales();
  }, [cargarLocales]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api
      .get<Shift[]>("/shifts/me", token)
      .then((lista) => {
        if (!cancelled) setMios(Array.isArray(lista) ? lista : []);
      })
      // Sin esa lista no hay «como la última vez» ni días marcados.
      .catch(() => {
        if (!cancelled) setMios([]);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const ultimoPublicado = mios ? ultimoPedido(mios) : null;
  // El local por defecto sale del último turno: hasta saber cuál fue (o que no
  // se puede saber) no se elige ninguno, para que no cambie solo.
  const local =
    locales === null
      ? null
      : (locales.find((l) => l.id === locationId) ??
        (mios === null ? null : localPorDefecto(locales, ultimoPublicado?.location_id, obligatorio)));
  const buscandoLocal = locales === null || (mios === null && !local && locales.length > 0);

  // Lo de la última vez entra en lo que está vacío y sin tocar. No inventa:
  // si nunca publicó, cada renglón invita.
  useEffect(() => {
    if (!deCero || !ultimoPublicado) return;
    setDeCero(false);
    if (chequeo !== null) return;
    const libre = (c: CampoTurno) => !tocados.current.has(c);
    const antes = partesDelTurno(ultimoPublicado);
    if (libre("position") && position === null) {
      deLaUltima.current.add("position");
      setPosition(ultimoPublicado.position);
      setPuestoDeLaUltima(true);
    }
    if (libre("payAmount") && payAmount === "") {
      deLaUltima.current.add("payAmount");
      setPayAmount(pesosDesdeApi(ultimoPublicado.pay_amount));
    }
    if (libre("startAt") && !cuando.entra) deLaUltima.current.add("startAt");
    if (libre("endAt") && !cuando.sale) deLaUltima.current.add("endAt");
    setCuando((c) => ({
      dia: c.dia,
      entra: libre("startAt") && !c.entra ? antes.entra : c.entra,
      sale: libre("endAt") && !c.sale ? antes.sale : c.sale,
    }));
    // Una sola vez, cuando llega la lista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deCero, ultimoPublicado?.id]);

  // Duplicar: precarga el formulario con los datos del turno original (fechas
  // +7 días, misma hora). Sólo frontend: reusa este mismo formulario y el POST
  // de alta.
  useEffect(() => {
    if (!duplicar || !token) return;
    let cancelled = false;
    (async () => {
      try {
        const original = await api.get<Shift>(`/shifts/${duplicar}`, token);
        if (cancelled) return;
        // Recién ahora, con el duplicado en la mano, se suelta lo que había.
        borrarBorradorTurno();
        setHidratado(true);
        propio.current = true;
        setPosition(original.position);
        const dias = diasParaDuplicar(original.start_at);
        setCuando(
          partesDe(
            argentinaISOToLocalInput(shiftDateBy(original.start_at, dias)),
            argentinaISOToLocalInput(shiftDateBy(original.end_at, dias))
          )
        );
        setPayAmount(pesosDesdeApi(original.pay_amount));
        setTips(original.tips);
        setMeal(original.meal);
        // Si lo marcó Oído porque empezaba pronto, el nuevo no nace urgente.
        setUrgent(original.urgent && original.urgent_at == null);
        setDressCode(original.dress_code ?? "");
        setLocationId(original.location_id ?? null);
        router.replace(BASE_URL, { scroll: false });
        toast("Turno duplicado: elegí la fecha y revisá los datos");
      } catch (err) {
        if (cancelled) return;
        toast(getErrorMessage(err, "No se pudo duplicar el turno"), "error");
        // No se pudo traer: sigue lo que estaba a medias, si había algo.
        setHidratado(true);
        router.replace(BASE_URL, { scroll: false });
        retomar();
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duplicar, token]);

  // Cuántas veces se cargó algo a mano: si pasó mientras la IA pensaba, la
  // persona sigue ocupada acá y no se la lleva a «Publicar».
  const aMano = useRef(0);
  function tocar(campo: CampoTurno) {
    aMano.current += 1;
    tocados.current.add(campo);
    deLaUltima.current.delete(campo);
    propio.current = true;
    if (campo === "urgent") setChequeo((c) => c && { ...c, urgenteDe: null });
    setChequeo((c) => {
      if (!c) return c;
      const conflictos = (c.conflictos ?? []).filter((x) => x.campo !== campo);
      const supuestos = c.supuestos.filter((s) => !camposDelSupuesto(s).includes(campo));
      return conflictos.length === (c.conflictos ?? []).length && supuestos.length === c.supuestos.length
        ? c
        : { ...c, conflictos, supuestos };
    });
  }

  function cambiarCuando(nuevo: Cuando) {
    if (nuevo.dia !== cuando.dia) tocar("dia");
    if (nuevo.entra !== cuando.entra) tocar("startAt");
    if (nuevo.sale !== cuando.sale) tocar("endAt");
    setCuando(nuevo);
  }

  function elegirPuesto(puesto: WorkerSkill) {
    tocar("position");
    setPuestoDeLaUltima(false);
    setPosition(puesto);
  }

  function elegirPago(monto: string) {
    tocar("payAmount");
    setPayAmount(monto);
  }

  function elegirLocal(id: string) {
    tocar("place");
    setErrorDeLugar(null);
    setLocationId(id);
  }

  // Lo último que se ve en pantalla, para leerlo cuando vuelve una respuesta
  // lenta (la IA puede tardar y la persona seguir cargando mientras tanto).
  const ultimo = useRef({
    step: 0,
    valores: { position, startAt, endAt, payAmount, tips, meal, urgent, dressCode },
    cuando,
  });
  useEffect(() => {
    ultimo.current = {
      step,
      valores: { position, startAt, endAt, payAmount, tips, meal, urgent, dressCode },
      cuando,
    };
  });

  // Borrador en sessionStorage (se borra al publicar y al cerrar sesión).
  function instantanea(): BorradorTurno {
    return {
      owner,
      position,
      startAt,
      endAt,
      cuando,
      payAmount,
      tips,
      meal,
      urgent: urgentePuesto,
      dressCode,
      locationId: locationId ?? local?.id ?? null,
      city: local?.city ?? "",
      latitude: local?.latitude ?? null,
      longitude: local?.longitude ?? null,
      describeText,
      tocados: Array.from(tocados.current),
      servidor: draft.current,
      pendingCreate: pendingCreate.current,
      asistente: chequeo,
      sinCambios: sinCambios(),
    };
  }
  // Igual que recién abierto (vacío, o como la última vez): haber tocado y
  // deshecho no deja un turno «a medio cargar».
  function sinCambios(): boolean {
    if (draft.current || pendingCreate.current || chequeo || describeText) return false;
    const antes = ultimoPublicado ? partesDelTurno(ultimoPublicado) : SIN_CUANDO;
    return (
      position === (ultimoPublicado?.position ?? null) &&
      payAmount === (ultimoPublicado ? pesosDesdeApi(ultimoPublicado.pay_amount) : "") &&
      !cuando.dia &&
      cuando.entra === antes.entra &&
      cuando.sale === antes.sale &&
      !tips &&
      !meal &&
      !urgentePuesto &&
      !dressCode &&
      (locationId === null ||
        locationId === localPorDefecto(locales ?? [], ultimoPublicado?.location_id, obligatorio)?.id)
    );
  }
  function guardarBorrador() {
    if (!descartado.current) guardarBorradorTurno(instantanea());
  }
  useEffect(() => {
    // Sin persona (sesión vencida) no se guarda: quedaría sin dueño y al
    // volver a entrar la misma cuenta lo tomaría por ajeno.
    if (!hidratado || !user || publishedShiftId || yaPublicado.current) return;
    // La primera pasada ve el formulario tal como se retomó (o vacío).
    const foto = JSON.stringify([position, cuando, payAmount, tips, meal, urgent, dressCode, locationId, describeText]);
    if (formularioAlArrancar.current === null) formularioAlArrancar.current = foto;
    formularioAhora.current = foto;
    ultimaFoto.current = instantanea();
    // Con algo ya guardado se sigue guardando: si se borra lo escrito, que no
    // quede la versión anterior.
    if (propio.current || describeText || draft.current || pendingCreate.current || chequeo || yaGuardado.current) {
      yaGuardado.current = true;
      guardarBorrador();
    }
    // `instantanea` lee estos mismos valores.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidratado, user, publishedShiftId, owner, position, cuando, payAmount, tips, meal, urgent, dressCode, locationId, local?.id, describeText, chequeo, ultimoPublicado?.id]);

  // Cualquier dato que cambie después de «Está todo bien» pide confirmarlo de nuevo.
  useEffect(() => {
    setConfirmado(false);
  }, [position, startAt, endAt, payAmount, tips, meal, urgent, dressCode, local?.id]);

  // La IA completa SÓLO lo que la persona no tocó, y sólo salta de paso si
  // sigue donde estaba al pedir: una respuesta lenta no pisa lo cargado a mano
  // ni la arrastra a otra pantalla (G15, U057/U135).
  function applyParsedDraft(
    parsed: ParsedShiftDraft,
    pasoAlPedir: number,
    aManoAlPedir: number | null = null,
    reemplazar = false,
    alChequeo = false
  ) {
    const actual = ultimo.current;
    const supuestos = parsed.assumptions ?? [];
    const v = mezclarConIA(
      actual.valores,
      {
        position: parsed.position,
        startAt: "",
        endAt: "",
        payAmount: pesosDesdeApi(parsed.pay_amount),
        tips: parsed.tips,
        meal: parsed.meal,
        urgent: parsed.urgent,
        dressCode: parsed.dress_code,
      },
      tocados.current
    );
    // El día y las horas van por separado: haber tocado el día no impide que
    // complete la hora, ni al revés.
    const de = partesDe(
      parsed.start_at ? argentinaISOToLocalInput(parsed.start_at) : "",
      parsed.end_at ? argentinaISOToLocalInput(parsed.end_at) : ""
    );
    const libre = (c: CampoTurno) => !tocados.current.has(c);
    // El día que dijo el texto, haya dicho la hora o no.
    const diaDicho = de.dia || parsed.dia_nombrado || "";
    // Lo que la persona ya puso y el texto trae distinto: se elige en el chequeo.
    const conflictos = conflictosDelTexto(
      {
        position: actual.valores.position ?? "",
        dia: actual.cuando.dia,
        startAt: actual.cuando.entra,
        endAt: actual.cuando.sale,
        payAmount: actual.valores.payAmount,
      },
      {
        position: parsed.position ?? "",
        dia: diaDicho,
        startAt: de.entra,
        endAt: de.sale,
        payAmount: pesosDesdeApi(parsed.pay_amount),
      },
      tocados.current,
      supuestos
    );
    // Un «supuse» que habla de un dato que quedó distinto de lo que dice el
    // texto no se muestra suelto (va en su renglón, si es un conflicto).
    const distinto = (c: CampoTurno) =>
      conflictos.some((x) => x.campo === c) ||
      (c === "dia" && !libre("dia") && Boolean(diaDicho) && diaDicho !== actual.cuando.dia);
    // Lo urgente del texto vale para el día en que pensó el servidor: el dicho
    // o, si no hay ninguno, hoy.
    const urgenteDelTexto = libre("urgent") && parsed.urgent ? diaDicho || hoyEnArgentina() : null;
    const sueltos = supuestos.filter((s) => !camposDelSupuesto(s).some(distinto));
    const nuevo: Cuando = {
      dia: (libre("dia") && diaDicho) || actual.cuando.dia,
      entra: (libre("startAt") && de.entra) || actual.cuando.entra,
      sale: (libre("endAt") && de.sale) || actual.cuando.sale,
    };
    propio.current = true;
    if (v.position !== actual.valores.position) setPuestoDeLaUltima(false);
    setPosition(v.position);
    setCuando(nuevo);
    setPayAmount(v.payAmount);
    setTips(v.tips);
    setMeal(v.meal);
    setUrgent(v.urgent);
    setDressCode(v.dressCode);
    const trajo: [CampoTurno, string, boolean][] = [
      ["position", "El puesto", parsed.position !== null],
      ["payAmount", "El pago", Boolean(parsed.pay_amount)],
      ["startAt", "La hora de entrada", Boolean(de.entra)],
      ["endAt", "La hora de salida", Boolean(de.sale)],
    ];
    const heredados = trajo
      .filter(([campo, , vino]) => !vino && deLaUltima.current.has(campo))
      .map(([, que]) => `${que}: como la última vez.`);
    // Sin hora, el día sale de una palabra suelta del texto: se dice cuál se
    // entendió, para corregirlo si hablaba de otra cosa.
    if (libre("dia") && !de.dia && diaDicho) {
      heredados.push(`${NOTA_DEL_DIA}${enPalabras("dia", diaDicho)}`);
    }
    trajo.forEach(([campo, , vino]) => vino && deLaUltima.current.delete(campo));
    setChequeo((antes) => {
      // Un conflicto de antes sigue si este texto no vuelve a hablar del dato.
      const dichos = { position: parsed.position, dia: diaDicho, startAt: de.entra, endAt: de.sale, payAmount: parsed.pay_amount };
      const pendientes = (antes?.conflictos ?? []).filter((c) => !dichos[c.campo]);
      // Si este texto no habla del día y sigue el que puso el anterior (la
      // persona no lo tocó), la nota que lo cuenta se queda.
      const notaAnterior =
        !diaDicho && libre("dia") ? antes?.supuestos.filter((s) => s.startsWith(NOTA_DEL_DIA)) ?? [] : [];
      return {
        urgenteDe: urgenteDelTexto
          ? { dia: urgenteDelTexto, antes: antes?.urgenteDe?.antes ?? actual.valores.urgent }
          : libre("urgent")
            ? null
            : antes?.urgenteDe,
        supuestos: [...sueltos, ...heredados, ...notaAnterior],
        aviso: parsed.aviso ?? null,
        conflictos: [...pendientes, ...conflictos],
      };
    });
    setConfirmado(false);
    // Sólo la hoja de «tus palabras»: si abrió otra mientras tanto, queda.
    setHoja((h) => (h === "palabras" ? null : h));

    // Desde el asistente general (`/assistant`) se cae siempre en el chequeo
    // previo, aunque falte algo: ahí se ve qué falta y cada dato tiene su
    // «Editar».
    if (alChequeo) {
      go(PASO_PUBLICAR, reemplazar);
      toast("Cargamos tu pedido — revisalo antes de publicar");
      return;
    }

    // Si quedó todo resuelto, pasa a «Publicar»; si no, se queda donde cada
    // renglón dice lo que falta.
    const { inicio, fin } = armarCuando(nuevo);
    const todo = v.position !== null && resolverHorario(inicio, fin).valido && Number(v.payAmount) > 0;
    const sigueAhi = actual.step === pasoAlPedir && (aManoAlPedir === null || aMano.current === aManoAlPedir);
    const hayQueElegir = conflictos.length > 0;
    // Con algo a resolver se va al chequeo, que es donde se elige.
    if (sigueAhi && (todo || hayQueElegir) && actual.step !== PASO_PUBLICAR) go(PASO_PUBLICAR, reemplazar);

    toast(
      hayQueElegir
        ? "Tu texto dice otra cosa en algo que ya habías puesto: elegí cuál queda"
        : !sigueAhi
        ? "Completamos lo que no habías cargado — revisá los datos"
        : todo
          ? "Completamos todo — revisalo y publicá"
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
    const aManoAlPedir = aMano.current;
    try {
      const draft = await api.post<ParsedShiftDraft>(
        "/shifts/parse-text",
        { text: describeText.trim() },
        token
      );
      applyParsedDraft(draft, pasoAlPedir, aManoAlPedir);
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

  function retomar() {
    const b = leerBorradorTurno(owner);
    if (!b) {
      if (pasoUrl > 0) router.replace(BASE_URL, { scroll: false });
      setDeCero(true);
      return;
    }
    propio.current = true;
    const partes = partesDe(b.startAt, b.endAt, b.cuando);
    setPosition(b.position);
    setCuando(partes);
    setPayAmount(pesosDesdeApi(b.payAmount));
    setTips(b.tips);
    setMeal(b.meal);
    setUrgent(b.urgent);
    setDressCode(b.dressCode);
    setLocationId(b.locationId ?? null);
    setDescribeText(b.describeText);
    setChequeo(b.asistente ?? null);
    tocados.current = new Set(b.tocados);
    draft.current = b.servidor;
    pendingCreate.current = b.pendingCreate;
    // Con chequeo previo el último paso se alcanza aunque falte algo: es
    // donde se ve qué falta.
    const paso =
      b.asistente && pasoUrl === PASO_PUBLICAR
        ? pasoUrl
        : pasoAlcanzable(pasoUrl, [
            b.position !== null && resolverHorario(b.startAt, b.endAt).valido && Number(b.payAmount) > 0,
          ]);
    setStep(paso);
    if (paso !== pasoUrl) router.replace(urlDePaso(BASE_URL, paso), { scroll: false });
    if (b.servidor && token) void comprobarRetomado(b.servidor.id);
  }

  // Al montar (cuando ya se sabe quién es la persona), una sola vez:
  //  - Handoff del asistente (AIAssistantBar, fuera del wizard): ya parseó el
  //    texto con IA en otra pantalla y manda el draft guardado; se aplica y se
  //    limpia el rastro (storage + querystring) para que un refresh no lo
  //    reaplique.
  //  - Duplicar: si hay un turno a medio cargar, se pregunta antes de pisarlo.
  //  - Si no, se retoma el borrador de esta pestaña (BK-7DCC7E4AB945): el
  //    formulario, el turno ya creado en el servidor y el pedido pendiente, con
  //    las mismas keys de idempotencia. El paso sale de `?paso=`, sin saltear
  //    pasos incompletos.
  useEffect(() => {
    if (hidratado || preguntaDuplicado || duplicar || !user) return;
    if (searchParams.get("ai") === "1") {
      setHidratado(true);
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
        applyParsedDraft(JSON.parse(raw) as ParsedShiftDraft, 0, null, true, true);
      } catch {
        // Draft corrupto/inesperado: no rompe el wizard, el comercio completa a mano.
      }
      return;
    }
    if (duplicateId) {
      if (hayBorradorTurno(owner)) {
        setPreguntaDuplicado(true);
        return;
      }
      setDuplicar(duplicateId);
      return;
    }
    setHidratado(true);
    retomar();
    // Una sola vez: el resto de las dependencias se lee en ese momento.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  function seguirConElQueEstaba() {
    setPreguntaDuplicado(false);
    setHidratado(true);
    router.replace(BASE_URL, { scroll: false });
    retomar();
  }

  function reemplazarPorElDuplicado() {
    setPreguntaDuplicado(false);
    setDuplicar(duplicateId);
  }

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
      chequeo && pasoUrl === PASO_PUBLICAR
        ? pasoUrl
        : pasoAlcanzable(pasoUrl, [position !== null && horario.valido && Number(payAmount) > 0]);
    setHoja(null);
    setDir(paso > step ? 1 : -1);
    setStep(paso);
    if (paso !== pasoUrl) router.replace(urlDePaso(BASE_URL, paso), { scroll: false });
    // Sólo reacciona a un cambio de la dirección.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pasoUrl, hidratado]);

  // Cambiar de paso pasa por la guarda (U006): el botón de acción ocupa
  // siempre el mismo lugar, y el segundo toque de un doble toque sobre
  // «Seguir» caería sobre «Publicar turno» y publicaría sin revisar.
  const tapGuard = useTapGuard();
  const idMotivoPie = useId();

  function go(next: number, reemplazar = false) {
    if (next === PASO_PUBLICAR) setVolverAlChequeo(false);
    setDir(next > step ? 1 : -1);
    setStep(next);
    const url = urlDePaso(BASE_URL, next);
    if (reemplazar) {
      router.replace(url, { scroll: false });
    } else {
      router.push(url, { scroll: false });
    }
  }

  function goGuarded(next: number) {
    void tapGuard.run(() => go(next));
  }

  function abrir(cual: Hoja) {
    if (cual === "local") setVezDeHoja((v) => v + 1);
    setHoja(cual);
  }

  function cerrarHoja() {
    if (listening) toggleDictation();
    setHoja(null);
  }

  // El horario con la regla del servidor (inicio no pasado, 1 a 16 h) y el fin
  // de «21:00 a 02:00» resuelto al día siguiente (G14).
  const horario = resolverHorario(startAt, endAt);
  const durationMinutes = horario.minutos;
  const payAmountNum = Number(payAmount);
  const motivoLocal = local ? motivoDelLocal(local, obligatorio) : null;

  const enfocarElDia = () => {
    const boton = document.querySelector<HTMLElement>("#turno-dia [data-fecha]");
    boton?.scrollIntoView({ block: "center" });
    boton?.focus({ preventScroll: true });
  };
  // Al renglón entero: el que no se toca (un local en revisión) igual recibe
  // el foco, para que se lea por qué no se puede seguir.
  const enfocar = (id: string) => {
    const boton = document.querySelector<HTMLElement>(`#${id} button, #${id} a[href], #${id} [tabindex]`);
    boton?.scrollIntoView({ block: "center" });
    boton?.focus({ preventScroll: true });
  };

  // Lo que falta para seguir, en el orden de la pantalla; tocar «Seguir»
  // apagado lleva ahí.
  const faltaLugar: { texto: string; ir: () => void } | null =
    buscandoLocal
      ? errorDeLocales === "sin_perfil"
        ? { texto: "Cargá tu comercio", ir: () => enfocar("turno-lugar") }
        : errorDeLocales === "fallo"
          ? { texto: "No pudimos cargar tus locales", ir: cargarLocales }
          : { texto: "Estamos buscando tu local", ir: () => enfocar("turno-lugar") }
      : !local
        ? { texto: "Cargá la dirección de tu local", ir: () => abrir("local") }
        : motivoLocal
          ? { texto: motivoLocal, ir: () => (locales.length > 1 ? abrir("lugar") : enfocar("turno-lugar")) }
          : null;
  const falta: { texto: string; ir: () => void } | null = !cuando.dia
    ? { texto: "Tocá el día", ir: enfocarElDia }
    : position === null
      ? { texto: "Elegí un puesto", ir: () => abrir("puesto") }
      : !(payAmountNum > 0)
        ? { texto: "Escribí cuánto pagás", ir: () => abrir("pago") }
        : !horario.valido
          ? { texto: cuando.entra && cuando.sale ? "Corregí el horario" : "Elegí el horario", ir: () => abrir("horario") }
          : faltaLugar;
  // El motivo del local ya es una oración entera; a los demás se les agrega
  // «para seguir» (salvo volviendo al chequeo, que sigue igual).
  const motivoSeguir = !falta
    ? null
    : falta.texto.endsWith(".")
      ? falta.texto
      : `${falta.texto}${volverAlChequeo ? "" : " para seguir"}.`;

  const ultimoPaso = step === PASO_PUBLICAR;
  const direccion = local ? local.address : null;
  const lugarDeLaComanda = local ? `${local.address}, ${barrioDe(local.city)}` : null;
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
  function editarDesdeChequeo(cual: Hoja) {
    void tapGuard.run(() => {
      setVolverAlChequeo(true);
      go(0);
      abrir(cual);
    });
  }
  const renglonesChequeo: RenglonChequeo[] = [
    {
      clave: "puesto",
      etiqueta: "Puesto",
      valor: position ? SKILL_LABELS[position] : null,
      falta: position ? null : "El puesto",
      onEditar: () => editarDesdeChequeo("puesto"),
    },
    {
      clave: "dia",
      etiqueta: "Día",
      valor: cuando.dia ? mayuscula(formatShiftDayLong(localInputToArgentinaISO(`${cuando.dia}T12:00`))) : null,
      detalle: horario.errorInicio ?? chequeo?.supuestos.find((s) => s.startsWith(NOTA_DEL_DIA)),
      falta: faltaInicio,
      onEditar: () => editarDesdeChequeo(null),
    },
    {
      clave: "desde",
      etiqueta: "Desde",
      valor: inicioVisible ? formatShiftTime(inicioVisible) : null,
      falta: faltaInicio,
      onEditar: () => editarDesdeChequeo("horario"),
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
      onEditar: () => editarDesdeChequeo("horario"),
    },
    {
      clave: "pago",
      etiqueta: "Pago",
      valor: payAmountNum > 0 ? formatArs(payAmountNum) : null,
      falta: payAmountNum > 0 ? null : "El pago",
      onEditar: () => editarDesdeChequeo("pago"),
    },
    // Los extras se cambian en este mismo paso: sin «Editar».
    { clave: "extras", etiqueta: "Extras", valor: extras.join(" · ") },
    {
      clave: "donde",
      etiqueta: "Dónde",
      valor: direccion,
      falta: local ? (motivoLocal ? "Un local validado" : null) : "El local",
      onEditar: () => editarDesdeChequeo(local ? "lugar" : "local"),
    },
  ];
  // A resolver: el renglón muestra lo que hay puesto y un toque para cada valor.
  const conflictos = chequeo?.conflictos ?? [];
  const hayConflicto = conflictos.length > 0;
  const quedarse = (campo: ConflictoTurno["campo"]) =>
    setChequeo((c) => c && { ...c, conflictos: (c.conflictos ?? []).filter((x) => x.campo !== campo) });
  const cambiarPor = ({ campo, nuevo }: ConflictoTurno) => {
    if (campo === "position") elegirPuesto(nuevo as WorkerSkill);
    else if (campo === "payAmount") elegirPago(nuevo);
    else cambiarCuando({ ...cuando, [campo === "dia" ? "dia" : campo === "startAt" ? "entra" : "sale"]: nuevo });
  };
  const campoDelRenglon = { puesto: "position", dia: "dia", desde: "startAt", hasta: "endAt", pago: "payAmount" } as const;
  for (const r of renglonesChequeo) {
    const conflicto = conflictos.find((c) => c.campo === campoDelRenglon[r.clave as keyof typeof campoDelRenglon]);
    if (!conflicto) continue;
    const { campo, nuevo } = conflicto;
    const actual = {
      position: position ?? "",
      dia: cuando.dia,
      startAt: cuando.entra,
      endAt: cuando.sale,
      payAmount,
    }[campo];
    r.valor = mayuscula(enPalabras(campo, actual));
    r.resolver = {
      dejar: { texto: `Dejar ${enPalabras(campo, actual)}`, onElegir: () => quedarse(campo) },
      cambiar: { texto: `Cambiar a ${enPalabras(campo, nuevo)}`, onElegir: () => cambiarPor(conflicto) },
      notas: conflicto.notas,
    };
  }

  // Chequeo previo: lo que falta sale de los mismos renglones que se ven
  // (`faltanDe`), con lo cargado AHORA: se va apagando al completar.
  const faltan = faltanDe(renglonesChequeo);
  const conChequeo = chequeo !== null;
  const motivoPublicar = faltaLugar
    ? faltaLugar.texto.endsWith(".")
      ? faltaLugar.texto
      : `${faltaLugar.texto} para publicar.`
    : !conChequeo
      ? null
      : hayConflicto
        ? "Elegí qué queda en lo marcado «A resolver»."
        : faltan.length > 0
        ? "Completá lo que falta para publicar."
        : !confirmado
          ? "Marcá «Está todo bien» para publicar."
          : null;
  const puedePublicar = motivoPublicar === null;

  // «Me falta saber…» se apaga cuando la persona completa a mano.
  const avisoFalta =
    missingFields.length > 0 && falta !== null ? `Me falta saber ${missingFields.join(", ")}.` : null;

  async function publish() {
    if (!token || position === null) return;
    if (!local) {
      setConfirmando(false);
      go(0);
      return;
    }
    // El horario se pudo volver inválido después de pasar por «Cuándo» (pasó
    // el tiempo, o se tocó desde otro lado): se vuelve a su renglón.
    if (!horario.valido) {
      setConfirmando(false);
      go(0);
      abrir("horario");
      return;
    }
    // Una respuesta lenta pudo cambiar el chequeo con la confirmación abierta:
    // se vuelve a mirar antes de publicar.
    if (chequeo && !puedePublicar) {
      setConfirmando(false);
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
      // El turno es en un local del comercio (ADR-0063): el servidor copia de
      // él la dirección, el barrio y el punto. Van igual, como los tiene la
      // pantalla.
      location_id: local.id,
      address: local.address,
      city: local.city,
      latitude: local.latitude,
      longitude: local.longitude,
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
      if (err instanceof ApiError && esRechazoDelLugar(err.status, err.message)) {
        // No se pierde nada: el motivo queda en el renglón del lugar.
        setErrorDeLugar(err.message);
        go(0);
        cargarLocales();
      } else if (isPlanLimitError(err)) {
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
    direccion,
  ]
    .filter(Boolean)
    .join(" · ");

  const motivo = ultimoPaso ? motivoPublicar : motivoSeguir;
  const textoMotivo = motivo && (
    <span id={idMotivoPie} data-testid={ultimoPaso ? "motivo-publicar" : "motivo-continuar"}>
      {motivo}
    </span>
  );
  const claseBoton = esCompu ? "boton-compu boton-compu-ambar min-w-[220px]" : undefined;
  const pie = (
    <div data-pie data-paso={step} className={esCompu ? "pie-compu" : ultimoPaso ? "pt-3" : piezas.pieFijo}>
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
          // Desde «Editar» se vuelve al chequeo aunque quede algo a medias:
          // todo lo cargado se conserva y el chequeo dice qué falta.
          disabled={(falta !== null && !volverAlChequeo) || tapGuard.locked}
          alTocarApagado={falta && !volverAlChequeo && !tapGuard.locked ? falta.ir : undefined}
          aria-describedby={motivo ? idMotivoPie : undefined}
          onClick={() => {
            foco.current = esCompu;
            goGuarded(volverAlChequeo ? PASO_PUBLICAR : step + 1);
          }}
        >
          {volverAlChequeo ? "Volver al chequeo" : "Seguir"}
        </Button>
      ) : (
        <Button
          fullWidth={!esCompu}
          size="lg"
          className={claseBoton}
          loading={submitting && !confirmando}
          textoCargando="Publicando…"
          disabled={!puedePublicar || tapGuard.locked}
          aria-describedby={motivo ? idMotivoPie : undefined}
          // Con chequeo previo, «Publicar» pide la confirmación final.
          onClick={conChequeo ? () => setConfirmando(true) : publish}
        >
          Publicar turno
        </Button>
      )}
      {ultimoPaso && !esCompu && <p className="mt-1.5 text-center text-xs text-ink-soft">{EL_PAGO_SOLO_SUBE}</p>}
    </div>
  );
  const claseVuelta = esCompu
    ? "vuelta-compu boton-compu boton-compu-sec disabled:opacity-50"
    : "boton-vidrio h-10 w-10 shrink-0 disabled:opacity-50";

  const roles = position
    ? [{ key: "turno", position, count: quantity, payAmount, propio: false, startAt: "", endAt: "" }]
    : [];
  const comanda = (
    <ComandaEvento unSoloTurno startAt={startAt} endAt={endAt} lugar={lugarDeLaComanda} roles={roles} />
  );

  const horarioCorto =
    cuando.entra && cuando.sale
      ? `${cuando.entra} → ${cuando.sale}${horario.valido && durationMinutes != null ? ` · ${formatDuration(durationMinutes)}` : ""}`
      : null;

  // El renglón del lugar: de un local que ya se cargó, nunca una dirección suelta.
  const pastillaDelLocal =
    local && (local.status === "validado" || obligatorio) ? (
      <Pastilla tono={ESTADOS[local.status].tono}>{ESTADOS[local.status].rotulo}</Pastilla>
    ) : undefined;
  const avisoDeLugar = errorDeLugar && (
    <span role="alert" className="block text-caption font-bold text-danger-text">
      {errorDeLugar}
    </span>
  );
  const iconoLugar = (
    <CuadroPapel>
      <MapPinIcon size={19} />
    </CuadroPapel>
  );
  const renglonLugar =
    buscandoLocal ? (
      errorDeLocales === "sin_perfil" ? (
        <Renglon
          id="turno-lugar"
          href="/profile/edit"
          icono={<CuadroMas />}
          titulo="Cargá tu comercio"
          detalle="Con el nombre y la dirección ya podés pedir"
          derecha={<ChevronRightIcon size={18} aria-hidden="true" />}
        >
          {avisoDeLugar}
        </Renglon>
      ) : errorDeLocales === "fallo" ? (
        <Renglon id="turno-lugar" onTocar={cargarLocales} icono={iconoLugar} titulo="No pudimos cargar tus locales" detalle="Tocá para reintentar" />
      ) : (
        // Reserva el lugar para que nada salte cuando lleguen.
        <li id="turno-lugar" className="min-h-[60px]">
          <span tabIndex={-1} className="sr-only">
            Estamos buscando tu local
          </span>
        </li>
      )
    ) : !local ? (
      <Renglon
        id="turno-lugar"
        data-testid="local-sin-direccion"
        aria-haspopup="dialog"
        onTocar={() => abrir("local")}
        icono={<CuadroMas />}
        titulo="Cargá la dirección de tu local"
        detalle="Los turnos se piden en un local tuyo"
        derecha={<ChevronRightIcon size={18} aria-hidden="true" />}
      >
        {avisoDeLugar}
      </Renglon>
    ) : (
      <Renglon
        id="turno-lugar"
        aria-haspopup={locales.length > 1 ? "dialog" : undefined}
        onTocar={locales.length > 1 ? () => abrir("lugar") : undefined}
        // Sin nada que tocar y sin poder seguir: el renglón se enfoca y se lee.
        {...(locales.length === 1 && motivoLocal
          ? { role: "group" as const, tabIndex: -1 as const, "aria-label": `Tu local · ${local.name}. ${motivoLocal}` }
          : {})}
        icono={iconoLugar}
        titulo={`Tu local · ${local.name}`}
        detalle={local.address}
        derecha={
          <span className="flex items-center gap-1.5">
            {pastillaDelLocal}
            {locales.length > 1 && <ChevronRightIcon size={18} aria-hidden="true" />}
          </span>
        }
      >
        {avisoDeLugar}
        {obligatorio && local.status === "rechazado" && (
          <span className="block text-caption text-danger-text">
            {local.rejection_reason}
            {locales.length === 1 && (
              <>
                {" "}
                <Link href="/profile/locales" className="inline-flex min-h-11 items-center font-bold underline">
                  Corregirlo en Tus locales
                </Link>
              </>
            )}
          </span>
        )}
      </Renglon>
    );

  return (
    <div className={`${LETRAS_APP} estilo-suave pagina-compu lienzo-compu mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col px-4 pt-4 md:min-h-0 lg:min-h-[calc(100dvh-var(--chrome-top))]`}>
      <div className="pantalla-compu flex flex-1 flex-col">
        {/* Las mismas piezas que «Publicar para un evento»: el cielo con la
            vuelta y los pasos; la hoja con el paso; en la compu, tarjetas y
            «Tu turno» al costado. */}
        <div className="app-cielo cielo-franja cielo-compu -mx-4 -mt-4 px-4 pb-8 pt-4 md:mx-0 md:mt-0 md:pb-14 md:pt-5">
          <div className="flex items-center gap-3 lg:contents">
            {/* Con «Editar» desde el chequeo, la flecha vuelve al chequeo. */}
            {step > 0 || volverAlChequeo ? (
              <button
                type="button"
                onClick={() => goGuarded(step > 0 ? 0 : PASO_PUBLICAR)}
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
            {esCompu ? "Publicar turno" : PREGUNTAS[step]}
          </h1>
          <p className="encabezado-compu-bajada mt-1.5 text-sm max-lg:hidden">{BAJADAS[step]}</p>
        </div>

        <div className="hoja hoja-grilla hoja-tarjetas grilla-compu max-md:overflow-x-clip -mx-4 -mt-4 flex flex-1 flex-col px-4 pb-4 pt-3 md:-mt-8 md:pt-5 md:mx-0 md:flex-none md:px-6 lg:grid lg:grid-cols-12 lg:items-start lg:gap-x-6 lg:pt-0 2xl:gap-x-8">
          <div data-testid="publicar-formulario" className="flex flex-1 flex-col md:max-w-[640px] lg:col-span-8 lg:max-w-none">
            <div className="flex-1 pb-2 lg:pb-10">
              <motion.div
                key={step}
                initial={reducedMotion ? false : { opacity: 0, x: dir * 40 }}
                animate={{ opacity: 1, x: 0 }}
                transition={reducedMotion ? { duration: 0 } : { duration: 0.25 }}
                className="tarjeta-compu"
              >
                {esCompu && (
                  <div className="sr-only">
                    <h2 className="tarjeta-compu-titulo outline-none" data-paso-titulo tabIndex={-1}>
                      {PREGUNTAS[step]}
                    </h2>
                  </div>
                )}

                {step === 0 && (
                  <div className={cn(delEvento.armar, "grid gap-x-7 gap-y-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start")}>
                    {hoy && hidratado ? (
                      <AlmanaqueEvento
                        id="turno-dia"
                        testId="almanaque-turno"
                        titulo="Nuevo turno"
                        pregunta="¿Para cuándo?"
                        etiqueta="Día del turno"
                        hoy={hoy}
                        dia={cuando.dia}
                        onElegir={(dia) => cambiarCuando({ ...cuando, dia })}
                        atajos={[
                          { texto: "Hoy", dia: hoy },
                          { texto: "Mañana", dia: sumarDias(hoy, 1) },
                        ]}
                        marcas={mios ? diasPedidos(mios, hoy) : undefined}
                        total={
                          cuando.dia &&
                          payAmountNum > 0 && (
                            <div className={cn(almanaque.monto, "lg:hidden")} data-testid="total-turno">
                              <b>{formatArs(payAmountNum)}</b>
                              <span>por el turno</span>
                            </div>
                          )
                        }
                      />
                    ) : (
                      // Reserva el lugar del almanaque para que nada salte.
                      <div className="min-h-[420px] rounded-[26px] bg-[#0a0a0a]" aria-hidden />
                    )}
                    <div className="flex min-w-0 flex-col">
                      <Renglones etiqueta="Contalo con tus palabras">
                        <Renglon
                          id="turno-palabras"
                          aria-haspopup="dialog"
                          onTocar={() => abrir("palabras")}
                          icono={
                            <CuadroPapel>
                              <OrejaIcon size={19} />
                            </CuadroPapel>
                          }
                          titulo="Contalo con tus palabras"
                          detalle={describeText.trim() ? `«${describeText.trim()}»` : undefined}
                          derecha={<ChevronRightIcon size={18} aria-hidden="true" />}
                        >
                          {avisoFalta && (
                            <span role="status" className="block text-caption font-bold text-warning-text">
                              {avisoFalta}
                            </span>
                          )}
                        </Renglon>
                      </Renglones>
                      <Renglones titulo="Puesto y pago">
                        <Renglon
                          id="turno-puesto"
                          aria-haspopup="dialog"
                          onTocar={() => abrir("puesto")}
                          icono={position ? <CuadroDelPuesto puesto={position} /> : <CuadroMas />}
                          titulo={position ? SKILL_LABELS[position] : "Elegí el puesto"}
                          detalle={position ? (puestoDeLaUltima ? "Como la última vez" : "1 persona") : undefined}
                          derecha={
                            <span className="flex items-center gap-1 text-sm font-bold">
                              {position && "Cambiar"}
                              <ChevronRightIcon size={18} aria-hidden="true" />
                            </span>
                          }
                        />
                        <Renglon
                          id="turno-pago"
                          aria-haspopup="dialog"
                          onTocar={() => abrir("pago")}
                          icono={
                            <CuadroPapel>
                              <span className="text-lg font-extrabold">$</span>
                            </CuadroPapel>
                          }
                          titulo={payAmountNum > 0 ? "Pago" : "Poné el pago"}
                          detalle="por el turno"
                          derecha={
                            <span className="flex items-center gap-1.5">
                              {payAmountNum > 0 && <span className={estilos.cifra}>${formatearPesos(payAmount)}</span>}
                              <PencilIcon size={16} aria-hidden="true" />
                            </span>
                          }
                        />
                      </Renglones>
                      <Renglones titulo="Horario y lugar">
                        <Renglon
                          id="turno-horario"
                          aria-haspopup="dialog"
                          onTocar={() => abrir("horario")}
                          icono={
                            <CuadroPapel>
                              <ClockIcon size={19} />
                            </CuadroPapel>
                          }
                          titulo={horarioCorto ?? "Elegí el horario"}
                          detalle={
                            horarioCorto
                              ? horario.valido && horario.fin.slice(0, 10) !== startAt.slice(0, 10)
                                ? "Termina al día siguiente"
                                : "Horario"
                              : "A qué hora entra y sale"
                          }
                          derecha={<ChevronRightIcon size={18} aria-hidden="true" />}
                        >
                          {[horario.errorInicio, horario.errorFin].filter(Boolean).map((error) => (
                            <span key={error} role="alert" className="block text-caption font-bold text-danger-text">
                              {error}
                            </span>
                          ))}
                        </Renglon>
                        {renglonLugar}
                      </Renglones>
                    </div>
                  </div>
                )}

                {step === PASO_PUBLICAR && (
                  <div className="space-y-3">
                    {avisoFalta && (
                      <p role="status" className="rounded-[var(--radius-card)] bg-warning-tint px-3 py-2 text-sm font-medium text-warning-text">
                        {avisoFalta}
                      </p>
                    )}
                    {errorDeLugar && (
                      <p role="alert" className="rounded-[var(--radius-card)] bg-warning-tint px-3 py-2 text-sm font-semibold text-warning-text">
                        {errorDeLugar}
                      </p>
                    )}
                    {/* Con chequeo previo la comanda es el chequeo; en la compu
                        está en «Tu turno», al costado. */}
                    {!chequeo && (
                      <BloqueNegro titulo="Tu turno" className="lg:hidden" data-testid="tu-turno">
                        <div data-theme="light" className={cn(delEvento.papel, estilos.ticket)}>
                          {comanda}
                        </div>
                      </BloqueNegro>
                    )}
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
                        onCambiar={(v) => {
                          tocar("tips");
                          setTips(v);
                        }}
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
                        onCambiar={(v) => {
                          tocar("meal");
                          setMeal(v);
                        }}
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
                        onCambiar={(v) => {
                          tocar("urgent");
                          setUrgent(v);
                        }}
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
                        onCambiar={(v) => {
                          tocar("dressCode");
                          setDressCode(v);
                        }}
                        placeholder="Opcional"
                        maxLength={LIMITES.codigoVestimenta}
                      />
                    </Renglones>
                    {chequeo && (
                      <PreChequeoAsistente
                        aviso={chequeo.aviso}
                        renglones={renglonesChequeo}
                        // La nota de lo urgente no se muestra para un día que no es ése.
                        supuestos={chequeo.supuestos.filter(
                          (s) =>
                            !s.startsWith(NOTA_DEL_DIA) &&
                            !(urgenteDeOtroDia && camposDelSupuesto(s).includes("urgent"))
                        )}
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

          {/* «Tu turno» (lg+): lo que se va cargando, a la vista. */}
          <aside aria-label="Resumen del turno" className="hidden lg:col-span-4 lg:block lg:self-stretch">
            <div data-testid="publicar-costado" className="tarjeta-compu tarjeta-compu-pegada">
              <div className="tarjeta-compu-cabeza">
                <h2 className="tarjeta-compu-titulo">Tu turno</h2>
                <span className="pastilla-compu">
                  Paso {step + 1} de {STEPS.length}
                </span>
              </div>
              {comanda}
              <p className="mt-2.5 flex flex-wrap gap-1.5">
                {extras.map((x) => (
                  <span key={x} className="chip-suave">
                    {x}
                  </span>
                ))}
              </p>
            </div>
          </aside>
        </div>
      </div>

      <HojaPuestoTurno abierta={hoja === "puesto"} onCerrar={cerrarHoja} puesto={position} onElegir={elegirPuesto} />

      <HojaPago
        abierta={hoja === "pago"}
        onCerrar={cerrarHoja}
        pago={payAmount}
        onPago={elegirPago}
        minutos={horario.valido ? durationMinutes : null}
        ultimo={mios && position ? ultimoPagoDe(mios, position) : null}
      />

      <HojaDeCarga
        abierta={hoja === "horario"}
        onCerrar={cerrarHoja}
        titulo="Horario"
        onGuardar={cerrarHoja}
        pie={
          <Button type="submit" fullWidth>
            Listo
          </Button>
        }
      >
        <Horas id="hoja-horario" valor={cuando} onCambiar={cambiarCuando} errores={[horario.errorInicio, horario.errorFin]} />
      </HojaDeCarga>

      {locales && (
        <HojaLugar
          abierta={hoja === "lugar"}
          onCerrar={cerrarHoja}
          locales={locales}
          elegido={local?.id ?? null}
          obligatorio={obligatorio}
          onElegir={elegirLocal}
        />
      )}

      <HojaLocal
        key={vezDeHoja}
        abierta={hoja === "local"}
        local={null}
        token={token}
        onCerrar={cerrarHoja}
        onGuardado={(guardado) => {
          setLocales((antes) => [...(antes ?? []), guardado]);
          elegirLocal(guardado.id);
          setHoja(null);
          toast(guardado.status === "en_revision" ? "Lo vamos a validar" : "Guardado");
        }}
        onBorrado={() => setHoja(null)}
        onDesactualizado={(aviso) => {
          setHoja(null);
          toast(aviso, "error");
          cargarLocales();
        }}
      />

      {/* Turno por texto libre (P2, auditoría de producto 2026-08-10): la IA
          sólo PRECARGA los datos — nunca publica nada sola. */}
      <HojaDeCarga
        abierta={hoja === "palabras"}
        onCerrar={cerrarHoja}
        titulo="Contalo con tus palabras"
        onGuardar={() => void parseWithAI()}
        pie={
          <Button type="submit" fullWidth disabled={!describeText.trim()} loading={parsingText}>
            Completarlo por mí
          </Button>
        }
      >
        <div className="flex items-center gap-2.5">
          <textarea
            value={describeText}
            onChange={(e) => {
              setDescribeText(e.target.value);
              setRevisarDictado(false);
            }}
            rows={3}
            maxLength={LIMITES.pedidoAsistente}
            aria-label="Contalo con tus palabras"
            placeholder="Ej: necesito un mozo el sábado a la noche, se paga 45000"
            className="campo min-w-0 flex-1 resize-none rounded-[var(--radius-input)] px-3.5 py-2.5 text-body text-ink outline-none"
          />
          {(capacidadDictado.puedeIntentar || listening) && (
            <button
              type="button"
              onClick={toggleDictation}
              aria-label={listening ? "Detener dictado" : "Dictar por voz"}
              aria-pressed={listening}
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-[var(--radius-relieve)] transition active:scale-95 motion-reduce:transition-none ${
                listening
                  ? "animate-pulse bg-danger text-white motion-reduce:animate-none"
                  : "bg-[var(--fino-fondo)] text-ink shadow-[var(--fino-relieve)]"
              }`}
            >
              {listening ? <MicOffIcon size={20} /> : <MicIcon size={20} />}
            </button>
          )}
        </div>
        {!sePuedeUsar(capacidadDictado.estado) && (
          <ComoHabilitarlo capacidad="microfono" lectura={capacidadDictado} alternativa="escribí el pedido" className="text-xs text-ink-soft" />
        )}
        {listening ? (
          <p role="status" className="min-w-0 text-xs font-semibold text-primary-text">
            Escuchando…
            {dictadoEnVivo && (
              <span data-testid="dictado-en-vivo" className="ph-no-capture font-normal text-ink-soft">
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
          <p role="alert" className="text-xs text-danger-text">{parseError}</p>
        ) : (
          avisoFalta && <p className="text-xs font-medium text-warning-text">{avisoFalta}</p>
        )}
      </HojaDeCarga>

      <Modal open={preguntaDuplicado} onClose={seguirConElQueEstaba} title="Tenés un turno a medio cargar">
        <p className="text-sm text-ink-soft">Si cargás el duplicado, lo que habías empezado se pierde.</p>
        <div className="mt-5 flex flex-col gap-2">
          <Button fullWidth onClick={seguirConElQueEstaba}>
            Seguir con el que estaba
          </Button>
          <Button fullWidth variant="surface" onClick={reemplazarPorElDuplicado}>
            Reemplazarlo con el duplicado
          </Button>
        </div>
      </Modal>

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
