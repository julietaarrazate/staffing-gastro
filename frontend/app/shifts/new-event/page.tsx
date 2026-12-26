"use client";

import Link from "next/link";
import { Suspense, useEffect, useId, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, ApiError, isEmailNotConfirmed } from "@/lib/api";
import { useRequireAuth } from "@/lib/use-require-auth";
import { getErrorMessage } from "@/lib/errors";
import { useIdempotencyKeys } from "@/lib/idempotency";
import { EventResult, SKILL_LABELS, WORKER_SKILLS, WorkerSkill } from "@/lib/types";
import { argentinaDateOf, argentinaISOToLocalInput, formatShiftDayLong, formatShiftTime, localInputToArgentinaISO } from "@/lib/datetime";
import { AI_EVENT_DRAFT_STORAGE_KEY, AssistantEventDraft } from "@/lib/use-ai-assistant";
import LocationPicker, { LocationSelection } from "@/components/LocationPicker";
import { useCompanyPlace } from "@/lib/company-place";
import ShiftDayHint from "@/components/ShiftDayHint";
import PreChequeoAsistente, {
  ConfirmarPublicacion,
  faltanDe,
  type RenglonChequeo,
} from "@/components/PreChequeoAsistente";
import { alcanceDelEvento } from "@/lib/alcance";
import { finConDiaResuelto, resolverHorario, terminaAlDiaSiguiente } from "@/lib/turno-horario";
import { Button, PesosInput, TextField, Toggle, useToast } from "@/components/ui";
import { pesosDesdeApi } from "@/lib/pesos";
import { ChevronLeftIcon, FlameIcon, MapPinIcon, PlusIcon, TrashIcon, UtensilsIcon } from "@/components/icons";
import { LIMITES } from "@/lib/limites";
import { EL_PAGO_SOLO_SUBE } from "@/lib/lo-acordado";
import { LETRAS_APP } from "@/lib/letras";
import { useEsCompu } from "@/lib/use-es-compu";
import { formatArs, plural } from "@/lib/format";
import { medir } from "@/lib/analitica";

interface RoleRow {
  key: string;
  position: WorkerSkill;
  count: string;
  payAmount: string;
  /** Horario propio del puesto («los bartenders desde las 18»). Apagado, usa
   *  el del evento. */
  propio: boolean;
  startAt: string;
  endAt: string;
}

function newRole(overrides?: Partial<Omit<RoleRow, "key">>): RoleRow {
  return {
    key: crypto.randomUUID(),
    position: "mozo",
    count: "1",
    payAmount: "",
    propio: false,
    startAt: "",
    endAt: "",
    ...overrides,
  };
}

const mismoInstante = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && new Date(a).getTime() === new Date(b).getTime();
const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

/**
 * Publicar para un evento (catering, boda, etc. que necesita varios roles a
 * la vez): un solo formulario con los datos compartidos + una fila por rol
 * ("3 mozos", "2 bartenders"...), en vez de repetir el wizard de un turno N
 * veces (Julieta, 2026-08-01). Cada rol se publica como turno individual
 * (`POST /shifts/events`, ver backend) y el evento se publica entero o no
 * se publica; tiene hasta 25 puestos en total (2026-12-26).
 */
export default function NewEventPage() {
  // useSearchParams exige un boundary de Suspense en build estático.
  return (
    <Suspense fallback={null}>
      <NewEventForm />
    </Suspense>
  );
}

function NewEventForm() {
  const { token } = useRequireAuth({ roles: ["employer"] });
  const router = useRouter();
  const toast = useToast();
  // La compu (ADR-0033): tarjetas, encabezado de una fila y el pie adentro de la última tarjeta.
  const esCompu = useEsCompu();
  const searchParams = useSearchParams();

  const [name, setName] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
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
  const [roles, setRoles] = useState<RoleRow[]>([newRole()]);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<EventResult | null>(null);
  const { keyFor, clear: clearIdempotencyKey } = useIdempotencyKeys();
  // Chequeo previo y doble confirmación (2026-12-19): si el evento lo cargó
  // el asistente, primero se ve el resumen con lo que supuso; «Editar» abre
  // el formulario y «Volver al chequeo» regresa. No se publica sin «Está
  // todo bien» y sin la confirmación final.
  const [chequeo, setChequeo] = useState<{ supuestos: string[] } | null>(null);
  const [vista, setVista] = useState<"chequeo" | "formulario">("formulario");
  const [confirmado, setConfirmado] = useState(false);
  const [confirmando, setConfirmando] = useState(false);

  // Handoff del asistente (AIAssistantBar): ya clasificó el pedido
  // como "crear_evento" y parseó los roles con IA en otra pantalla — lo
  // aplicamos una sola vez al montar y limpiamos el rastro (storage +
  // querystring) para que un refresh no lo reaplique. El comercio sigue
  // revisando/editando cada rol a mano antes de publicar.
  useEffect(() => {
    if (searchParams.get("ai") !== "1") return;
    const raw = sessionStorage.getItem(AI_EVENT_DRAFT_STORAGE_KEY);
    sessionStorage.removeItem(AI_EVENT_DRAFT_STORAGE_KEY);
    router.replace("/shifts/new-event");
    if (!raw) return;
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
            return newRole({
              position: role.position as WorkerSkill,
              count: String(role.quantity),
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
      setChequeo({ supuestos });
      setVista("chequeo");
      if (draft.start_at) setStartAt(argentinaISOToLocalInput(draft.start_at));
      if (draft.end_at) setEndAt(argentinaISOToLocalInput(draft.end_at));
      if (draft.dress_code) setDressCode(draft.dress_code);
      setUrgent(draft.urgent);
      setTips(draft.tips);
      setMeal(draft.meal);
      toast("Cargamos tu pedido — revisalo antes de publicar");
    } catch {
      // Draft corrupto/inesperado: no rompe el formulario, se completa a mano.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function updateRole(key: string, patch: Partial<RoleRow>) {
    setRoles((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function removeRole(key: string) {
    setRoles((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev));
  }

  // Un local con el punto en el mapa pero sin ciudad escrita no es una zona
  // completa: la ciudad es lo que se muestra y las coordenadas lo que mide la
  // cercanía, y el servidor pide las dos.
  const companyPlace = profilePlace && profilePlace.city.trim() !== "" ? profilePlace : null;
  const usingCompanyPlace = companyPlace != null && !changingPlace;
  const place = usingCompanyPlace ? companyPlace : pickedPlace;
  const city = place?.city ?? "";
  const latitude = place?.latitude ?? null;
  const longitude = place?.longitude ?? null;
  const hasPlace = place != null && city.trim() !== "";
  const totalRequested = roles.reduce((sum, r) => sum + Math.max(0, Number(r.count) || 0), 0);
  const totalPagar = roles.reduce((sum, r) => sum + Math.max(0, Number(r.count) || 0) * Math.max(0, Number(r.payAmount) || 0), 0);
  // Misma regla que /shifts/new y que el servidor (G14): cada puesto del
  // evento es un turno, así que el inicio no puede haber pasado y la jornada
  // dura de 1 a 16 horas; «de 21:00 a 02:00» termina al día siguiente.
  const horario = resolverHorario(startAt, endAt);
  const horarioDe = (r: RoleRow) => (r.propio ? resolverHorario(r.startAt, r.endAt) : null);
  const horariosPropiosBien = roles.every((r) => horarioDe(r)?.valido ?? true);
  const idMotivo = useId();
  const canSubmit =
    name.trim() !== "" &&
    horario.valido &&
    hasPlace &&
    horariosPropiosBien &&
    totalRequested <= LIMITES.puestosPorEventoMax &&
    roles.every((r) => Number(r.count) >= 1 && Number(r.payAmount) > 0);

  // Cualquier dato que cambie después de «Está todo bien» pide confirmarlo de nuevo.
  useEffect(() => {
    setConfirmado(false);
  }, [name, startAt, endAt, roles, dressCode, urgent, tips, meal, pickedPlace, changingPlace]);

  // Por qué «Publicar evento» está gris, en una línea sobre el botón (G14).
  const motivoBloqueo =
    name.trim() === ""
      ? "Escribí el nombre del evento para publicar."
      : startAt === ""
        ? "Elegí cuándo empieza el evento para publicar."
        : endAt === ""
          ? "Elegí cuándo termina el evento para publicar."
          : !horario.valido
            ? "Corregí el horario para publicar."
            : !hasPlace
              ? "Elegí la zona del evento para publicar."
              : !roles.every((r) => Number(r.count) >= 1)
                ? "Cada puesto necesita al menos una persona para publicar."
                : !roles.every((r) => Number(r.payAmount) > 0)
                  ? "Escribí cuánto se paga en cada puesto para publicar."
                  : !horariosPropiosBien
                    ? "Corregí el horario propio de un puesto para publicar."
                    : totalRequested > LIMITES.puestosPorEventoMax
                      ? `Un evento puede tener hasta ${LIMITES.puestosPorEventoMax} puestos en total. Si necesitás más, publicalo en dos eventos.`
                      : null;

  async function submit() {
    if (!token || !canSubmit) return;
    setSubmitting(true);
    try {
      // Idempotencia (D3, auditoría de producto/UI 2026-08-09): un evento
      // crea varios turnos de una sola vez (uno por rol) — sin esto, un
      // reintento tras un timeout/corte de red que sí llegó a crearlos
      // duplica el set entero, no sólo un turno.
      const created = await api.post<EventResult>(
        "/shifts/events",
        {
          name,
          start_at: localInputToArgentinaISO(startAt),
          end_at: localInputToArgentinaISO(horario.fin),
          city: city || null,
          latitude,
          longitude,
          dress_code: dressCode || null,
          urgent,
          tips,
          meal,
          roles: roles.map((r) => {
            const propio = horarioDe(r);
            return {
              position: r.position,
              count: Number(r.count),
              pay_amount: r.payAmount,
              ...(propio
                ? {
                    start_at: localInputToArgentinaISO(r.startAt),
                    end_at: localInputToArgentinaISO(propio.fin),
                  }
                : {}),
            };
          }),
        },
        token,
        undefined,
        keyFor("create-event")
      );
      clearIdempotencyKey("create-event");
      medir("turno_publicado", { origen: "evento" });
      setResult(created);
    } catch (err) {
      // Falta confirmar el email: el aviso con «Reenviar mail» ya se abrió.
      if (isEmailNotConfirmed(err)) return;
      toast(err instanceof ApiError ? err.message : getErrorMessage(err, "No se pudo publicar el evento"), "error");
    } finally {
      setSubmitting(false);
      setConfirmando(false);
    }
  }

  // --- Chequeo previo (sólo si el evento lo cargó el asistente) ---
  const enChequeo = chequeo !== null && vista === "chequeo";
  function editar(id: string) {
    setVista("formulario");
    // El formulario se muestra en el próximo dibujo: recién ahí se puede ir al campo.
    setTimeout(() => {
      const destino = document.getElementById(id);
      destino?.scrollIntoView({ block: "center" });
      destino?.querySelector<HTMLElement>("input, select")?.focus({ preventScroll: true });
    }, 60);
  }
  function volverAlChequeo() {
    setVista("chequeo");
    window.scrollTo(0, 0);
  }
  const inicioIso = horario.valido ? localInputToArgentinaISO(startAt) : null;
  const finIso = horario.valido ? localInputToArgentinaISO(horario.fin) : null;
  // En el chequeo se ve lo cargado aunque el horario todavía no cierre.
  const inicioVisible = startAt ? localInputToArgentinaISO(startAt) : null;
  const finVisible = endAt ? localInputToArgentinaISO(horario.fin || endAt) : null;
  const tramo = (desde: string, hasta: string) =>
    `${formatShiftTime(localInputToArgentinaISO(desde))} → ${formatShiftTime(localInputToArgentinaISO(hasta))}`;
  const extras = [
    tips ? "Con propinas" : "Sin propinas",
    meal ? "Comida del personal" : null,
    urgent ? "Urgente" : null,
    dressCode.trim() ? `Vestimenta: ${dressCode.trim()}` : null,
  ].filter((e): e is string => e !== null);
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
      onEditar: () => editar("evento-nombre"),
    },
    {
      clave: "dia",
      etiqueta: "Día",
      valor: inicioVisible ? mayuscula(formatShiftDayLong(inicioVisible)) : null,
      detalle: !horario.valido ? (horario.errorInicio ?? horario.errorFin ?? null) : null,
      falta: faltaHorario,
      onEditar: () => editar("evento-horario"),
    },
    {
      clave: "desde",
      etiqueta: "Desde",
      valor: inicioVisible ? formatShiftTime(inicioVisible) : null,
      falta: faltaHorario,
      onEditar: () => editar("evento-horario"),
    },
    {
      clave: "hasta",
      etiqueta: "Hasta",
      valor: finVisible
        ? `${formatShiftTime(finVisible)}${inicioVisible && argentinaDateOf(finVisible) !== argentinaDateOf(inicioVisible) ? " del día siguiente" : ""}`
        : null,
      falta: faltaHorario,
      onEditar: () => editar("evento-horario"),
    },
    ...roles.map((r): RenglonChequeo => {
      const propio = horarioDe(r);
      return {
        clave: r.key,
        etiqueta: "Puesto",
        valor: `${Number(r.count) || 0} × ${SKILL_LABELS[r.position]}`,
        detalle: [
          propio
            ? propio.valido
              ? `Horario propio: ${tramo(r.startAt, propio.fin)}`
              : "Horario propio: falta corregirlo"
            : "Horario del evento",
          Number(r.payAmount) > 0 ? `${formatArs(Number(r.payAmount))} por persona` : "Falta el pago",
        ].join(" · "),
        falta: [
          Number(r.count) >= 1 ? null : `La cantidad de ${SKILL_LABELS[r.position]}`,
          Number(r.payAmount) > 0 ? null : `El pago de ${SKILL_LABELS[r.position]}`,
          (propio?.valido ?? true) ? null : `Un horario válido para ${SKILL_LABELS[r.position]}`,
        ].filter((f): f is string => f !== null),
        onEditar: () => editar(`rol-${r.key}`),
      };
    }),
    { clave: "extras", etiqueta: "Extras", valor: extras.join(" · "), onEditar: () => editar("evento-extras") },
    {
      clave: "donde",
      etiqueta: "Dónde",
      valor: hasPlace ? (usingCompanyPlace && companyPlace ? companyPlace.label : city) : null,
      falta: hasPlace ? null : "La zona",
      onEditar: () => editar("evento-zona"),
    },
  ];
  // Lo que falta sale de los mismos renglones que se ven (`faltanDe`).
  const faltan = faltanDe(renglonesChequeo);
  const resumenEnUnaLinea = [
    name.trim(),
    plural(totalRequested, "persona", "personas"),
    inicioIso && finIso
      ? `${formatShiftDayLong(inicioIso)}, ${formatShiftTime(inicioIso)} → ${formatShiftTime(finIso)}`
      : null,
    totalPagar > 0 ? `${formatArs(totalPagar)} en pagos` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const puedePublicar = canSubmit && (chequeo === null || confirmado);
  const motivoPie = chequeo === null
    ? motivoBloqueo
    : faltan.length > 0
      ? "Completá lo que falta para publicar."
      : !confirmado
        ? "Marcá «Está todo bien» para publicar."
        : null;
  // El botón del pie: con chequeo previo, en el formulario vuelve al chequeo
  // y en el chequeo pide la confirmación final.
  // `idMotivo`: el texto del motivo de ESE pie (en la compu hay dos pies, uno
  // escondido), para atar el botón apagado con `aria-describedby`.
  const botonPie = (compu: boolean, idMotivo: string) =>
    chequeo !== null && !enChequeo ? (
      <Button
        fullWidth={!compu}
        size="lg"
        className={compu ? "boton-compu boton-compu-ambar min-w-[220px]" : undefined}
        onClick={volverAlChequeo}
      >
        Volver al chequeo
      </Button>
    ) : (
      <Button
        fullWidth={!compu}
        size="lg"
        className={compu ? "boton-compu boton-compu-ambar min-w-[220px]" : undefined}
        disabled={!puedePublicar}
        aria-describedby={!puedePublicar && motivoVisible ? idMotivo : undefined}
        loading={submitting && !confirmando}
        onClick={chequeo !== null ? () => setConfirmando(true) : submit}
      >
        Publicar evento
      </Button>
    );
  const motivoVisible = chequeo !== null && !enChequeo ? null : !puedePublicar ? motivoPie : null;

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

  return (
    <div className={`${LETRAS_APP} estilo-suave pagina-compu lienzo-compu mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col px-4 pt-4 md:min-h-0 lg:min-h-[calc(100dvh-var(--chrome-top))]`}>
      <div className="pantalla-compu flex flex-1 flex-col">
      {/* La dirección suave (ADR-0028, 2026-11-19), como «Publicar turno»:
          arriba el cielo con la vuelta y el título en letra grande, abajo la
          hoja blanca con el formulario. */}
      {/* ADR-0032: cielo de franja y hoja de la grilla; desde `lg` el formulario (7 columnas) y el resumen (5) comparten la hoja, sin hueco (revisión del 2026-11-30, R6; en tablet el formulario sigue en 640 px). */}
      {/* ADR-0033 (2026-12-01): desde `lg`, el encabezado de una fila sobre el lienzo y el formulario en tarjetas de 8 columnas con el resumen en 4. */}
      <div className="app-cielo cielo-franja cielo-compu -mx-4 -mt-4 px-4 pb-14 pt-4 md:mx-0 md:mt-0 md:pt-5">
        <button
          onClick={() => router.push("/shifts")}
          aria-label="Cerrar"
          className={
            esCompu ? "vuelta-compu boton-compu boton-compu-sec" : "boton-vidrio h-10 w-10 shrink-0"
          }
        >
          <ChevronLeftIcon size={18} />
        </button>
        <h1 className="titulo-pantalla encabezado-compu-titulo mt-5 break-words">Publicar para un evento</h1>
        <p className="encabezado-compu-bajada mt-1.5 text-sm">Varios roles, un solo formulario.</p>
      </div>

      <div className="hoja hoja-grilla hoja-tarjetas grilla-compu -mx-4 -mt-8 flex flex-1 flex-col px-4 pb-4 pt-6 md:mx-0 md:flex-none md:px-6 lg:grid lg:grid-cols-12 lg:items-start lg:gap-x-6 2xl:gap-x-8">
      <div data-testid="publicar-formulario" className="flex flex-1 flex-col md:max-w-[640px] lg:col-span-8 lg:max-w-none">
      {/* Desde `lg` la caja da el aire de la sombra de las tarjetas (como en «Publicar turno»). */}
      <div className="flex-1 space-y-5 pb-4 lg:-ml-6 lg:-mr-5 lg:-mt-5 lg:pl-6 lg:pr-5 lg:pb-10 lg:pt-5">
      {enChequeo && chequeo && (
        <div className="tarjeta-compu">
          <PreChequeoAsistente
            renglones={renglonesChequeo}
            supuestos={chequeo.supuestos}
            confirmado={confirmado}
            onConfirmar={setConfirmado}
          />
          {esCompu && (
            <div className="pie-compu">
              <p className="pie-compu-texto">
                {motivoVisible && <span id={`${idMotivo}-chequeo`} data-testid="motivo-publicar">{motivoVisible}</span>}
              </p>
              {botonPie(true, `${idMotivo}-chequeo`)}
            </div>
          )}
        </div>
      )}
      <div className={enChequeo ? "hidden" : "space-y-5"}>
      <div className="tarjeta-compu space-y-5">
        {esCompu && (
          <div className="tarjeta-compu-cabeza">
            <h2 className="tarjeta-compu-titulo">Datos del evento</h2>
          </div>
        )}
        <div id="evento-nombre">
        <TextField
          label="Nombre del evento"
          value={name}
          onChange={setName}
          placeholder="Ej: Boda Martínez"
          maxLength={LIMITES.nombreEvento}
        />
        </div>

        {/* Mismo eco que en /shifts/new (ShiftDayHint): el input nativo
            devuelve el día en números y en el locale del dispositivo — a
            veces dd/mm, a veces mm/dd —, y nadie piensa "el 19", piensa
            "el sábado a la noche". Ver el comentario completo en el
            componente. */}
        <div id="evento-horario" className="flex flex-col gap-4 lg:flex-row lg:gap-3">
          <label className="flex flex-1 flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">Inicio</span>
            <input
              type="datetime-local"
              value={startAt}
              onChange={(e) => {
                setStartAt(e.target.value);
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
          <label className="flex flex-1 flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">Fin</span>
            <input
              type="datetime-local"
              value={endAt}
              onChange={(e) => setEndAt((fin) => finConDiaResuelto(startAt, e.target.value, fin))}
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

        <div id="evento-zona">
          {!placeLoaded ? (
            // Reserva el lugar de la tarjeta del local para que lo de abajo no
            // salte cuando llega el perfil.
            <div className="min-h-[132px]" aria-hidden />
          ) : usingCompanyPlace && companyPlace ? (
            <>
              <p className="text-sm font-semibold text-ink">¿Dónde es?</p>
              <p className="mt-1 text-sm text-ink-soft">
                En tu local. Avisamos a la gente que está cerca.
              </p>
              <div className="campo mt-3 flex items-center gap-3 rounded-[var(--radius-input)] px-4 py-3">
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
              <LocationPicker
                onSelect={(loc: LocationSelection) => setPickedPlace(loc)}
              />
              {hasPlace ? (
                <p className="chip-suave mt-3">
                  <MapPinIcon size={15} /> {city}
                </p>
              ) : (
                <p className="mt-3 text-sm text-ink-soft">
                  Elegí la zona del evento para poder publicar.
                  {!companyPlace && (
                    <>
                      {" "}
                      <Link href="/profile/edit" className="font-semibold text-primary-text underline">
                        Cargar mi local
                      </Link>{" "}
                      para que la tome sola la próxima vez.
                    </>
                  )}
                </p>
              )}
            </>
          )}
        </div>

        <TextField
          label="Vestimenta (opcional)"
          value={dressCode}
          onChange={setDressCode}
          placeholder="Ej: camisa negra"
          maxLength={LIMITES.codigoVestimenta}
        />

        <div id="evento-extras" className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:gap-x-6 lg:gap-y-3">
          <Toggle label="Acepta propinas" checked={tips} onChange={setTips} />
          <Toggle label="Incluye comida del personal" checked={meal} onChange={setMeal} icon={<UtensilsIcon size={16} className="text-ink-soft" />} />
          <Toggle
            label="Urgente"
            checked={urgent}
            onChange={setUrgent}
            icon={<FlameIcon size={16} className="text-danger-text" />}
          />
        </div>

        {/* Roles: cada fila es "necesito N de este puesto, a tal pago" —
            se expande server-side a N turnos individuales (quantity=1 cada
            uno, ADR-0003 intacto). */}
      </div>

      <div className="tarjeta-compu space-y-5">
        <div>
          <div className="tarjeta-compu-cabeza">
            <p className="tarjeta-compu-titulo text-sm font-semibold text-ink">¿Qué necesitás?</p>
          </div>
          <div className="mt-2 space-y-3 lg:mt-0">
            {roles.map((role) => (
              <div key={role.key} id={`rol-${role.key}`} className="tarjeta-suave p-3">
                <div className="flex items-center gap-2">
                  <select
                    value={role.position}
                    onChange={(e) => updateRole(role.key, { position: e.target.value as WorkerSkill })}
                    className="campo min-h-[44px] min-w-0 flex-1 rounded-[var(--radius-input)] px-3 text-body text-ink"
                  >
                    {WORKER_SKILLS.map((skill) => (
                      <option key={skill} value={skill}>
                        {SKILL_LABELS[skill]}
                      </option>
                    ))}
                  </select>
                  {roles.length > 1 && (
                    <button
                      type="button"
                      aria-label="Sacar este rol"
                      onClick={() => removeRole(role.key)}
                      className="tecla flex h-11 w-11 shrink-0 items-center justify-center text-ink-soft"
                    >
                      <TrashIcon size={17} />
                    </button>
                  )}
                </div>
                <div className="mt-2 flex gap-2">
                  {/* min-w-0: sin esto, los dos campos flex-1 (Cantidad y Pago c/u) no se
                      achican por debajo de su ancho intrínseco (con spinner
                      nativo, ~170px+) y desbordan el contenedor en viewports
                      angostos (confirmado con Playwright, hallazgo E1 de la
                      auditoría de producto/UI 2026-08-09). */}
                  <label className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-xs font-semibold text-ink-soft">Cantidad</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={LIMITES.cantidadRolMin}
                      max={LIMITES.cantidadRolMax}
                      step={1}
                      value={role.count}
                      onChange={(e) => updateRole(role.key, { count: e.target.value })}
                      className="campo min-h-[44px] min-w-0 rounded-[var(--radius-input)] px-3 text-body text-ink"
                    />
                  </label>
                  <label className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-xs font-semibold text-ink-soft">Pago por persona</span>
                    <PesosInput
                      placeholder="15.000"
                      value={role.payAmount}
                      onChange={(monto) => updateRole(role.key, { payAmount: monto })}
                      className="campo min-h-[44px] min-w-0 rounded-[var(--radius-input)] px-3 text-body text-ink"
                    />
                  </label>
                </div>
                {role.propio ? (
                  <HorarioPropio
                    role={role}
                    onChange={(patch) => updateRole(role.key, patch)}
                    onQuitar={() => updateRole(role.key, { propio: false, startAt: "", endAt: "" })}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => updateRole(role.key, { propio: true, startAt, endAt })}
                    className="mt-1 flex min-h-11 items-center text-sm font-semibold text-primary-text underline"
                  >
                    Otro horario para este puesto
                  </button>
                )}
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setRoles((prev) => [...prev, newRole()])}
            className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold text-primary-text"
          >
            <PlusIcon size={16} /> Agregar otro rol
          </button>
        </div>

        {totalRequested > 0 && (
          <p className="chip-suave">
            En total: <strong className="text-ink">{totalRequested}</strong>{" "}
            {totalRequested === 1 ? "persona" : "personas"}.
          </p>
        )}
        <p className="text-caption text-ink-soft">{EL_PAGO_SOLO_SUBE}</p>
        {esCompu && (
          <div className="pie-compu">
            <p className="pie-compu-texto">
              {motivoVisible && <span id={`${idMotivo}-form`} data-testid="motivo-publicar">{motivoVisible}</span>}
            </p>
            {botonPie(true, `${idMotivo}-form`)}
          </div>
        )}
      </div>
      </div>
      </div>

      {!esCompu && (
        <>
          {motivoVisible && (
            <p id={`${idMotivo}-cel`} className="mb-2 text-center text-sm text-ink-soft" data-testid="motivo-publicar">
              {motivoVisible}
            </p>
          )}
          {botonPie(false, `${idMotivo}-cel`)}
        </>
      )}
      </div>

      {/* Resumen del evento (lg+): como la vista previa de «Publicar turno»,
          el costado deja de ser aire. Lo que se va cargando, a la vista, con
          el total de personas y lo que cuesta la jornada. */}
      <aside
        aria-label="Resumen del evento"
        className="hidden lg:col-span-4 lg:block lg:self-stretch"
      >
        <div data-testid="publicar-costado" className="tarjeta-compu tarjeta-compu-pegada">
          <div className="tarjeta-compu-cabeza">
            <h2 className="tarjeta-compu-titulo">Resumen</h2>
            <span className="pastilla-compu">{plural(totalRequested, "persona", "personas")}</span>
          </div>
          <p className="break-words text-lg font-extrabold leading-tight text-ink">
            {name.trim() || <span className="text-ink-soft">Sin nombre todavía</span>}
          </p>
          <dl className="renglones-compu mt-2">
            <div>
              <dt>Cuándo</dt>
              <dd className="first-letter:uppercase" data-falta={horario.valido ? undefined : ""}>
                {horario.valido
                  ? `${formatShiftDayLong(localInputToArgentinaISO(startAt))} · ${formatShiftTime(localInputToArgentinaISO(startAt))} → ${formatShiftTime(localInputToArgentinaISO(horario.fin))}`
                  : "Todavía sin definir"}
              </dd>
            </div>
            <div>
              <dt>Dónde</dt>
              <dd data-falta={hasPlace ? undefined : ""}>
                {hasPlace ? (usingCompanyPlace && companyPlace ? companyPlace.label : city) : "Todavía sin definir"}
              </dd>
            </div>
            {roles.map((r) => (
              <div key={r.key}>
                <dt>
                  {Number(r.count) || 0} × {SKILL_LABELS[r.position]}
                </dt>
                <dd data-falta={Number(r.payAmount) > 0 ? undefined : ""}>
                  {Number(r.payAmount) > 0 ? `${formatArs(Number(r.payAmount))} por persona` : "Sin pago"}
                  {r.propio && horarioDe(r)?.valido && ` · ${tramo(r.startAt, horarioDe(r)!.fin)}`}
                </dd>
              </div>
            ))}
            {roles.every((r) => Number(r.payAmount) > 0) && totalRequested > 0 && (
              <div>
                <dt>Total en pagos</dt>
                <dd>{formatArs(totalPagar)}</dd>
              </div>
            )}
          </dl>
          {(tips || meal || urgent || dressCode.trim() !== "") && (
            <div className="mt-3 flex flex-wrap gap-2">
              {tips && <span className="chip-suave">+ propinas</span>}
              {meal && <span className="chip-suave">Comida</span>}
              {urgent && <span className="chip-suave">Urgente</span>}
              {dressCode.trim() !== "" && <span className="chip-suave">Vestimenta: {dressCode.trim()}</span>}
            </div>
          )}
        </div>
      </aside>
      </div>
      </div>

      <ConfirmarPublicacion
        open={confirmando}
        titulo="¿Publicamos este evento?"
        resumen={resumenEnUnaLinea}
        publicando={submitting}
        onPublicar={submit}
        onClose={() => {
          if (!submitting) setConfirmando(false);
        }}
      />
    </div>
  );
}

/** Horario propio de un puesto del evento: mismas reglas que el del evento
 * (inicio no pasado, 1 a 16 horas, «de 21 a 02» termina al día siguiente). */
function HorarioPropio({
  role,
  onChange,
  onQuitar,
}: {
  role: RoleRow;
  onChange: (patch: Partial<RoleRow>) => void;
  onQuitar: () => void;
}) {
  const horario = resolverHorario(role.startAt, role.endAt);
  return (
    <div className="mt-3" data-testid="horario-propio">
      <div className="flex flex-col gap-3 lg:flex-row">
        <label className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-xs font-semibold text-ink-soft">Inicio de este puesto</span>
          <input
            type="datetime-local"
            value={role.startAt}
            onChange={(e) => onChange({ startAt: e.target.value, endAt: finConDiaResuelto(e.target.value, role.endAt) })}
            aria-invalid={horario.errorInicio ? true : undefined}
            className="campo min-h-[44px] min-w-0 rounded-[var(--radius-input)] px-3 text-body text-ink"
          />
          {horario.errorInicio && (
            <span role="alert" className="text-sm font-semibold text-danger-text">
              {horario.errorInicio}
            </span>
          )}
        </label>
        <label className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-xs font-semibold text-ink-soft">Fin de este puesto</span>
          <input
            type="datetime-local"
            value={role.endAt}
            onChange={(e) => onChange({ endAt: finConDiaResuelto(role.startAt, e.target.value, role.endAt) })}
            aria-invalid={horario.errorFin ? true : undefined}
            className="campo min-h-[44px] min-w-0 rounded-[var(--radius-input)] px-3 text-body text-ink"
          />
          {horario.errorFin ? (
            <span role="alert" className="text-sm font-semibold text-danger-text">
              {horario.errorFin}
            </span>
          ) : (
            <ShiftDayHint value={horario.fin} alDiaSiguiente={horario.alDiaSiguiente || terminaAlDiaSiguiente(role.startAt, horario.fin)} />
          )}
        </label>
      </div>
      <button
        type="button"
        onClick={onQuitar}
        className="mt-1 flex min-h-11 items-center text-sm font-semibold text-primary-text underline"
      >
        Usar el horario del evento
      </button>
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
