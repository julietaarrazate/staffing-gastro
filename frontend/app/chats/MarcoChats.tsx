"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useRequireAuth } from "@/lib/use-require-auth";
import { CHAT_ROLES } from "@/lib/chat-roles";
import { Conversation } from "@/lib/types";
import { Avatar, EmptyState, ErrorBanner, Skeleton } from "@/components/ui";
import { ConversationsContext, ConversationsControlContext, shiftLabel } from "./ConversationsContext";
import { useLiveRefresh } from "@/lib/live-refresh";
import { formatMessageWhen } from "@/lib/datetime";

function ConversationRowSkeleton() {
  return (
    <div className="flex gap-3 px-5 py-3">
      <Skeleton className="h-[52px] w-[52px] shrink-0 rounded-full" />
      <div className="min-w-0 flex-1 space-y-2 pt-1">
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-3.5 w-3/4" />
        <Skeleton className="h-5 w-2/5 rounded-full" />
      </div>
    </div>
  );
}

/**
 * Panel de conversaciones (patrón inbox — Gmail/WhatsApp Web/Slack, pedido
 * de Julieta al comparar con Pasito): en `md+` queda fijo a la izquierda,
 * siempre visible, mientras `children` (la conversación abierta o el
 * placeholder de `/chats`) ocupa el resto del ancho. En mobile se comporta
 * como antes (páginas separadas, navegación completa): este panel sólo se ve
 * en `/chats` y `children` sólo se ve en `/chats/{shiftId}`.
 */
export default function ChatsLayout({ children }: { children: React.ReactNode }) {
  const { token } = useRequireAuth({ roles: CHAT_ROLES });
  const pathname = usePathname();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // `silent` (recarga por un aviso o por el primer mensaje de una conversación):
  // sin esqueleto y sin pisar la lista con un error pasajero.
  const load = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      if (!token) return;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const data = await api.get<Conversation[]>("/chats", token);
        setConversations(data);
        setError(null);
      } catch (err) {
        if (!silent) setError(getErrorMessage(err, "Error al cargar tus mensajes"));
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load();
  }, [load]);

  // Al día con los avisos (G1): un mensaje nuevo (o una conversación nueva)
  // aparece en la lista sin recargar.
  useLiveRefresh(load);
  const reloadSilently = useCallback(() => void load({ silent: true }), [load]);
  const control = useMemo(
    () => ({ reload: reloadSilently, ready: !loading }),
    [reloadSilently, loading]
  );

  const isIndex = pathname === "/chats";
  // Sin conversaciones y sin error, en la compu no hay nada que abrir: la lista
  // (con su aviso) ocupa el ancho y no queda un panel vacío al lado.
  const sinConversaciones = isIndex && !loading && !error && conversations.length === 0;
  // Al entrar a una conversación ya se marcó como leída del lado del backend
  // (GET /chats/{id}/messages hace mark_read) — bajamos el contador acá
  // mismo para no esperar un refetch completo de la lista.
  const activeShiftId = !isIndex ? pathname.split("/")[2] : null;
  // Eso vale se entre como se entre (tocando la fila, por un aviso o por un
  // enlace), y también para la conversación de la que se sale: lo que llegó
  // mientras estaba abierta ya se leyó.
  const anterior = useRef<string | null>(null);
  useEffect(() => {
    const vistas = [anterior.current, activeShiftId];
    anterior.current = activeShiftId;
    setConversations((prev) =>
      prev.some((p) => p.unread_count > 0 && vistas.includes(p.shift_id))
        ? prev.map((p) => (vistas.includes(p.shift_id) ? { ...p, unread_count: 0 } : p))
        : prev
    );
  }, [activeShiftId]);

  return (
    // La dirección suave (ADR-0028, maqueta «Chats»): un cielo corto y liso,
    // sin nubes, con el título en letra normal, y la hoja con la lista, donde
    // cada chat cuelga de su turno. En el celular la conversación abierta
    // ocupa la pantalla con su propio cielo (ver `[shiftId]/page.tsx`), así
    // que el de la lista se guarda; en la compu (ADR-0032) el cielo es una franja
    // de borde a borde y la hoja mide la grilla, con el alto de la ventana: se
    // desplazan la lista y los mensajes, no la página.
    // ADR-0033 (2026-12-08, maquetas `compu-tarjetas/chats.html` y
    // `chats-comercio.html`): desde `lg` es el lienzo con el título arriba y dos
    // tarjetas que llenan el alto de la ventana, la lista (4 columnas) y la
    // conversación abierta (8). La tablet sigue con la hoja.
    <div className="estilo-suave chats-compu pantalla-compu-alta lienzo-compu pagina-compu mx-auto flex h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] w-full flex-col md:h-[calc(100dvh-var(--chrome-top))] md:min-h-[36rem] md:max-w-none">
      <div
        className={`app-cielo cielo-limpio cielo-franja cielo-compu cielo-compu-solo shrink-0 px-5 pb-11 pt-5 md:block md:pt-6 ${
          isIndex ? "" : "hidden"
        }`}
      >
        <h1 className="titulo-pantalla encabezado-compu-titulo">Chats</h1>
      </div>

      <div
        className={`chats-hoja hoja-grilla flex min-h-0 flex-1 md:overflow-hidden ${
          isIndex ? "hoja -mt-7 overflow-hidden" : "hoja-compu"
        } ${sinConversaciones ? "chats-vacio" : ""}`}
      >
        <aside
          className={`chats-lista-compu tarjeta-compu w-full shrink-0 flex-col overflow-y-auto md:flex md:max-w-[380px] md:border-r md:border-line ${
            isIndex ? "flex" : "hidden"
          }`}
        >
          <div className="flex-1 pb-6 pt-2.5">
            {loading && (
              <div aria-hidden>
                <ConversationRowSkeleton />
                <ConversationRowSkeleton />
                <ConversationRowSkeleton />
              </div>
            )}
            {!loading && error && (
              <div className="px-5 pt-3">
                <ErrorBanner message={error} onRetry={() => load()} />
              </div>
            )}
            {!loading && conversations.length === 0 && !error && (
              <div className="px-5 pt-3">
                {/* Sin `icon`: la silueta del isotipo, como en los otros vacíos de turnos. */}
                <EmptyState
                  title="Acá se arreglan los detalles"
                  queHacer="Cuando un turno tiene a alguien elegido se abre su chat: a qué hora llegar, por dónde entrar, qué llevar."
                />
              </div>
            )}

            {conversations.length > 0 && (
              <>
                <p className="chats-leyenda-compu px-5 pb-1 pt-3.5 text-caption font-bold text-ink-soft">
                  Un chat por cada turno.
                </p>
                <ul>
                  {conversations.map((c) => {
                    const abierta = c.shift_id === activeShiftId;
                    // La que está abierta no figura sin leer, aunque la lista
                    // se haya pedido antes de que el servidor la marcara.
                    const sinLeer = c.unread_count > 0 && !abierta;
                    // El chat de un turno con alguien elegido donde nadie escribió todavía.
                    const sinMensajes = c.has_messages === false;
                    return (
                      <li key={c.shift_id} className="chat-fila">
                        <Link
                          href={`/chats/${c.shift_id}`}
                          aria-current={abierta ? "page" : undefined}
                          onClick={() =>
                            setConversations((prev) =>
                              prev.map((p) =>
                                p.shift_id === c.shift_id ? { ...p, unread_count: 0 } : p
                              )
                            )
                          }
                          className="flex min-w-0 gap-3 px-5 py-3"
                        >
                          <Avatar
                            src={c.other_party_photo}
                            name={c.other_party_name}
                            cielo
                            className="!h-[52px] !w-[52px]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 items-baseline justify-between gap-2">
                              <h3
                                className={`truncate text-fila text-ink ${
                                  sinLeer ? "font-extrabold" : "font-bold"
                                }`}
                              >
                                {c.other_party_name}
                              </h3>
                              <span
                                className={`shrink-0 text-xs ${
                                  sinLeer ? "font-bold text-primary-text" : "font-medium text-ink-soft"
                                }`}
                              >
                                {sinMensajes ? "" : formatMessageWhen(c.last_message_at)}
                              </span>
                            </div>
                            <div className="mt-px flex min-w-0 items-center justify-between gap-2.5">
                              {/* `ph-no-capture`: el último mensaje no se graba ni se mide (ADR-0044). */}
                              <p
                                className={`ph-no-capture truncate text-sm ${
                                  sinLeer ? "font-semibold text-ink" : "text-ink-soft"
                                }`}
                              >
                                {sinMensajes ? "Escribile para coordinar el turno" : c.last_message}
                              </p>
                              {sinLeer && (
                                <span className="chat-sin-leer">{c.unread_count}</span>
                              )}
                            </div>
                            {/* El chat cuelga de su turno. */}
                            <span className="chip-suave mt-2 max-w-full !px-[9px] !py-1 !text-xs !text-primary-text">
                              <span className="truncate">{shiftLabel(c.shift_title)}</span>
                            </span>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        </aside>

        {/* Sin conversaciones el panel derecho queda VACÍO, no con su
            placeholder. `page.tsx` dice "Elegí una conversación · Seleccioná un
            chat de la lista", que al lado de un "Todavía no tenés
            conversaciones" es una instrucción imposible: no hay lista de la cual
            elegir. Eran dos estados vacíos contradictorios uno al lado del otro
            — visible en el render a 1440px (auditoría fase I). El panel sólo
            conoce su propia ruta, así que la decisión vive acá, que es donde se
            sabe cuántas conversaciones hay. */}
        <div className={`chats-conversacion-compu tarjeta-compu min-w-0 flex-1 flex-col md:flex ${isIndex ? "hidden" : "flex"}`}>
          <ConversationsContext.Provider value={conversations}>
            <ConversationsControlContext.Provider value={control}>
              {isIndex && !loading && !error && conversations.length === 0 ? null : children}
            </ConversationsControlContext.Provider>
          </ConversationsContext.Provider>
        </div>
      </div>
    </div>
  );
}
