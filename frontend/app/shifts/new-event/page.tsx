"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, ApiError, isEmailNotConfirmed } from "@/lib/api";
import { useRequireAuth } from "@/lib/use-require-auth";
import { getErrorMessage } from "@/lib/errors";
import { useIdempotencyKeys } from "@/lib/idempotency";
import { EventResult, SKILL_LABELS, WORKER_SKILLS, WorkerSkill } from "@/lib/types";
import { argentinaISOToLocalInput, formatShiftDayLong, formatShiftTime, localInputToArgentinaISO } from "@/lib/datetime";
import { AI_EVENT_DRAFT_STORAGE_KEY, AssistantEventDraft } from "@/lib/use-ai-assistant";
import LocationPicker, { LocationSelection } from "@/components/LocationPicker";
import { useCompanyPlace } from "@/lib/company-place";
import ShiftDayHint from "@/components/ShiftDayHint";
import { resolverHorario } from "@/lib/turno-horario";
import { Button, PesosInput, TextField, Toggle, useToast } from "@/components/ui";
import { pesosDesdeApi } from "@/lib/pesos";
import { ChevronLeftIcon, FlameIcon, MapPinIcon, PlusIcon, TrashIcon, UtensilsIcon } from "@/components/icons";
import { LIMITES } from "@/lib/limites";
import { LETRAS_APP } from "@/lib/letras";
import { useEsCompu } from "@/lib/use-es-compu";
import { formatArs, plural } from "@/lib/format";

interface RoleRow {
  key: string;
  position: WorkerSkill;
  count: string;
  payAmount: string;
}

function newRole(overrides?: Partial<Pick<RoleRow, "position" | "count" | "payAmount">>): RoleRow {
  return { key: crypto.randomUUID(), position: "mozo", count: "1", payAmount: "", ...overrides };
}

/**
 * Publicar para un evento (catering, boda, etc. que necesita varios roles a
 * la vez): un solo formulario con los datos compartidos + una fila por rol
 * ("3 mozos", "2 bartenders"...), en vez de repetir el wizard de un turno N
 * veces (Julieta, 2026-08-01). Cada rol se publica como turno individual
 * (`POST /shifts/events`, ver backend) — la publicación puede quedar
 * parcial si el plan del comercio se queda sin cupo a mitad de camino.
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
  const [tips, setTips] = useState(true);
  const [meal, setMeal] = useState(false);
  const [roles, setRoles] = useState<RoleRow[]>([newRole()]);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<EventResult | null>(null);
  const { keyFor, clear: clearIdempotencyKey } = useIdempotencyKeys();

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
          draft.event_positions.map((role) =>
            newRole({
              position: role.position as WorkerSkill,
              count: String(role.quantity),
              payAmount: pesosDesdeApi(draft.pay_amount),
            })
          )
        );
      }
      if (draft.start_at) setStartAt(argentinaISOToLocalInput(draft.start_at));
      if (draft.end_at) setEndAt(argentinaISOToLocalInput(draft.end_at));
      if (draft.dress_code) setDressCode(draft.dress_code);
      setUrgent(draft.urgent);
      setTips(draft.tips);
      setMeal(draft.meal);
      toast("Completamos lo que pudimos — revisá cada rol antes de publicar");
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
  const canSubmit =
    name.trim() !== "" &&
    horario.valido &&
    hasPlace &&
    roles.every((r) => Number(r.count) >= 1 && Number(r.payAmount) > 0);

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
          roles: roles.map((r) => ({
            position: r.position,
            count: Number(r.count),
            pay_amount: r.payAmount,
          })),
        },
        token,
        undefined,
        keyFor("create-event")
      );
      clearIdempotencyKey("create-event");
      setResult(created);
    } catch (err) {
      // Falta confirmar el email: el aviso con «Reenviar mail» ya se abrió.
      if (isEmailNotConfirmed(err)) return;
      toast(err instanceof ApiError ? err.message : getErrorMessage(err, "No se pudo publicar el evento"), "error");
    } finally {
      setSubmitting(false);
    }
  }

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
      <div className="tarjeta-compu space-y-5">
        {esCompu && (
          <div className="tarjeta-compu-cabeza">
            <h2 className="tarjeta-compu-titulo">Datos del evento</h2>
          </div>
        )}
        <TextField
          label="Nombre del evento"
          value={name}
          onChange={setName}
          placeholder="Ej: Boda Martínez"
          maxLength={LIMITES.nombreEvento}
        />

        {/* Mismo eco que en /shifts/new (ShiftDayHint): el input nativo
            devuelve el día en números y en el locale del dispositivo — a
            veces dd/mm, a veces mm/dd —, y nadie piensa "el 19", piensa
            "el sábado a la noche". Ver el comentario completo en el
            componente. */}
        <div className="flex flex-col gap-4 lg:flex-row lg:gap-3">
          <label className="flex flex-1 flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">Inicio</span>
            <input
              type="datetime-local"
              value={startAt}
              onChange={(e) => setStartAt(e.target.value)}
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
              onChange={(e) => setEndAt(e.target.value)}
              aria-invalid={horario.errorFin ? true : undefined}
              aria-describedby={horario.errorFin ? "error-fin" : undefined}
              className="campo min-h-[48px] rounded-[var(--radius-input)] px-4 text-body text-ink"
            />
            {horario.errorFin ? (
              <p id="error-fin" role="alert" className="text-sm font-semibold text-danger-text">
                {horario.errorFin}
              </p>
            ) : (
              <ShiftDayHint value={horario.fin} alDiaSiguiente={horario.alDiaSiguiente} />
            )}
          </label>
        </div>

        <div>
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
          label="Dress code (opcional)"
          value={dressCode}
          onChange={setDressCode}
          placeholder="Ej: camisa negra"
          maxLength={LIMITES.codigoVestimenta}
        />

        <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:gap-x-6 lg:gap-y-3">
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
              <div key={role.key} className="tarjeta-suave p-3">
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
                    <span className="text-xs font-semibold text-ink-soft">Pago c/u</span>
                    <PesosInput
                      placeholder="15.000"
                      value={role.payAmount}
                      onChange={(monto) => updateRole(role.key, { payAmount: monto })}
                      className="campo min-h-[44px] min-w-0 rounded-[var(--radius-input)] px-3 text-body text-ink"
                    />
                  </label>
                </div>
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
        {esCompu && (
          <div className="pie-compu">
            <p className="pie-compu-texto">
              {!canSubmit && motivoBloqueo && <span data-testid="motivo-publicar">{motivoBloqueo}</span>}
            </p>
            <Button
              size="lg"
              className="boton-compu boton-compu-ambar min-w-[220px]"
              disabled={!canSubmit}
              loading={submitting}
              onClick={submit}
            >
              Publicar evento
            </Button>
          </div>
        )}
      </div>
      </div>

      {!esCompu && (
        <>
          {!canSubmit && motivoBloqueo && (
            <p className="mb-2 text-center text-sm text-ink-soft" data-testid="motivo-publicar">
              {motivoBloqueo}
            </p>
          )}
          <Button fullWidth size="lg" disabled={!canSubmit} loading={submitting} onClick={submit}>
            Publicar evento
          </Button>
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
                  {Number(r.payAmount) > 0 ? `${formatArs(Number(r.payAmount))} c/u` : "Sin pago"}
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
              {dressCode.trim() !== "" && <span className="chip-suave">Dress code: {dressCode.trim()}</span>}
            </div>
          )}
        </div>
      </aside>
      </div>
      </div>
    </div>
  );
}

