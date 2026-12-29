"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sinLoEnviado, useLoEnviado } from "@/lib/lo-enviado";
import { useAlgoSinEnviar } from "@/lib/sin-enviar";
import { useLiveRefresh } from "@/lib/live-refresh";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { SubpaginaSuave } from "@/components/profile/ProfileParts";
import { useRequireAuth } from "@/lib/use-require-auth";
import { useEsCompu } from "@/lib/use-es-compu";
import { useIdempotencyKeys } from "@/lib/idempotency";
import Link from "next/link";
import { SupportTicketDetail, TicketSuggestion, TICKET_CATEGORY_LABELS } from "@/lib/types";
import { formatShiftDate, formatShiftTime } from "@/lib/datetime";
import { Badge, Button, CardSkeletons, ErrorBanner, MessageBubble, Modal, useToast } from "@/components/ui";
import { SparklesIcon } from "@/components/icons";

// Sólo lo ve el admin («quién abrió la consulta»). A la persona, las respuestas
// del admin le llegan firmadas «Equipo de Oído» (decisión 2026-12-20).
/** El tope de una respuesta (lo acepta así el servidor). */
const MAX_RESPUESTA = 2000;

const ROLE_LABELS: Record<string, string> = {
  worker: "Trabajador",
  employer: "Comercio",
  admin: "Admin",
};

export default function SupportTicketPage() {
  const { token, user } = useRequireAuth();
  const toast = useToast();
  const compu = useEsCompu();
  const params = useParams<{ id: string }>();
  const [ticket, setTicket] = useState<SupportTicketDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  useAlgoSinEnviar(reply.trim() !== "");
  // Lo último del campo, para quien contesta después de un pedido: se puede
  // haber seguido escribiendo mientras tanto.
  const replyRef = useRef(reply);
  useEffect(() => {
    replyRef.current = reply;
  }, [reply]);
  const loEnviado = useLoEnviado();
  const [sending, setSending] = useState(false);
  const [closing, setClosing] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const { keyFor, clear } = useIdempotencyKeys();
  const [reopening, setReopening] = useState(false);
  // Sugerencia interna de IA (sólo admin): resume el ticket y precarga una
  // respuesta propuesta en el campo de abajo — nunca contesta directo,
  // siempre queda a mano para revisar/editar antes de mandar.
  const [suggestion, setSuggestion] = useState<TicketSuggestion | null>(null);
  const [suggesting, setSuggesting] = useState(false);

  // `silent`: con la consulta ya en pantalla se pone al día sin el esqueleto
  // de carga, que desmonta el campo de la respuesta (se va el foco y lo que
  // se está escribiendo deja de entrar), y sin pisarla con un error pasajero.
  const load = useCallback(
    (options?: { silent?: boolean }) => {
      if (!token) return;
      const silent = options?.silent === true;
      if (!silent) setLoading(true);
      return api
        .get<SupportTicketDetail>(`/support/tickets/${params.id}`, token)
        .then((data) => {
          setTicket(data);
          setError(null);
        })
        .catch((err) => {
          if (!silent) setError(getErrorMessage(err, "No se pudo cargar la consulta"));
        })
        .finally(() => setLoading(false));
    },
    [token, params.id],
  );

  useEffect(() => {
    load();
  }, [load]);

  // Llega una respuesta (o se toca su aviso) con la consulta abierta: aparece
  // sin recargar la pantalla. Antes cargaba una sola vez, al entrar.
  useLiveRefresh(load, { paused: sending || closing || reopening || confirmClose });

  async function sendReply(e: React.FormEvent) {
    e.preventDefault();
    // El campo sigue habilitado mientras la respuesta viaja.
    const enviado = reply;
    if (!token || !enviado.trim() || sending) return;
    setSending(true);
    loEnviado.sale(enviado);
    // U012: reintentar el mismo texto reusa la key (no duplica el mensaje).
    const attempt = `reply:${enviado}`;
    try {
      await api.post(
        `/support/tickets/${params.id}/messages`,
        { body: enviado },
        token,
        undefined,
        keyFor(attempt)
      );
      clear(attempt);
      // Se va sólo lo que salió: lo escrito mientras tanto queda en el campo.
      const quitar = loEnviado.sigueAlPrincipio();
      setReply((actual) => (quitar ? sinLoEnviado(actual, enviado) : actual));
      load({ silent: true });
    } catch (err) {
      toast(getErrorMessage(err, "No se pudo enviar el mensaje"), "error");
    } finally {
      setSending(false);
    }
  }

  async function requestAiSuggestion() {
    if (!token) return;
    setSuggesting(true);
    try {
      const data = await api.post<TicketSuggestion>(
        `/support/tickets/${params.id}/ai-suggestion`,
        undefined,
        token
      );
      // No pisa lo escrito: va debajo. «Regenerar» cambia sólo la sugerencia
      // anterior, si sigue igual al final del campo.
      const anterior = suggestion?.suggested_reply;
      const actual = replyRef.current;
      const propio = (
        anterior && actual.endsWith(anterior) ? actual.slice(0, -anterior.length) : actual
      ).trimEnd();
      const junto = propio ? `${propio}\n\n${data.suggested_reply}` : data.suggested_reply;
      if (propio && junto.length > MAX_RESPUESTA) {
        toast("La sugerencia no entra debajo de lo que escribiste. Acortá tu texto y probá de nuevo.", "error");
        return;
      }
      setSuggestion(data);
      setReply(junto);
    } catch (err) {
      toast(getErrorMessage(err, "No pudimos generar una sugerencia. Respondé a mano."), "error");
    } finally {
      setSuggesting(false);
    }
  }

  async function closeTicket() {
    if (!token) return;
    setClosing(true);
    setConfirmClose(false);
    try {
      await api.post(`/support/tickets/${params.id}/close`, undefined, token);
      toast("Consulta cerrada");
      load();
    } catch (err) {
      toast(getErrorMessage(err, "No se pudo cerrar la consulta"), "error");
    } finally {
      setClosing(false);
    }
  }

  async function reopenTicket() {
    if (!token) return;
    setReopening(true);
    try {
      await api.post(`/support/tickets/${params.id}/reopen`, undefined, token);
      toast("Consulta reabierta");
      load();
    } catch (err) {
      toast(getErrorMessage(err, "No se pudo reabrir la consulta"), "error");
    } finally {
      setReopening(false);
    }
  }

  const isAdmin = user?.role === "admin";
  // La vuelta del cielo: a la lista de quien mira (la del admin es otra).
  const volver = isAdmin
    ? { href: "/admin/support", label: "Volver a las consultas" }
    : { href: "/support", label: "Volver a Soporte" };

  if (loading) {
    return (
      <SubpaginaSuave title="Soporte" volver={volver} lectura tarjetas>
        <CardSkeletons />
      </SubpaginaSuave>
    );
  }

  if (error || !ticket) {
    return (
      <SubpaginaSuave title="Soporte" volver={volver} lectura tarjetas>
        <ErrorBanner message={error ?? "Consulta no encontrada"} onRetry={load} />
      </SubpaginaSuave>
    );
  }

  const isClosed = ticket.status === "cerrado";

  const datos = (
    <>
      {/* ADR-0033: el título de la tarjeta, sólo desde `lg` (en el celular y la
          tablet los datos son una franja sin título). */}
      <h2 className="tarjeta-compu-titulo hidden lg:mb-3.5 lg:block">Datos de la consulta</h2>
      <div className="flex justify-end lg:justify-start">
        <Badge
          tone={isClosed ? "neutral" : "secondary"}
          className={isClosed ? "pastilla-compu" : "pastilla-compu pastilla-compu-ok"}
        >
          {isClosed ? "Cerrado" : "Abierto"}
        </Badge>
      </div>

      {isAdmin && ticket.opened_by && (
        <p className="soporte-abierto-por mt-3 text-sm text-ink-soft">
          Abierto por{" "}
          <Link
            href={`/admin/personas/${ticket.opened_by.user_id}`}
            className="font-semibold text-primary-text underline-offset-2 hover:underline"
          >
            {ticket.opened_by.full_name}
          </Link>{" "}
          ({ROLE_LABELS[ticket.opened_by.role] ?? ticket.opened_by.role})
        </p>
      )}

      {(ticket.references?.shift || ticket.references?.company) && (
        <div
          data-testid="ticket-reference"
          className="soporte-referencia mt-3 rounded-[var(--radius-card)] bg-surface px-4 py-3 text-sm ring-1 ring-line"
        >
          {ticket.references.shift && (
            <p className="text-ink/70">
              <span className="text-ink-soft">Turno: </span>
              {isAdmin ? (
                <Link
                  href={`/turno/${ticket.references.shift.id}`}
                  className="font-semibold text-primary-text underline-offset-2 hover:underline"
                >
                  {ticket.references.shift.title}
                </Link>
              ) : (
                <span className="font-semibold text-ink">{ticket.references.shift.title}</span>
              )}{" "}
              · {formatShiftDate(ticket.references.shift.start_at)}{" "}
              {formatShiftTime(ticket.references.shift.start_at)}
              {ticket.references.shift.company_name
                ? ` · ${ticket.references.shift.company_name}`
                : ""}
            </p>
          )}
          {ticket.references.company && !ticket.references.shift && (
            <p className="text-ink/70">
              <span className="text-ink-soft">Comercio: </span>
              {isAdmin && ticket.references.company.user_id ? (
                <Link
                  href={`/admin/personas/${ticket.references.company.user_id}`}
                  className="font-semibold text-primary-text underline-offset-2 hover:underline"
                >
                  {ticket.references.company.name}
                </Link>
              ) : (
                <span className="font-semibold text-ink">{ticket.references.company.name}</span>
              )}
            </p>
          )}
          {isAdmin && ticket.references.shift && ticket.references.company?.user_id && (
            <p className="mt-1 text-ink/70">
              <span className="text-ink-soft">Ficha del comercio: </span>
              <Link
                href={`/admin/personas/${ticket.references.company.user_id}`}
                className="font-semibold text-primary-text underline-offset-2 hover:underline"
              >
                {ticket.references.company.name}
              </Link>
            </p>
          )}
        </div>
      )}

      {/* ADR-0033: desde `lg`, «Cerrar consulta» va al pie de «Datos de la consulta»
          (en el celular y la tablet sigue junto a «Enviar»). */}
      {compu && !isClosed && (
        <div className="mt-auto pt-5">
          <Button
            type="button"
            variant="surface"
            className="boton-compu boton-compu-sec w-full"
            onClick={() => setConfirmClose(true)}
            loading={closing}
          >
            Cerrar consulta
          </Button>
        </div>
      )}
    </>
  );

  return (
    // Con la dirección suave (ADR-0028, 2026-11-21): el asunto es el título
    // sobre el cielo, con la vuelta a la lista; la conversación va en la hoja.
    // ADR-0033 (2026-12-08, maqueta `compu-tarjetas/soporte-ticket.html`): desde
    // `lg`, la conversación (8 columnas) y «Datos del ticket» (4) en dos tarjetas.
    <SubpaginaSuave title={ticket.subject} bajada={TICKET_CATEGORY_LABELS[ticket.category]} volver={volver} lectura tarjetas datos={datos} datosLabel="Datos de la consulta">
      <div className="tarjeta-compu soporte-conversacion-compu">
      <div className="mt-5 space-y-3 md:mt-4 lg:mt-0">
        {ticket.messages.map((m) => {
          const isMine = m.sender_user_id === user?.id;
          return (
            <MessageBubble key={m.id} mine={isMine} author={isMine ? "Vos" : isAdmin ? "Usuario" : "Equipo de Oído"}>
              {m.body}
            </MessageBubble>
          );
        })}
      </div>

      {!isClosed || isAdmin ? (
        <form onSubmit={sendReply} className="mt-5 flex flex-col gap-2.5 lg:mt-auto lg:pt-5">
          {isAdmin && (
            <div className="rounded-[var(--radius-card)] bg-surface p-3.5 ring-1 ring-line">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-ink/70">
                  <SparklesIcon size={16} className="text-primary" /> Sugerencia de IA
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="surface"
                  loading={suggesting}
                  onClick={requestAiSuggestion}
                >
                  {suggestion ? "Regenerar" : "Sugerir"}
                </Button>
              </div>
              {suggestion && (
                <p className="mt-2 text-sm text-ink-soft">{suggestion.summary}</p>
              )}
              {suggestion && (
                // De dónde sale el criterio: cada ticket que se cierra con una
                // respuesta mejora las sugerencias siguientes.
                <p data-testid="memoria-soporte" className="mt-1 text-caption text-ink-soft">
                  {suggestion.precedents_used
                    ? `Se apoya en ${suggestion.precedents_used} ${
                        suggestion.precedents_used === 1 ? "caso que ya resolviste" : "casos que ya resolviste"
                      } en esta categoría.`
                    : "Todavía no hay casos resueltos en esta categoría: la sugerencia sale sólo de esta conversación."}
                </p>
              )}
              <p className="mt-1.5 text-xs text-ink-soft">
                Sólo precarga la respuesta de abajo (si ya escribiste, va debajo) — revisala antes
                de mandar, nunca le contesta directo al usuario.
              </p>
            </div>
          )}
          {isAdmin && isClosed && (
            <p className="text-sm text-ink-soft">
              Esta consulta está cerrada. Si le escribís, se reabre y la persona puede contestar.
            </p>
          )}
          <textarea
            value={reply}
            onChange={(e) => {
              loEnviado.cambia(e.target.value);
              setReply(e.target.value);
            }}
            placeholder="Escribí tu respuesta..."
            aria-label="Tu respuesta"
            maxLength={MAX_RESPUESTA}
            rows={3}
            className="campo w-full px-4 py-3 text-body text-ink outline-none"
          />
          <div className="flex gap-2">
            <Button
              type="submit"
              className="boton-compu boton-compu-ambar"
              loading={sending}
              disabled={!reply.trim()}
              aria-describedby={!reply.trim() ? "respuesta-motivo" : undefined}
            >
              Enviar
            </Button>
            {!isClosed && !compu && (
              <Button type="button" variant="surface" onClick={() => setConfirmClose(true)} loading={closing}>
                Cerrar consulta
              </Button>
            )}
            {isClosed && isAdmin && (
              <Button
                type="button"
                variant="surface"
                className="boton-compu boton-compu-sec"
                onClick={reopenTicket}
                loading={reopening}
              >
                Reabrir
              </Button>
            )}
          </div>
          <span id="respuesta-motivo" className="sr-only">
            Escribí tu respuesta para enviar.
          </span>
        </form>
      ) : (
        <p className="mt-5 text-center text-sm text-ink-soft">
          Esta consulta está cerrada. Si necesitás algo más, hacé una nueva.
        </p>
      )}
      </div>
      <Modal open={confirmClose} onClose={() => setConfirmClose(false)} title="¿Cerrar esta consulta?">
        <p className="text-sm text-ink-soft">
          {isAdmin
            ? "La persona ya no va a poder contestar. Podés reabrirla cuando quieras."
            : "Ya no vas a poder escribir en esta consulta. Si necesitás algo más, vas a tener que hacer una nueva."}
        </p>
        {reply.trim() !== "" && (
          <p className="mt-2 text-sm font-semibold text-ink">
            Tenés una respuesta escrita sin enviar: si cerrás ahora, no se envía.
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="surface" size="sm" onClick={() => setConfirmClose(false)}>
            Volver
          </Button>
          <Button size="sm" onClick={closeTicket}>
            Sí, cerrar
          </Button>
        </div>
      </Modal>
    </SubpaginaSuave>
  );
}
