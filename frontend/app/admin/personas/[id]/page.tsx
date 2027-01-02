"use client";

// Ficha de una persona en el panel de admin: cuenta, perfil según el rol
// (reputación del trabajador o datos del comercio), turnos y tickets
// recientes, y las acciones de moderación (antes estaban en cada tarjeta de
// la lista). Paso 2 del panel por secciones (2026-10-20).

import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { getErrorMessage, isNotFound } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import { STATUS_LABELS as SHIFT_STATUS_LABELS, SKILL_LABELS } from "@/lib/types";
import type { AdminUserDetail, ShiftStatus, SuspensionPreview, WorkerSkill } from "@/lib/types";
import { formatAmountDue } from "@/lib/pay";
import { formatDayMonth, formatShiftDate } from "@/lib/datetime";
import { formatPunctuality, formatPunctualityOrNone, formatRatingOrNone, hasPaymentRate, levelLabel } from "@/lib/reputation";
import { useTapGuard } from "@/lib/use-tap-guard";
import {
  Avatar,
  Badge,
  Button,
  CardSkeletons,
  EmptyState,
  ErrorBanner,
  Modal,
} from "@/components/ui";
import { CheckCircleIcon, EyeIcon, UsersIcon } from "@/components/icons";
import { AdminHeading, SectionLabel } from "@/components/admin/AdminStats";
import { AdminCola } from "@/components/admin/PantallaAdmin";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { useEsCompu } from "@/lib/use-es-compu";
import PlanCompromiso from "@/components/admin/PlanCompromiso";
import ResenasDePersona from "@/components/admin/ResenasDePersona";
import CerrarTurnoDialog, { type CerrarTurnoTarget } from "@/components/admin/CerrarTurnoDialog";
import {
  ROLE_LABELS,
  STATUS_LABELS,
  TICKET_STATUS_LABELS,
  adminCloseHint,
  emailBadge,
  resultadoDelRecordatorio,
  suspensionImpactLines,
} from "@/components/admin/people";

/** Cómo se dice el estado de la identidad (documento o constancia del negocio). */
const IDENTIDAD: Record<string, { texto: string; tono: "trust" | "neutral" | "danger" }> = {
  verificada: { texto: "Identidad verificada", tono: "trust" },
  pendiente: { texto: "Identidad en revisión", tono: "neutral" },
  rechazada: { texto: "Identidad rechazada", tono: "danger" },
  expirada: { texto: "Identidad vencida", tono: "neutral" },
  no_presentada: { texto: "Identidad sin enviar", tono: "neutral" },
};

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <p className="text-xs text-ink-soft">{label}</p>
      <p className="font-semibold text-ink">{value}</p>
    </div>
  );
}

/** «2/1», en hora de Argentina. */
function diaYMes(iso: string): string {
  return formatDayMonth(iso)
    .split("/")
    .map(Number)
    .join("/");
}

function skillLabel(skill: string): string {
  return SKILL_LABELS[skill as WorkerSkill] ?? skill;
}

export default function AdminPersonPage() {
  const { user: me, token, impersonate } = useAuth();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Qué pasó con «Recordarle».
  const [recordatorio, setRecordatorio] = useState<string | null>(null);
  // Suspender y hacer admin piden confirmación: con la ficha a mano, un toque
  // de más le corta el acceso a alguien o le da el panel entero.
  // Marcar o desmarcar la cuenta de prueba (ADR-0049) también: cambia lo que
  // ve la persona y lo que cuenta en los números.
  const [confirm, setConfirm] = useState<"suspend" | "promote" | "test" | null>(null);
  // Qué les pasa a sus turnos si se suspende (ADR-0024): se pide al abrir el
  // diálogo, para que la admin lo vea antes de confirmar.
  const [preview, setPreview] = useState<SuspensionPreview | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  // «Cerrar turno» de una cuenta suspendida (decisión 21): el turno elegido,
  // con lo que haría según el backend.
  const [closing, setClosing] = useState<CerrarTurnoTarget | null>(null);
  // El doble toque sobre «Cerrar turno» no confirma el diálogo que abre.
  const tapGuard = useTapGuard();
  // ADR-0033 (maquetas `compu-tarjetas/admin-personas-detalle*.html`): desde `lg`,
  // las acciones en el encabezado y la ficha en dos columnas (4 + 8).
  const compu = useEsCompu();

  const load = useCallback(() => {
    if (!token) return;
    setError(null);
    api
      .get<AdminUserDetail>(`/admin/users/${params.id}`, token)
      .then(setDetail)
      .catch((err) => {
        if (isNotFound(err)) setNotFound(true);
        else setError(getErrorMessage(err, "No se pudo cargar la ficha"));
      });
  }, [token, params.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function act(action: string) {
    if (!token || !detail) return;
    setBusy(action);
    try {
      await api.post(`/admin/users/${detail.user.id}/${action}`, undefined, token);
      load();
    } catch (err) {
      setError(getErrorMessage(err, "No se pudo completar la acción"));
    } finally {
      setBusy(null);
    }
  }

  async function recordarle() {
    if (!token || !detail) return;
    setBusy("remind");
    setRecordatorio(null);
    try {
      const r = await api.post<{ email?: string }>(
        `/identity/claims/document/${detail.user.id}/remind`,
        undefined,
        token
      );
      setRecordatorio(resultadoDelRecordatorio(r?.email));
      load();
    } catch (err) {
      setRecordatorio(getErrorMessage(err, "No pudimos recordarle"));
      // Ya se le recordó, o cambió algo: la ficha se pone al día.
      if (err instanceof ApiError && err.status === 409) load();
    } finally {
      setBusy(null);
    }
  }

  async function setTestAccount(value: boolean) {
    if (!token || !detail) return;
    setBusy("test");
    try {
      await api.put(`/admin/users/${detail.user.id}/test-account`, { is_test_account: value }, token);
      load();
    } catch (err) {
      setError(getErrorMessage(err, "No se pudo cambiar la marca de prueba"));
    } finally {
      setBusy(null);
    }
  }

  function askSuspend() {
    if (!token || !detail) return;
    setPreview(null);
    setPreviewFailed(false);
    setConfirm("suspend");
    api
      .get<SuspensionPreview>(`/admin/users/${detail.user.id}/suspension-preview`, token)
      .then(setPreview)
      .catch(() => setPreviewFailed(true));
  }

  async function handleImpersonate() {
    if (!detail) return;
    setBusy("impersonate");
    try {
      await impersonate(detail.user.id);
      router.push("/");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : getErrorMessage(err, "No se pudo entrar como esta persona")
      );
      setBusy(null);
    }
  }

  const volver = { href: "/admin/personas", label: "Volver a Personas" };

  if (notFound) {
    return (
      <div>
        <AdminHeading title="Personas" volver={volver} />
        <div>
          <EmptyState
            icon={<UsersIcon size={28} />}
            title="No encontramos a esta persona"
            queHacer="Puede que el enlace esté mal o que la cuenta ya no exista. Volvé a Personas y buscala por nombre o email."
          />
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div>
        <AdminHeading title="Personas" volver={volver} />
        {error ? (
          <div>
            <ErrorBanner message={error} onRetry={load} />
          </div>
        ) : (
          <div>
            <CardSkeletons />
          </div>
        )}
      </div>
    );
  }

  const u = detail.user;
  const isMe = u.id === me?.id;
  // La identidad (el documento, o la constancia del negocio) va aparte del
  // email: son dos verificaciones distintas.
  const identidad = detail.identity_status ? IDENTIDAD[detail.identity_status] : null;

  // Una cuenta que su dueña eliminó ya no es de nadie: el servidor contesta
  // «no existe» a reactivarla, confirmarle el mail, entrar con «Ver como»,
  // hacerla admin o marcarla de prueba. La ficha lo dice en vez de ofrecer
  // botones que dan error, y no muestra «Email sin confirmar»: la dirección
  // que queda (`baja-<id>@eliminada.invalid`) no es de nadie.
  const eliminada = u.status === "deleted";
  const marcaEmail = eliminada ? null : emailBadge(u.role, u.is_verified);
  const quien = (
    <div className={`flex items-center gap-4 ${compu ? "flex-col items-start" : ""}`}>
      <Avatar src={u.photo_url} name={u.full_name} size={compu ? "grande" : "lg"} />
      <div className="flex min-w-0 flex-wrap gap-1.5">
        {marcaEmail && (
          <Badge
            tone={marcaEmail.tono}
            icon={u.is_verified ? <CheckCircleIcon size={14} /> : undefined}
          >
            {marcaEmail.texto}
          </Badge>
        )}
        {identidad && (
          <Badge tone={identidad.tono} icon={identidad.tono === "trust" ? <CheckCircleIcon size={14} /> : undefined}>
            {identidad.texto}
          </Badge>
        )}
        <Badge tone="neutral">{ROLE_LABELS[u.role] ?? u.role}</Badge>
        {u.is_test_account && <Badge tone="neutral">Cuenta de prueba</Badge>}
        <Badge tone={u.status === "active" ? "secondary" : "danger"}>
          {STATUS_LABELS[u.status] ?? u.status}
        </Badge>
        {u.created_at && <Badge tone="neutral">Desde {formatShiftDate(u.created_at)}</Badge>}
      </div>
    </div>
  );
  // «Recordarle» que verifique su identidad: sólo a quien trabaja, con la
  // cuenta activa (y propia) y sin identidad verificada ni un documento esperando.
  const seLePuedeRecordar =
    u.role === "worker" &&
    u.status === "active" &&
    !detail.shared_account &&
    !!detail.identity_status &&
    detail.identity_status !== "verificada" &&
    detail.identity_status !== "pendiente";
  const recordadoHacePoco =
    !!detail.identity_remind_after && new Date(detail.identity_remind_after) > new Date();
  const ultimoRecordatorio = seLePuedeRecordar && detail.identity_reminded_at;
  const notaRecordatorio = (recordatorio || ultimoRecordatorio) && (
    <div role="status" data-testid="nota-recordatorio" className="text-sm text-ink-soft">
      {recordatorio && <p className="font-semibold text-ink">{recordatorio}</p>}
      {ultimoRecordatorio && <p>Le recordaste el {diaYMes(ultimoRecordatorio)}</p>}
    </div>
  );
  const acciones = eliminada ? (
    <p data-testid="cuenta-eliminada" className="text-sm font-semibold text-ink-soft">
      Esta persona eliminó su cuenta. Ya no se puede reactivar ni cambiar.
    </p>
  ) : (
    <>
        {u.role !== "admin" && (
          <Button
            size="sm"
            variant="surface"
            leftIcon={<EyeIcon size={14} />}
            disabled={busy !== null}
            loading={busy === "impersonate"}
            onClick={handleImpersonate}
          >
            Ver como esta persona
          </Button>
        )}
        {!u.is_verified && (
          <Button
            size="sm"
            variant="surface"
            disabled={busy !== null}
            loading={busy === "verify"}
            onClick={() => act("verify")}
          >
            Confirmar email
          </Button>
        )}
        {detail.identity_status === "pendiente" && (
          <Button size="sm" variant="surface" disabled={busy !== null} onClick={() => router.push(`/admin/verificacion?persona=${u.id}`)}>
            Revisar identidad
          </Button>
        )}
        {seLePuedeRecordar && (
          <Button
            size="sm"
            variant="surface"
            disabled={busy !== null || recordadoHacePoco}
            loading={busy === "remind"}
            onClick={() => void recordarle()}
          >
            Recordarle
          </Button>
        )}
        {u.status === "active" ? (
          <Button
            size="sm"
            variant="danger"
            className={compu ? "admin-btn-peligro" : undefined}
            disabled={busy !== null || isMe}
            loading={busy === "suspend"}
            onClick={askSuspend}
          >
            {isMe ? "Sos vos" : "Suspender"}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy !== null}
            loading={busy === "activate"}
            onClick={() => act("activate")}
          >
            Reactivar
          </Button>
        )}
        {u.role !== "admin" && (
          <Button
            size="sm"
            variant="surface"
            disabled={busy !== null}
            loading={busy === "promote"}
            onClick={() => setConfirm("promote")}
          >
            Hacer admin
          </Button>
        )}
    </>
  );


  // Cuenta de prueba (ADR-0049): la marca sólo la pone o la saca la admin, y
  // sólo en una cuenta de prueba se puede dar por verificada la identidad
  // sin documentos (para probar «Elegir» y «Voy» de punta a punta).
  const puedeSerDePrueba = u.role === "worker" || u.role === "employer";
  const verificarDePrueba =
    u.is_test_account &&
    u.role === "worker" &&
    detail.identity_status !== null &&
    detail.identity_status !== "verificada";
  const cuentaDePrueba = puedeSerDePrueba && !eliminada && (
    <div data-testid="cuenta-de-prueba">
      <p className="text-sm text-ink-soft">
        {u.is_test_account
          ? "Sólo se cruza con otras cuentas de prueba y queda fuera de las métricas, del uso del plan y de la reputación de las cuentas reales."
          : "Marcala si la usan para probar la app: así no se cruza con cuentas reales ni ensucia los números."}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="surface"
          disabled={busy !== null || isMe}
          loading={busy === "test"}
          onClick={() => setConfirm("test")}
        >
          {u.is_test_account ? "Sacar la marca de prueba" : "Marcar como cuenta de prueba"}
        </Button>
        {verificarDePrueba && (
          <Button
            size="sm"
            variant="surface"
            disabled={busy !== null}
            loading={busy === "verify-test-identity"}
            onClick={() => act("verify-test-identity")}
          >
            Marcar identidad verificada
          </Button>
        )}
      </div>
      {verificarDePrueba && (
        <p className="mt-2 text-xs text-ink-soft">
          Sin documentos: sólo para probar «Elegir» y «Voy». En una cuenta real no se puede.
        </p>
      )}
    </div>
  );

  const dialogoConfirmar = (
      <Modal
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={
          confirm === "suspend"
            ? `¿Suspender a ${u.full_name}?`
            : confirm === "test"
              ? u.is_test_account
                ? `¿Sacarle la marca de prueba a ${u.full_name}?`
                : `¿Marcar a ${u.full_name} como cuenta de prueba?`
              : `¿Hacer admin a ${u.full_name}?`
        }
      >
        <p className="text-sm text-ink-soft">
          {confirm === "suspend"
            ? "No va a poder entrar a la app hasta que la reactives."
            : confirm === "test"
              ? u.is_test_account
                ? "Vuelve a cruzarse con las cuentas reales, y lo que haga cuenta en las métricas, el plan y la reputación. Si tiene la identidad verificada sin documentos, se le saca: para verificarse va a tener que presentar el DNI."
                : "Va a ver y cruzarse sólo con cuentas de prueba. Lo que haga no cuenta en las métricas, el plan ni la reputación de las cuentas reales, y la app no la mide."
              : "Va a ver y manejar todo el panel de administración, como vos."}
        </p>
        {confirm === "suspend" && (
          <div className="caja-suave mt-3 p-3.5" aria-live="polite">
            <p className="text-xs font-semibold text-ink-soft">Sus turnos</p>
            {preview ? (
              <ul className="mt-1.5 flex flex-col gap-1.5 text-sm text-ink">
                {suspensionImpactLines(preview).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : previewFailed ? (
              <p className="mt-1.5 text-sm text-danger-text">
                No pudimos contar sus turnos. Si la suspendés igual, se cancelan o reabren
                los que correspondan.
              </p>
            ) : (
              <p className="mt-1.5 text-sm text-ink-soft">Contando sus turnos…</p>
            )}
          </div>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="surface" size="sm" onClick={() => setConfirm(null)}>
            Volver
          </Button>
          <Button
            // «Hacer admin» con la acción principal (ámbar): `dark` daba 1,1:1
            // contra el diálogo en oscuro.
            variant={confirm === "suspend" ? "danger" : "primary"}
            size="sm"
            // Primero se ve qué toca: mientras se cuenta, no se confirma.
            disabled={confirm === "suspend" && preview === null && !previewFailed}
            onClick={() => {
              const action = confirm;
              setConfirm(null);
              if (action === "test") void setTestAccount(!u.is_test_account);
              else if (action) void act(action);
            }}
          >
            {confirm === "suspend"
              ? "Sí, suspender"
              : confirm === "test"
                ? u.is_test_account
                  ? "Sí, sacar la marca"
                  : "Sí, es de prueba"
                : "Sí, hacer admin"}
          </Button>
        </div>
      </Modal>
  );

  const datosTrabajador = detail.worker && (
    <>
      <div className="hechos-compu grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Fact label="Turnos completados" value={detail.worker.events_completed} />
        <Fact label="Calificación" value={formatRatingOrNone(detail.worker.rating)} />
        <Fact label="Puntualidad" value={formatPunctualityOrNone(detail.worker)} />
        <Fact label="Nivel" value={levelLabel(detail.worker.level)} />
        <Fact label="Cancelaciones" value={detail.worker.cancellations} />
        <Fact label="No se presentó" value={detail.worker.no_shows} />
        {/* ADR-0061: sólo si lo usó, para ver quién avisa sin ubicación seguido. */}
        {(detail.worker.arrival_reports ?? 0) > 0 && (
          <Fact label="Avisó la llegada sin ubicación" value={detail.worker.arrival_reports ?? 0} />
        )}
        <Fact label="Experiencia" value={`${detail.worker.years_experience} años`} />
        <Fact label="Disponible" value={detail.worker.is_available ? "Sí" : "No"} />
      </div>
      <p className="mt-4 text-sm text-ink-soft">
        {detail.worker.skills.map(skillLabel).join(" · ") || "Sin puestos cargados"}
        {detail.worker.city ? ` — ${detail.worker.city}` : ""}
      </p>
    </>
  );

  const datosComercio = detail.company && (
    <>
      <p className="font-semibold text-ink">{detail.company.name}</p>
      <p className="text-sm text-ink-soft">
        {[detail.company.address, detail.company.city].filter(Boolean).join(", ") ||
          "Sin dirección cargada"}
      </p>
      <div className="hechos-compu mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Fact label="Turnos publicados" value={detail.company.events_published} />
        <Fact label="Calificación" value={formatRatingOrNone(detail.company.rating)} />
        <Fact
          label="Paga a tiempo"
          value={hasPaymentRate(detail.company.payments_recorded, detail.company.events_published)
              ? formatPunctuality(detail.company.on_time_payment_rate)
              : "Sin pagos"}
        />
        <Fact label="Cancelaciones tardías" value={detail.company.late_cancellations} />
      </div>
    </>
  );

  const plan = !eliminada && detail.company && detail.subscription && token && (
    <PlanCompromiso
      userId={detail.user.id}
      token={token}
      summary={detail.subscription}
      onChange={(subscription) => setDetail({ ...detail, subscription })}
    />
  );

  const filasTurnos = detail.recent_shifts.map((s) => {
    const name = s.title || skillLabel(s.position);
    const closeAction = s.admin_close;
    return (
      <li key={s.id} className={compu ? "py-3" : "px-4 py-3"}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-medium text-ink">{name}</p>
            <p className="text-xs text-ink-soft">
              {formatShiftDate(s.start_at)} · {formatAmountDue(s)}
            </p>
          </div>
          {/* Sin achicarse: un título largo cortaba el estado en dos
              renglones («Check-» / «in») a 390 px. */}
          <div className="shrink-0 whitespace-nowrap">
            {s.absent ? (
              <Badge tone="danger">No se presentó</Badge>
            ) : (
              <Badge tone="neutral">
                {SHIFT_STATUS_LABELS[s.status as ShiftStatus] ?? s.status}
              </Badge>
            )}
          </div>
        </div>
        {closeAction && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="text-xs text-ink-soft">{adminCloseHint(closeAction)}</p>
            <Button
              size="sm"
              variant="surface"
              disabled={tapGuard.locked || busy !== null}
              onClick={() =>
                void tapGuard.run(() =>
                  setClosing({ id: s.id, name, action: closeAction })
                )
              }
            >
              Cerrar turno
            </Button>
          </div>
        )}
      </li>
    );
  });
  const sinTurnosQueHacer = detail.company
    ? "Aparecen acá cuando publique su primer turno."
    : "Aparecen acá cuando un local elija a esta persona para un turno.";
  const turnos = (
    <ul className={compu ? "filas-compu" : "perfil-filas !mt-2"}>{filasTurnos}</ul>
  );

  const dialogoCerrar = closing && token && (
    <CerrarTurnoDialog
      key={closing.id}
      target={closing}
      token={token}
      tapGuard={tapGuard}
      onClose={() => setClosing(null)}
      onChanged={load}
    />
  );

  const resenas = (detail.worker || detail.company) && token && (
    <ResenasDePersona key={u.id} userId={u.id} token={token} compu={compu} />
  );

  const filasTickets = detail.tickets.map((t) => (
    <li key={t.id}>
      <Link
        href={`/support/${t.id}`}
        className={`admin-fila-link flex items-center justify-between gap-3 py-3 ${compu ? "" : "px-4"}`}
      >
        <p className="truncate font-medium text-ink">{t.subject}</p>
        <Badge tone={t.status === "abierto" ? "secondary" : "neutral"}>
          {TICKET_STATUS_LABELS[t.status] ?? t.status}
        </Badge>
      </Link>
    </li>
  ));
  const tickets = (
    <ul className={compu ? "filas-compu" : "perfil-filas !mt-2"}>{filasTickets}</ul>
  );

  if (compu) {
    return (
      <div className="admin-grilla admin-grilla-alta">
        <AdminHeading title={u.full_name} subtitle={u.email} volver={volver} />
        <AdminCola>{acciones}</AdminCola>
        {dialogoConfirmar}
        {dialogoCerrar}
        {notaRecordatorio && <div className="admin-c12">{notaRecordatorio}</div>}
        {error && (
          <div className="admin-c12">
            <ErrorBanner message={error} />
          </div>
        )}
        <div className="admin-c4 admin-col admin-ficha-izq">
          <TarjetaAdmin protagonista className="tarjeta-compu-quien">
            {quien}
          </TarjetaAdmin>
          {cuentaDePrueba && <TarjetaAdmin titulo="Cuenta de prueba">{cuentaDePrueba}</TarjetaAdmin>}
          <TarjetaAdmin titulo="Soporte">
            {detail.tickets.length === 0 ? (
              <p className="text-sm text-ink-soft">No hizo consultas.</p>
            ) : (
              tickets
            )}
          </TarjetaAdmin>
        </div>
        <div className="admin-c8 admin-col admin-ficha-der">
          {datosTrabajador && <TarjetaAdmin titulo="Como trabajador">{datosTrabajador}</TarjetaAdmin>}
          {datosComercio && <TarjetaAdmin titulo="Como comercio">{datosComercio}</TarjetaAdmin>}
          {plan}
          {(detail.worker || detail.company) && (
            <TarjetaAdmin titulo="Turnos recientes">
              {detail.recent_shifts.length === 0 ? (
                <EmptyState compacto title="Todavía no tiene turnos." queHacer={sinTurnosQueHacer} />
              ) : (
                turnos
              )}
            </TarjetaAdmin>
          )}
          {resenas}
        </div>
      </div>
    );
  }

  return (
    <div>
      <AdminHeading title={u.full_name} subtitle={u.email} volver={volver} />

      {quien}

      {error && (
        <div className="mt-4">
          <ErrorBanner message={error} />
        </div>
      )}

      <div className="mt-5 flex flex-wrap gap-2">{acciones}</div>
      {notaRecordatorio && <div className="mt-2 px-1">{notaRecordatorio}</div>}

      {dialogoConfirmar}

      {detail.worker && (
        <div className="mt-8">
          <SectionLabel>Como trabajador</SectionLabel>
          <div className="tarjeta-suave mt-2 p-5">{datosTrabajador}</div>
        </div>
      )}

      {detail.company && (
        <div className="mt-8">
          <SectionLabel>Como comercio</SectionLabel>
          <div className="tarjeta-suave mt-2 p-5">{datosComercio}</div>
        </div>
      )}

      {plan}

      {(detail.worker || detail.company) && (
        <div className="mt-8">
          <SectionLabel>Turnos recientes</SectionLabel>
          {detail.recent_shifts.length === 0 ? (
            <EmptyState compacto className="mt-2 px-1" title="Todavía no tiene turnos." queHacer={sinTurnosQueHacer} />
          ) : (
            turnos
          )}
        </div>
      )}

      {resenas}

      {dialogoCerrar}

      {cuentaDePrueba && (
        <div className="mt-8">
          <SectionLabel>Cuenta de prueba</SectionLabel>
          {/* Sobre el papel, como las acciones de arriba: dentro de una
              tarjeta blanca los botones claros no se distinguen. */}
          <div className="mt-2 px-1">{cuentaDePrueba}</div>
        </div>
      )}

      <div className="mt-8">
        <SectionLabel>Soporte</SectionLabel>
        {detail.tickets.length === 0 ? (
          <p className="mt-2 px-1 text-sm text-ink-soft">No hizo consultas.</p>
        ) : (
          tickets
        )}
      </div>
    </div>
  );
}
