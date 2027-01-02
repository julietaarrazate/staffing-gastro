"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAlgoSinEnviar } from "@/lib/sin-enviar";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { borrarBorradorTurno, guardarBorradorTurno, soltarBorradorTurnoDe } from "@/lib/borrador-turno";
import { useRequireAuth } from "@/lib/use-require-auth";
import { getErrorMessage } from "@/lib/errors";
import { argentinaISOToLocalInput, localInputToArgentinaISO } from "@/lib/datetime";
import { useIdempotencyKeys } from "@/lib/idempotency";
import { EL_PAGO_SOLO_SUBE, trabaParaRehacer } from "@/lib/lo-acordado";
import { urlDePaso } from "@/lib/paso-url";
import { pesosDesdeApi } from "@/lib/pesos";
import { formatArs, plural } from "@/lib/format";
import { SKILL_LABELS, type Shift, type ShiftStatus } from "@/lib/types";
import { Button, CardSkeletons, ErrorBanner, Modal, useToast } from "@/components/ui";
import PesosInput from "@/components/ui/PesosInput";
import { SubpaginaSuave } from "@/components/profile/ProfileParts";

const VOLVER_AL_PANEL = { href: "/shifts", label: "Volver al panel" };
const CAMPO = "campo min-h-[48px] rounded-[var(--radius-input)] px-4 text-body text-ink";
/** El último paso del asistente de publicar: revisar y «Publicar turno». */
const PASO_REVISAR = 1;
/** Al escribir «90.000», «9» y «90» son menos que $70.000: se espera a que termine. */
const PAUSA_AL_ESCRIBIR_MS = 700;

/** Los que no se editan y tampoco tienen a nadie: se duplican. */
const CERRADO_SIN_NADIE: Partial<Record<ShiftStatus, string>> = {
  cancelado: "Este turno está cancelado",
  no_cubierto: "Este turno quedó sin cubrir",
};

/** Lo que se puede corregir, como se muestra en los campos. */
type Campos = { inicio: string; fin: string; pago: string; vestimenta: string };

function camposDe(shift: Shift): Campos {
  return {
    inicio: argentinaISOToLocalInput(shift.start_at),
    fin: argentinaISOToLocalInput(shift.end_at),
    pago: pesosDesdeApi(shift.pay_amount),
    vestimenta: shift.dress_code ?? "",
  };
}

/** A quién se le avisa si cambia el horario (lo mismo que hace el backend). */
function avisoDelCambio(postulados: number, invitados: number): string | null {
  if (postulados + invitados === 0) return null;
  const quienes = [
    postulados === 1 ? "se postuló 1 persona" : postulados > 1 ? `se postularon ${plural(postulados, "persona", "personas")}` : null,
    invitados === 1 ? "invitaste a 1 persona que todavía no contestó" : invitados > 1 ? `invitaste a ${plural(invitados, "persona", "personas")} que todavía no contestaron` : null,
  ].filter(Boolean);
  return postulados + invitados === 1
    ? `Ya ${quienes[0]}. Le vamos a avisar del cambio para que vea si le sigue sirviendo.`
    : `Ya ${quienes.join(" e ")}. Les vamos a avisar del cambio para que vean si les sigue sirviendo.`;
}

/**
 * Corregir un turno propio mientras nadie esté asignado (decisión de Julieta,
 * 2026-11-26): el horario, el pago y la vestimenta. El puesto y el lugar no
 * se tocan acá: cambiarlos es otro turno. Si cambia el horario, el backend les
 * avisa a quienes se postularon o tienen una invitación; la pantalla lo anticipa.
 *
 * El pago de un turno publicado sólo sube (Julieta, 2026-12-24): para bajarlo
 * se rehace. «Rehacer» cancela éste y deja uno igual en el asistente de
 * publicar, con el pago nuevo: no descuenta del plan (se suma al cerrarse un
 * turno trabajado) ni de la reputación (nadie se había comprometido).
 */
export default function EditarTurnoPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { token, user } = useRequireAuth({ roles: ["employer"] });
  const toast = useToast();
  const [shift, setShift] = useState<Shift | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inicio, setInicio] = useState("");
  const [fin, setFin] = useState("");
  const [pago, setPago] = useState("");
  const [vestimenta, setVestimenta] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [preguntaRehacer, setPreguntaRehacer] = useState(false);
  const [rehaciendo, setRehaciendo] = useState(false);
  const [errorRehacer, setErrorRehacer] = useState<string | null>(null);
  const { keyFor, clear } = useIdempotencyKeys();

  // Lo que hay escrito y el turno contra el que se compara, para releer sin
  // pisar lo que la persona tocó.
  const escrito = useRef<Campos>({ inicio, fin, pago, vestimenta });
  const leido = useRef<Campos | null>(null);
  useLayoutEffect(() => {
    escrito.current = { inicio, fin, pago, vestimenta };
  });

  const load = useCallback(async () => {
    if (!token) return;
    setError(null);
    try {
      // Sin la copia guardada: se relee justamente porque pudo cambiar.
      const data = await api.getFresco<Shift>(`/shifts/${id}`, token);
      const nuevo = camposDe(data);
      const antes = leido.current;
      const ahora = escrito.current;
      leido.current = nuevo;
      setShift(data);
      // La primera vez, todo viene del turno. Al releer (falló al guardar, o
      // «Reintentar»), sólo lo que la persona no tocó: lo que escribió queda
      // como lo dejó y se compara con el turno de ahora.
      if (!antes || ahora.inicio === antes.inicio) setInicio(nuevo.inicio);
      if (!antes || ahora.fin === antes.fin) setFin(nuevo.fin);
      if (!antes || ahora.pago === antes.pago) setPago(nuevo.pago);
      if (!antes || ahora.vestimenta === antes.vestimenta) setVestimenta(nuevo.vestimenta);
    } catch (err) {
      setError(getErrorMessage(err, "No pudimos cargar el turno"));
    }
  }, [id, token]);

  // Otro turno: su primera lectura no «conserva» nada del anterior. Va antes
  // del efecto que carga (los efectos corren en orden).
  useEffect(() => {
    leido.current = null;
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const original = useMemo(() => (shift ? camposDe(shift) : null), [shift]);
  const errorHorario = inicio && fin && fin <= inicio ? "El fin tiene que ser después del inicio." : null;
  const errorPago = pago === "" || Number(pago) <= 0 ? "Poné cuánto pagás por la jornada." : null;
  const publicado = shift !== null && shift.status !== "borrador";
  const baja = publicado && original !== null && !errorPago && Number(pago) < Number(original.pago);
  const [pagoQuieto, setPagoQuieto] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setPagoQuieto(pago), PAUSA_AL_ESCRIBIR_MS);
    return () => clearTimeout(id);
  }, [pago]);
  const ofreceRehacer = baja && pagoQuieto === pago;
  const traba = ofreceRehacer && !shift?.event_id && !errorHorario ? trabaParaRehacer(inicio, fin) : null;
  const cambio =
    original !== null &&
    (inicio !== original.inicio || fin !== original.fin || pago !== original.pago || vestimenta !== original.vestimenta);
  useAlgoSinEnviar(cambio);
  // Lo mismo que decide el backend (`Shift.cambia_el_horario`).
  const cambiaHorario = original !== null && (inicio !== original.inicio || fin !== original.fin);
  const postulados = shift?.pending_applicants_count ?? 0;
  const invitados = shift?.invitations_waiting_count ?? 0;
  const aviso = cambiaHorario ? avisoDelCambio(postulados, invitados) : null;

  async function guardar() {
    if (!token || !shift || !original || errorHorario || errorPago || baja) return;
    setGuardando(true);
    try {
      await api.put(
        `/shifts/${shift.id}`,
        {
          position: shift.position,
          quantity: shift.quantity,
          // Lo que no se tocó vuelve como vino: el campo no muestra segundos ni
          // centavos, y perderlos se leería como un cambio.
          start_at: inicio === original.inicio ? shift.start_at : localInputToArgentinaISO(inicio),
          end_at: fin === original.fin ? shift.end_at : localInputToArgentinaISO(fin),
          pay_amount: pago === original.pago ? shift.pay_amount : pago,
          currency: shift.currency,
          tips: shift.tips,
          meal: shift.meal ?? false,
          urgent: shift.urgent,
          dress_code: vestimenta.trim() || null,
          address: shift.address,
          city: shift.city,
          latitude: shift.latitude,
          longitude: shift.longitude,
          title: shift.title,
          description: shift.description,
        },
        token,
      );
      // El borrador que «Publicar turno» dejó en esta pestaña para este turno
      // tiene los datos de antes: publicarlo desde ahí mostraría una cosa y
      // publicaría otra.
      soltarBorradorTurnoDe(shift.id);
      toast("Turno actualizado", "success");
      router.push("/shifts");
    } catch (err) {
      toast(getErrorMessage(err, "No se pudo guardar el turno"), "error");
      // El turno pudo cambiar mientras se editaba (alguien fue asignado): se
      // relee, y lo que la persona escribió queda en los campos.
      void load();
    } finally {
      setGuardando(false);
    }
  }

  async function rehacer() {
    if (!token || !shift) return;
    // El diálogo pudo quedar abierto un rato.
    const traba = trabaParaRehacer(inicio, fin);
    if (traba) {
      setErrorRehacer(traba);
      return;
    }
    setRehaciendo(true);
    setErrorRehacer(null);
    const accion = `rehacer-${shift.id}`;
    try {
      // Se relee antes de cancelar: si alguien lo tomó mientras tanto, cancelar
      // le sacaría el turno a quien ya cuenta con él.
      const ahora = await api.getFresco<Shift>(`/shifts/${shift.id}`, token);
      // Ya cancelado es que se cortó la conexión justo después: se sigue desde ahí.
      if (ahora.status !== "cancelado") {
        if (!ahora.is_editable) {
          setShift(ahora);
          setPreguntaRehacer(false);
          setRehaciendo(false);
          return;
        }
        await api.post(`/shifts/${shift.id}/cancel`, undefined, token, undefined, keyFor(accion));
      }
      clear(accion);
      // Primero se borra: las keys de otro intento de publicar no son de éste.
      borrarBorradorTurno();
      guardarBorradorTurno({
        owner: user?.id ?? null,
        position: shift.position,
        startAt: inicio,
        endAt: fin,
        payAmount: pago,
        tips: shift.tips,
        meal: shift.meal ?? false,
        // Si lo marcó Oído porque empezaba pronto, el nuevo no nace urgente.
        urgent: shift.urgent && shift.urgent_at == null,
        dressCode: vestimenta.trim(),
        city: shift.city ?? "",
        latitude: shift.latitude,
        longitude: shift.longitude,
        locationId: shift.location_id ?? null,
        describeText: "",
        tocados: [],
        servidor: null,
        pendingCreate: null,
      });
      toast("Cancelamos el turno anterior. Revisá el nuevo y publicalo.");
      // Queda ocupado hasta que cambia la pantalla.
      router.replace(urlDePaso("/shifts/new", PASO_REVISAR));
    } catch (err) {
      setErrorRehacer(getErrorMessage(err, "No se pudo rehacer el turno. Probá de nuevo."));
      setRehaciendo(false);
    }
  }

  return (
    <SubpaginaSuave
      title="Editar turno"
      bajada={shift ? `${SKILL_LABELS[shift.position] ?? shift.position} · corregí el horario, el pago o la vestimenta.` : undefined}
      formulario
      volver={VOLVER_AL_PANEL}
    >
      {error && <ErrorBanner message={error} onRetry={load} />}
      {!error && !shift && <CardSkeletons />}
      {shift && !shift.is_editable && (
        <div data-no-editable className="rounded-[18px] bg-surface p-4">
          <p className="text-fila font-bold text-ink">
            {CERRADO_SIN_NADIE[shift.status] ?? "Este turno ya no se puede editar"}
          </p>
          <p className="mt-1 text-sm text-ink-soft">
            {CERRADO_SIN_NADIE[shift.status]
              ? "Si todavía te hace falta, duplicalo: queda igual y elegís la fecha y el pago."
              : "Ya hay una persona asignada, que organizó su día con estos datos. Si necesitás cambiar algo, escribile por el chat del turno."}
          </p>
          {CERRADO_SIN_NADIE[shift.status] && (
            <Button
              variant="surface"
              size="sm"
              className="mt-3"
              onClick={() => router.push(`/shifts/new?duplicate=${shift.id}`)}
            >
              Duplicar turno
            </Button>
          )}
        </div>
      )}
      {shift && shift.is_editable && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void guardar();
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">Inicio</span>
            <input type="datetime-local" value={inicio} onChange={(e) => setInicio(e.target.value)} className={CAMPO} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">Fin</span>
            <input
              type="datetime-local"
              value={fin}
              onChange={(e) => setFin(e.target.value)}
              aria-invalid={errorHorario ? true : undefined}
              aria-describedby={errorHorario ? "error-horario" : undefined}
              className={CAMPO}
            />
            {errorHorario && (
              <p id="error-horario" role="alert" className="text-sm font-semibold text-danger-text">
                {errorHorario}
              </p>
            )}
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">Pago por la jornada</span>
            <div className="foco-contenedor campo flex items-center gap-2 rounded-[var(--radius-input)] px-4">
              <span className="text-lg font-bold text-ink-soft">$</span>
              <PesosInput
                aria-label="Pago por la jornada, en pesos"
                aria-invalid={errorPago || ofreceRehacer ? true : undefined}
                aria-describedby={errorPago || publicado ? "nota-pago" : undefined}
                value={pago}
                onChange={setPago}
                focoContenedor
                className="min-h-[48px] w-full bg-transparent text-lg font-bold text-ink outline-none"
              />
            </div>
            {errorPago ? (
              <p id="nota-pago" role="alert" className="text-sm font-semibold text-danger-text">
                {errorPago}
              </p>
            ) : ofreceRehacer ? (
              <div data-rehacer className="mt-1 rounded-[14px] bg-surface p-3 text-sm text-ink">
                <p id="nota-pago" role="alert" className="font-semibold">
                  {`No puede bajar de ${formatArs(shift.pay_amount)}: es lo que ya vio la gente.`}
                </p>
                <p className="mt-1 text-ink-soft">
                  {shift.event_id
                    ? "¿Te equivocaste? Cancelá este puesto desde el panel y publicá uno nuevo con el pago correcto. No te descuenta del plan."
                    : "¿Te equivocaste? Rehacelo: cancelamos este y te dejamos uno igual con el pago nuevo. No te descuenta del plan."}
                </p>
                {traba && <p className="mt-2 font-semibold">{`Para rehacerlo, corregí antes el horario. ${traba}`}</p>}
                {!shift.event_id && !traba && (
                  <Button
                    variant="surface"
                    size="sm"
                    className="mt-3"
                    disabled={Boolean(errorHorario)}
                    onClick={() => {
                      setErrorRehacer(null);
                      setPreguntaRehacer(true);
                    }}
                  >
                    {`Rehacer con ${formatArs(pago)}`}
                  </Button>
                )}
              </div>
            ) : (
              publicado && (
                <p id="nota-pago" className="text-caption text-ink-soft">
                  {EL_PAGO_SOLO_SUBE}
                </p>
              )
            )}
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">Vestimenta</span>
            <input
              type="text"
              value={vestimenta}
              maxLength={200}
              onChange={(e) => setVestimenta(e.target.value)}
              placeholder="Camisa negra, zapatos cerrados…"
              className={CAMPO}
            />
          </label>

          {aviso && (
            <p data-aviso-postulantes className="rounded-[14px] bg-surface p-3 text-sm text-ink">
              {aviso}
            </p>
          )}
          <p className="text-caption text-ink-soft">
            El puesto y el lugar no se cambian acá: para eso, cancelá este turno y publicá uno nuevo.
          </p>
          <Button
            type="submit"
            size="lg"
            fullWidth
            loading={guardando}
            textoCargando="Guardando…"
            disabled={!cambio || baja || Boolean(errorHorario || errorPago)}
            motivoApagado={
              errorHorario || errorPago || ofreceRehacer
                ? "Corregí lo marcado arriba para guardar."
                : baja
                  ? "El pago sólo puede subir."
                  : !cambio
                    ? "Cambiá algún dato para guardar."
                    : null
            }
          >
            Guardar cambios
          </Button>
        </form>
      )}
      <Modal
        open={preguntaRehacer}
        onClose={() => !rehaciendo && setPreguntaRehacer(false)}
        title={`¿Rehacer el turno con ${formatArs(pago || 0)}?`}
      >
        <p className="text-sm text-ink-soft">
          Cancelamos este y te dejamos uno igual con el pago nuevo, para que lo revises y lo publiques. No te descuenta
          del plan ni de tu reputación.
        </p>
        {postulados > 0 && (
          <p className="mt-2 text-sm text-ink-soft">
            {postulados === 1
              ? "A la persona que se postuló le avisamos que este se canceló. Si quiere, se postula al nuevo."
              : `A las ${postulados} personas que se postularon les avisamos que este se canceló. Si quieren, se postulan al nuevo.`}
          </p>
        )}
        {invitados > 0 && (
          <p className="mt-2 text-sm text-ink-soft">
            {invitados === 1
              ? "La invitación que mandaste no pasa al nuevo: cuando lo publiques, volvé a invitar."
              : `Las ${invitados} invitaciones que mandaste no pasan al nuevo: cuando lo publiques, volvé a invitar.`}
          </p>
        )}
        {errorRehacer && (
          <p role="alert" className="mt-2 text-sm font-semibold text-danger-text">
            {errorRehacer}
          </p>
        )}
        <div className="mt-4 flex flex-col-reverse gap-2 min-[380px]:flex-row min-[380px]:justify-end">
          <Button variant="surface" size="sm" disabled={rehaciendo} onClick={() => setPreguntaRehacer(false)}>
            Volver
          </Button>
          <Button size="sm" loading={rehaciendo} onClick={rehacer}>
            Cancelar este y rehacerlo
          </Button>
        </div>
      </Modal>
    </SubpaginaSuave>
  );
}
