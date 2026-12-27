"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api, ApiError } from "@/lib/api";
import { getErrorMessage, isNotFound } from "@/lib/errors";
import { reportShiftHref } from "@/lib/support-reference";
import { useRequireAuth } from "@/lib/use-require-auth";
import { CHAT_ROLES } from "@/lib/chat-roles";
import { useWebSocket } from "@/lib/useWebSocket";
import { conLoQueLlego, llegadosDesde, MARGEN_EN_VIVO_MS } from "@/lib/chat-al-dia";
import { sinLoEnviado, useLoEnviado } from "@/lib/lo-enviado";
import { useAlgoSinEnviar } from "@/lib/sin-enviar";
import { ChatMessage, SKILL_LABELS, Shift } from "@/lib/types";
import { CheckCheckIcon, CheckIcon, ChevronLeftIcon } from "@/components/icons";
import { formatShiftTime } from "@/lib/datetime";
import { Avatar, ErrorBanner, MessageBubble, Skeleton } from "@/components/ui";
import {
  shiftLabel,
  useConversation,
  useConversationsControl,
} from "../ConversationsContext";
import { LIMITES } from "@/lib/limites";
import { useIdempotencyKeys } from "@/lib/idempotency";
import { useListo } from "@/lib/use-listo";

/** Eventos que llegan por el socket de la conversación: un mensaje nuevo, o
 *  el aviso de que la otra parte ya leyó lo que le mandamos (confirmación de
 *  lectura estilo WhatsApp, Julieta 2026-07-30). */
type ChatWsEvent =
  | ({ type: "message" } & ChatMessage)
  | { type: "read"; reader_user_id: string };

function ChatBubblesSkeleton() {
  const widths = ["w-1/2", "w-2/3", "w-1/3", "w-3/5"];
  return (
    <div className="space-y-2" aria-hidden>
      {widths.map((w, i) => (
        <div
          key={i}
          className={`flex ${i % 2 === 0 ? "justify-start" : "justify-end"}`}
        >
          <Skeleton className={`h-9 ${w} max-w-[75%] rounded-2xl`} />
        </div>
      ))}
    </div>
  );
}

export default function ConversationPage() {
  const { token, user } = useRequireAuth({ roles: CHAT_ROLES });
  const params = useParams<{ shiftId: string }>();
  const shiftId = params.shiftId;
  const listed = useConversation(shiftId);
  const { reload: reloadConversations, ready: conversationsReady } =
    useConversationsControl();
  // U016: una conversación nueva (todavía sin mensajes) no figura en la lista
  // del layout, y el encabezado quedaba vacío. Si la lista ya cargó y no la
  // trae, se pide el turno para mostrar con quién es y de qué turno.
  const [fromShift, setFromShift] = useState<{
    name: string;
    title: string;
    photo: string | null;
  } | null>(null);
  const conversation = listed
    ? {
        name: listed.other_party_name,
        title: shiftLabel(listed.shift_title),
        photo: listed.other_party_photo,
      }
    : fromShift;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  useAlgoSinEnviar(draft.trim() !== "");
  const loEnviado = useLoEnviado();
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  // El servidor no dejó salir el mensaje por lo que dice (links, contactos,
  // contenido, largo): no se reintenta igual, se corrige el texto.
  const [blocked, setBlocked] = useState(false);
  // El turno se canceló, quedó sin cubrir o terminó hace más de un mes: se
  // puede leer, no escribir (el backend contesta `chat_cerrado` al enviar).
  const [closed, setClosed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const { keyFor, clear } = useIdempotencyKeys();
  // Cuándo llegó cada mensaje por el canal en vivo (id → reloj de la página).
  const llegadas = useRef(new Map<string, number>());
  const load = useCallback(async () => {
    if (!token) return;
    try {
      const desde = performance.now() - MARGEN_EN_VIVO_MS;
      const data = await api.get<ChatMessage[]>(
        `/chats/${shiftId}/messages`,
        token,
      );
      // Sin pisar lo que llegó en vivo mientras esta respuesta viajaba. Sólo
      // eso: el resto de lo que hay en pantalla lo reemplaza la lista.
      const recien = llegadosDesde(llegadas.current, desde);
      setMessages((enPantalla) => conLoQueLlego(data, enPantalla, recien));
      setError(null);
      setNotFound(false);
    } catch (err) {
      setNotFound(isNotFound(err));
      setError(getErrorMessage(err, "Error al cargar la conversación"));
    } finally {
      setLoading(false);
    }
  }, [token, shiftId]);

  // Si la conversación ya está cerrada se sabe al abrirla, antes de escribir
  // (`GET /chats/{id}/estado`, la misma regla que el envío). Si la pregunta
  // falla no se cierra nada: lo dirá el servidor al enviar.
  useEffect(() => {
    if (!token) return;
    let vigente = true;
    api
      .get<{ closed?: boolean }>(`/chats/${shiftId}/estado`, token)
      .then((estado) => {
        if (vigente && estado?.closed === true) setClosed(true);
      })
      .catch(() => {});
    return () => {
      vigente = false;
    };
  }, [token, shiftId]);

  // El GET es el que marca leído (`ChatService.list_messages`) y el que le
  // avisa a la otra parte. Sólo se pide con la pestaña a la vista: un chat
  // abierto en segundo plano no leyó nada (la misma regla que `lib/avisos.tsx`).
  // Lo que quedó sin pedir se pide al volver a verla.
  const pendienteDeVer = useRef(false);
  // De a un pedido por vez: lo que se pide mientras hay uno viajando espera
  // a que termine y sale después. Así un pedido nunca se suma a otro que
  // salió antes de que existiera el mensaje que lo motivó (dos mensajes
  // seguidos), y el último en llegar es siempre el más nuevo.
  const enCurso = useRef<Promise<void> | null>(null);
  const hayOtroPedido = useRef(false);
  // El pedido que espera sale con la carga de AHORA (la sesión puede haber
  // llegado mientras tanto), no con la de cuando arrancó la tanda.
  const cargar = useRef(load);
  useLayoutEffect(() => {
    cargar.current = load;
  }, [load]);
  const ponerAlDia = useCallback((): Promise<void> => {
    if (enCurso.current) {
      hayOtroPedido.current = true;
      return enCurso.current;
    }
    const tanda = (async () => {
      do {
        hayOtroPedido.current = false;
        await cargar.current();
      } while (hayOtroPedido.current);
    })().finally(() => {
      enCurso.current = null;
    });
    enCurso.current = tanda;
    return tanda;
  }, []);
  const cargarSiSeVe = useCallback(() => {
    if (document.visibilityState === "hidden") {
      pendienteDeVer.current = true;
      return;
    }
    pendienteDeVer.current = false;
    void ponerAlDia();
  }, [ponerAlDia]);

  // Al entrar, y de nuevo cuando llega la sesión o cambia la conversación.
  useEffect(() => {
    cargarSiSeVe();
  }, [cargarSiSeVe, load]);

  useEffect(() => {
    function alVolver() {
      if (document.visibilityState === "visible" && pendienteDeVer.current) cargarSiSeVe();
    }
    document.addEventListener("visibilitychange", alVolver);
    return () => document.removeEventListener("visibilitychange", alVolver);
  }, [cargarSiSeVe]);

  const role = user?.role;
  const miId = user?.id;
  useEffect(() => {
    if (!token || !conversationsReady || listed) return;
    let cancelled = false;
    api
      .get<Shift>(`/shifts/${shiftId}`, token)
      .then((shift) => {
        if (cancelled) return;
        // El comercio chatea con quien tomó el turno; el trabajador, con el
        // comercio. El detalle de un turno no trae el nombre del trabajador
        // (sólo el panel `/shifts/me`), así que al comercio se le dice
        // «Trabajador asignado» hasta que la lista traiga el nombre.
        setFromShift({
          name:
            role === "employer"
              ? (shift.worker_name ?? "Trabajador asignado")
              : (shift.company_name ?? "Comercio"),
          title: shift.title ?? SKILL_LABELS[shift.position],
          photo: role === "employer" ? null : shift.company_logo_url,
        });
      })
      .catch(() => {
        // Sin el turno, el encabezado queda como estaba: no es un error.
      });
    return () => {
      cancelled = true;
    };
  }, [token, shiftId, conversationsReady, listed, role]);

  const { status: wsStatus } = useWebSocket<ChatWsEvent>(
    token ? `/chats/${shiftId}/ws` : null,
    token,
    (event) => {
      if (event.type === "read") {
        // La otra parte acaba de leer: lo que ELLA no mandó (o sea, lo que
        // mandamos nosotros) ahora está leído. No hace falta pedirle nada
        // al backend, ya sabemos qué mensajes cambian.
        setMessages((prev) =>
          prev.map((m) =>
            m.sender_user_id !== event.reader_user_id
              ? { ...m, read: true }
              : m,
          ),
        );
        return;
      }
      const message: ChatMessage = event;
      llegadas.current.set(message.id, performance.now());
      setMessages((prev) =>
        prev.some((m) => m.id === message.id) ? prev : [...prev, message],
      );
      // Llegó con el chat abierto: se marca leído igual que al entrar. Sin
      // esto quedaba «sin leer» para quien lo mandó y en la lista de chats.
      if (message.sender_user_id !== miId) cargarSiSeVe();
    },
    useCallback(() => {
      // Cada vez que el canal queda abierto se vuelve a pedir la conversación:
      // lo que la otra parte mandó mientras no había canal no llega por él.
      // También la primera vez: entre la carga inicial y la apertura pasa un
      // rato (hay que pedir el pase), y un mensaje de ese rato no se veía.
      cargarSiSeVe();
    }, [cargarSiSeVe]),
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const [copiado, avisarCopiado] = useListo("Copiado");
  async function copiarLoEscrito() {
    try {
      await navigator.clipboard.writeText(draft);
      avisarCopiado();
    } catch {
      // Sin permiso de portapapeles: el texto queda a la vista y se selecciona.
    }
  }

  async function sendMessage() {
    // El campo sigue habilitado mientras el mensaje viaja.
    const enviado = draft;
    const body = enviado.trim();
    if (!body || !token || sending) return;
    setSending(true);
    loEnviado.sale(enviado);
    setSendError(null);
    setBlocked(false);
    // Sin mensajes todavía, el hilo no figura en la lista del layout: con el
    // primero pasa a figurar y hay que volver a pedirla (U016).
    const firstMessage = !listed || messages.length === 0;
    // U012: un reintento del MISMO texto reusa la key (el backend no duplica
    // el mensaje); si el texto cambió es otro pedido y lleva key nueva.
    const attempt = `${shiftId}:${body}`;
    try {
      await api.post(
        `/chats/${shiftId}/messages`,
        { body },
        token,
        undefined,
        keyFor(attempt),
      );
      clear(attempt);
      // Se va sólo lo que salió: lo escrito mientras tanto queda en el campo.
      const quitar = loEnviado.sigueAlPrincipio();
      setDraft((actual) => (quitar ? sinLoEnviado(actual, enviado) : actual));
      if (firstMessage) reloadConversations();
      await ponerAlDia();
    } catch (err) {
      // No borramos el draft: el usuario no debería tener que reescribir el
      // mensaje si el envío falló.
      // Por el código y no por el 409: ese status también llega cuando un
      // reintento alcanza al primer envío todavía en curso.
      if (err instanceof ApiError && err.code === "chat_cerrado") {
        setClosed(true);
        return;
      }
      setBlocked(
        err instanceof ApiError &&
          err.status === 422 &&
          !!err.code &&
          err.code.startsWith("chat_"),
      );
      setSendError(getErrorMessage(err, "No se pudo enviar el mensaje"));
    } finally {
      setSending(false);
    }
  }

  // U099: si la conversación no existe para mí (turno ajeno, inexistente o sin
  // persona asignada: el backend responde 404 sin distinguir), no hay a quién
  // escribirle. Un error de red transitorio NO oculta el formulario.
  const unavailable = !loading && notFound && messages.length === 0;

  function send(e: React.FormEvent) {
    e.preventDefault();
    sendMessage();
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {/* Encabezado: con quién y de qué turno (auditoría visual 2026-09-24).
          En el celular es el cielo corto de la pantalla, con la vuelta en un
          botón de vidrio; en la compu la lista ya queda fija al costado (ver
          layout.tsx), así que va sobre la hoja, sin vuelta y con una raya
          debajo (`.cielo-celular` apaga el cielo desde `md`). */}
      <div className="chats-cabeza-compu app-cielo cielo-limpio cielo-celular flex shrink-0 items-center gap-3 px-4 pb-10 pt-3 md:border-b md:border-line md:px-5 md:py-3.5">
        <Link
          href="/chats"
          aria-label="Volver a mensajes"
          className="boton-vidrio h-11 w-11 shrink-0"
        >
          <ChevronLeftIcon size={20} />
        </Link>
        {conversation && (
          <>
            <Avatar
              src={conversation.photo}
              name={conversation.name}
              size="md"
              cielo
            />
            <div className="min-w-0">
              <p className="chats-cabeza-nombre truncate text-h3 font-extrabold leading-tight">
                {conversation.name}
              </p>
              <p className="chats-cabeza-turno mt-0.5 truncate text-caption font-semibold">
                {conversation.title}
              </p>
            </div>
          </>
        )}
        {/* Discreto y sin acento, como en el detalle del turno: abre Soporte
            con este turno ya atado. */}
        {!unavailable && (
          <Link
            href={reportShiftHref(shiftId)}
            className="ml-auto inline-flex h-11 shrink-0 items-center px-1 text-caption font-semibold underline underline-offset-2"
          >
            Reportar
          </Link>
        )}
      </div>

      {/* La hoja sube sobre el cielo (en la compu ya es la del layout). */}
      <div className="hoja-celular -mt-7 flex min-h-0 flex-1 flex-col md:mt-0">
        {/* Qué es este chat: una línea fija, sin acento. */}
        <p
          data-testid="chat-aviso"
          className="shrink-0 border-b border-line px-4 py-2 text-caption text-ink-soft md:px-5"
        >
          Este chat es para coordinar el turno. No compartas datos personales ni
          pidas nada por fuera de Oído.
        </p>
        <div className="chats-hilo flex-1 space-y-2 overflow-y-auto px-4 pb-2 pt-5 md:px-5">
          {loading && <ChatBubblesSkeleton />}
          {!loading && error && <ErrorBanner message={error} onRetry={load} />}
          {!loading && messages.length === 0 && !error && (
            <p className="pt-2 text-center text-sm text-ink-soft">
              Todavía no hay mensajes. ¡Escribí el primero!
            </p>
          )}
          {messages.map((m) => {
            const mine = m.sender_user_id === user?.id;
            return (
              <MessageBubble
                key={m.id}
                mine={mine}
                meta={
                  <>
                    {formatShiftTime(m.created_at)}
                    {mine &&
                      (m.read ? (
                        <CheckCheckIcon size={13} aria-label="Visto" />
                      ) : (
                        <CheckIcon size={13} aria-label="Enviado" />
                      ))}
                  </>
                }
              >
                {m.body}
              </MessageBubble>
            );
          })}
          <div ref={bottomRef} />
        </div>

        {token && wsStatus !== "open" && (
          <div className="mt-2 flex justify-center px-4">
            <span className="chip-suave !text-xs !text-ink-soft">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ink-soft" />
              Reconectando...
            </span>
          </div>
        )}

        {sendError && (
          <p
            role="alert"
            className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 px-4 text-xs font-medium text-danger-text md:px-5"
          >
            {sendError}
            {!blocked && (
              <button
                type="button"
                onClick={sendMessage}
                className="font-semibold underline decoration-danger/40 underline-offset-2 hover:opacity-80"
              >
                Reintentar
              </button>
            )}
          </p>
        )}

        {/* Donde se escribe: el campo con relleno y «Enviar», la única acción
            (el único ámbar de la pantalla). */}
        {closed && (
          <p
            role="status"
            className="px-4 pb-4 pt-3 text-center text-sm text-ink-soft md:px-5"
          >
            Esta conversación está cerrada.{" "}
            <Link
              href={reportShiftHref(shiftId)}
              className="font-semibold text-ink underline underline-offset-2"
            >
              Escribinos por Soporte
            </Link>{" "}
            si necesitás algo de este turno.
          </p>
        )}
        {closed && draft.trim() !== "" && (
          <div className="mx-4 mb-4 rounded-2xl border border-line bg-surface px-4 py-3 md:mx-5">
            <p className="text-caption text-ink-soft">Esto no se envió:</p>
            <p
              data-testid="chat-sin-enviar"
              className="ph-no-capture mt-1 select-text whitespace-pre-wrap break-words text-body text-ink"
            >
              {draft}
            </p>
            <button
              type="button"
              onClick={copiarLoEscrito}
              className="-mb-2 -ml-2 mt-1 flex min-h-11 items-center px-2 text-sm font-semibold text-ink underline underline-offset-2"
            >
              {copiado ?? "Copiar"}
            </button>
          </div>
        )}
        {!unavailable &&
          !closed &&
          draft.length >= LIMITES.mensajeChat - 100 && (
            <p
              id="chat-contador"
              className="px-4 pt-2 text-right text-caption text-ink-soft md:px-5"
            >
              {draft.length}/{LIMITES.mensajeChat}
            </p>
          )}
        {!unavailable && !closed && (
          <form
            onSubmit={send}
            className="chats-envia-compu flex gap-2 px-4 pb-3 pt-2.5 md:px-5 md:pb-4"
          >
            <input
              value={draft}
              onChange={(e) => {
                loEnviado.cambia(e.target.value);
                setDraft(e.target.value);
              }}
              placeholder="Escribí un mensaje..."
              aria-label="Mensaje"
              maxLength={LIMITES.mensajeChat}
              aria-describedby={
                draft.length >= LIMITES.mensajeChat - 100
                  ? "chat-contador"
                  : undefined
              }
              className="campo ph-no-capture h-12 min-w-0 flex-1 px-4 text-body text-ink"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              aria-describedby={!sending && !draft.trim() ? "chat-motivo" : undefined}
              className="boton-relieve boton-compu boton-compu-ambar flex h-12 shrink-0 items-center justify-center bg-primary px-5 text-sm font-bold text-night hover:bg-primary-strong disabled:bg-surface disabled:text-ink-mute"
            >
              Enviar
            </button>
            <span id="chat-motivo" className="sr-only">
              Escribí un mensaje para enviar.
            </span>
          </form>
        )}
      </div>
    </div>
  );
}
