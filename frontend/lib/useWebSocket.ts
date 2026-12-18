"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError, pedirPaseDeSocket } from "@/lib/api";

const HTTP_API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "https://staffya-backend.onrender.com/api/v1";
const WS_BASE_URL = HTTP_API_URL.replace(/^http/, "ws");

const MAX_RETRY_DELAY_MS = 15_000;
/** Una conexión que vivió menos que esto no cuenta como «estable»: si el
 *  servidor acepta y cierra enseguida (tope de conexiones por usuario, límite
 *  de frames), el backoff sigue creciendo en vez de volver a ~1 s. */
export const WS_STABLE_AFTER_MS = 5_000;

export type WebSocketStatus = "connecting" | "open" | "closed";

/**
 * Conecta un WebSocket al backend con reconexión automática (backoff exponencial)
 * y entrega cada mensaje JSON recibido a `onMessage`. Un WebSocket de navegador
 * no puede llevar headers, y la sesión no va en la dirección (queda en
 * historiales y registros): antes de cada conexión se pide un pase de un solo
 * uso (`POST /auth/ws-ticket`, vence en segundos) y es lo que viaja en
 * `?ticket=` (ADR-0035). `token` es la sesión con la que se pide.
 *
 * Expone `status` para que la UI pueda avisar de forma discreta cuando la
 * conexión se cae y se está reintentando, y acepta `onOpen` para que el
 * consumidor pueda reaccionar a cada apertura (incluidas las reconexiones,
 * típicamente para recargar por HTTP lo que se pudo haber perdido mientras
 * el socket estaba caído).
 */
export function useWebSocket<T>(
  path: string | null,
  token: string | null,
  onMessage: (data: T) => void,
  onOpen?: () => void
): { status: WebSocketStatus } {
  // Mutar el ref en el cuerpo del render (en vez de en un efecto) hacía que
  // React lo marque como acceso inseguro (`react-hooks/refs`, TECH_DEBT.md
  // T5): con `useLayoutEffect` el ref queda actualizado antes del próximo
  // paint, sin cambiar el comportamiento (sigue siempre "al día" para el
  // efecto de conexión de abajo, que nunca se re-crea por esto).
  const onMessageRef = useRef(onMessage);
  useLayoutEffect(() => {
    onMessageRef.current = onMessage;
  });
  const onOpenRef = useRef(onOpen);
  useLayoutEffect(() => {
    onOpenRef.current = onOpen;
  });

  const [status, setStatus] = useState<WebSocketStatus>("connecting");

  useEffect(() => {
    if (!path || !token) {
      setStatus("closed");
      return;
    }

    let socket: WebSocket | null = null;
    let retryTimeout: ReturnType<typeof setTimeout> | null = null;
    let closedByCleanup = false;
    let attempt = 0;
    let openedAt: number | null = null;

    function retryLater() {
      // Con azar (entre la mitad y el total de la espera): tras un deploy
      // todos pierden la conexión a la vez y, sin esto, también volvían
      // todos en el mismo instante.
      const tope = Math.min(1000 * 2 ** attempt, MAX_RETRY_DELAY_MS);
      const delay = tope * (0.5 + Math.random() * 0.5);
      attempt += 1;
      retryTimeout = setTimeout(() => void connect(), delay);
    }

    async function connect() {
      setStatus("connecting");
      // El pase se pide en cada (re)conexión: vale una sola vez. El pedido
      // pasa por `lib/api.ts`, así que si la cookie de acceso venció (el
      // servidor corta el socket cuando vence la sesión con la que se abrió,
      // PRI-04) se renueva sola antes de reconectar.
      let ticket: string;
      try {
        ticket = await pedirPaseDeSocket(token!);
      } catch (err) {
        if (closedByCleanup) return;
        setStatus("closed");
        // La sesión terminó de verdad (la renovación también falló, o venció
        // el «ver como»): no hay con qué reconectar, y seguir pidiendo no
        // sirve.
        if (err instanceof ApiError && err.status === 401) return;
        // Sin red, límite de pedidos, Términos sin aceptar: el backoff sigue.
        retryLater();
        return;
      }
      if (closedByCleanup) return;
      socket = new WebSocket(`${WS_BASE_URL}${path}?ticket=${encodeURIComponent(ticket)}`);

      socket.onopen = () => {
        // El backoff NO se reinicia acá sino al cerrarse, y sólo si la
        // conexión duró (ver `WS_STABLE_AFTER_MS`).
        openedAt = Date.now();
        setStatus("open");
        onOpenRef.current?.();
      };

      socket.onmessage = (event) => {
        try {
          onMessageRef.current(JSON.parse(event.data) as T);
        } catch {
          // Frame inválido: lo ignoramos.
        }
      };

      socket.onclose = () => {
        if (closedByCleanup) return;
        setStatus("closed");
        const estable = openedAt !== null && Date.now() - openedAt >= WS_STABLE_AFTER_MS;
        if (estable) attempt = 0;
        openedAt = null;
        retryLater();
      };

      socket.onerror = () => socket?.close();
    }

    void connect();

    return () => {
      closedByCleanup = true;
      if (retryTimeout) clearTimeout(retryTimeout);
      socket?.close();
    };
  }, [path, token]);

  return { status };
}
