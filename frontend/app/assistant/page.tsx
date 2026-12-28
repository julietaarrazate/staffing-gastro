"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useRequireAuth } from "@/lib/use-require-auth";
import { useAIAssistant } from "@/lib/use-ai-assistant";
import { useWorkerAIAssistant } from "@/lib/use-worker-ai-assistant";
import ComoHabilitarlo from "@/components/ComoHabilitarlo";
import { sePuedeUsar, type CapacidadLeida } from "@/lib/capacidades";
import { mensajeDeErrorDeDictado, type VoiceError } from "@/lib/use-voice-dictation";
import { Button, OidoLoader, Skeleton } from "@/components/ui";
import { LogoGlyph } from "@/components/Logo";
import { ChevronLeftIcon, MicIcon, MicOffIcon } from "@/components/icons";

/**
 * Pantalla dedicada del asistente de IA (pedido de Julieta: "que no sea un
 * botón escondido, que tenga su lugar para pedirle") — reemplaza la hoja
 * modal que abrían `AIAssistantFab`/`AIAssistantBar`. Cada intercambio se
 * agrega al historial de ESTA visita (no persiste al salir: la memoria
 * entre sesiones es una decisión aparte, todavía no tomada — ver
 * `AssistantQueryLogEntry` en el backend para la señal que sí se guarda del
 * comercio, como base de un aprendizaje real cuando haya volumen).
 *
 * Un solo lugar, dos asistentes: el comercio hace de todo un poco (crear/
 * consultar turnos, candidatos, verificación, vía `useAIAssistant`); el
 * trabajador busca turnos (vía `useWorkerAIAssistant`, pedido de Julieta:
 * "el asistente de ia falta para el trabajador"). Comparten la misma
 * pantalla de chat (`AssistantChatShell`) — la diferencia es de dominio, no
 * de interacción.
 */
export default function AssistantPage() {
  const { user, loading: authLoading } = useRequireAuth();
  const router = useRouter();

  // Es una herramienta para trabajador/comercio — un admin que llega acá por
  // URL directa se va a su panel, no ve una pantalla rota o vacía.
  useEffect(() => {
    if (!authLoading && user?.role === "admin") router.replace("/admin");
  }, [authLoading, user, router]);

  if (authLoading || !user || user.role === "admin") {
    return (
      <div className="mx-auto max-w-md px-4 py-4 md:max-w-[var(--app-reading)]">
        <Skeleton className="h-9 w-9 rounded-full" />
        <Skeleton className="mt-6 h-24 w-full" />
      </div>
    );
  }

  return user.role === "employer" ? <EmployerAssistant /> : <WorkerAssistant />;
}

function EmployerAssistant() {
  const chat = useAIAssistant();
  return (
    <AssistantChatShell
      emptyStateMessage="Contame qué necesitás — publicar un turno o evento, ver tus turnos, buscar candidatos, quién se postuló a algo, o si un postulante está verificado."
      // ADR-0033: las partes literales del mensaje de arriba, una por renglón (sólo cambia la mayúscula inicial).
      pedidos={[
        "Publicar un turno o evento",
        "Ver tus turnos",
        "Buscar candidatos",
        "Quién se postuló a algo",
        "Si un postulante está verificado",
      ]}
      placeholder="Ej: necesito un mozo el sábado a la noche, se paga 45000"
      chat={chat}
    />
  );
}

function WorkerAssistant() {
  const chat = useWorkerAIAssistant();
  return (
    <AssistantChatShell
      emptyStateMessage="Contame qué turno buscás — puesto, zona, a cuántos kilómetros y para cuándo."
      // ADR-0033: el mensaje de arriba lo dice en una sola frase; se muestra entera, sin reformular.
      pedidos={["Contame qué turno buscás — puesto, zona, a cuántos kilómetros y para cuándo."]}
      placeholder="Ej: buscame un turno de mozo en Palermo a menos de 2 km para hoy"
      chat={chat}
    />
  );
}

/** Forma común de `useAIAssistant`/`useWorkerAIAssistant` — mismo historial
 * de chat + campo de texto/dictado, sólo cambia qué endpoint interpreta el
 * texto y qué hace cada intent (ver ambos hooks). */
interface AssistantChat {
  text: string;
  setText: (value: string) => void;
  loading: boolean;
  error: string | null;
  history: { id: string; question: string; result: { message: string; actionLabel?: string; onAction?: () => void } }[];
  listening: boolean;
  /** Si el micrófono anda en este aparato, o por qué no (lib/capacidades.ts). */
  capacidadDictado: CapacidadLeida;
  toggleDictation: () => void;
  /** Lo que se va entendiendo mientras la persona habla, sin confirmar. */
  dictadoEnVivo: string;
  /** Por qué no anduvo el dictado (permiso negado, no se escuchó nada). */
  errorDeDictado: VoiceError | null;
  handleSubmit: () => void;
  /** Consultas que le quedan hoy a la cuenta; `null` si todavía no se sabe. */
  remainingToday: number | null;
}

/** El contador de consultas sólo aparece cuando queda poco: con cientos por
 *  día, «Te quedan 500» no le sirve a nadie y asusta (recorrida 2026-12-20, COM-07). */
const AVISO_CUPO_DESDE = 20;

function AssistantChatShell({
  emptyStateMessage,
  pedidos,
  placeholder,
  chat,
}: {
  emptyStateMessage: string;
  /** ADR-0033: lo que dice `emptyStateMessage`, en renglones, para la tarjeta
   *  «Qué podés pedirle» de la compu (desde `lg`). */
  pedidos: string[];
  placeholder: string;
  chat: AssistantChat;
}) {
  const router = useRouter();
  const {
    text,
    setText,
    loading,
    error,
    history,
    listening,
    capacidadDictado,
    toggleDictation,
    dictadoEnVivo,
    errorDeDictado,
    handleSubmit,
    remainingToday,
  } = chat;
  const sinCupo = remainingToday === 0;
  const historyEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    historyEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [history.length]);

  // Foco inicial en el campo (jsx-a11y/no-autofocus: el atributo `autoFocus`
  // de JSX roba el foco incluso cuando el usuario llega por otro camino que
  // no sea "recién abrí esta pantalla para escribir"; enfocar a mano en un
  // efecto es el mismo resultado sin ese problema — acá vale la pena, es
  // literalmente una pantalla de chat, todo el punto es escribir de una).
  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  return (
    // ADR-0032: en la tablet la conversación mide el ancho de lectura (640 px) y
    // arranca en el borde de la grilla (`--app-borde`), alineada al logo.
    // ADR-0033 (2026-12-08, maqueta `compu-tarjetas/asistente-comercio.html`):
    // desde `lg` es el lienzo con el encabezado de una fila y dos tarjetas que
    // llenan el alto de la ventana: la conversación (8 columnas, con el campo de
    // escribir al pie) y «Qué podés pedirle» (4).
    <div className="asistente-compu pantalla-compu-alta lienzo-compu mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col px-4 pb-4 pt-4 md:min-h-[calc(100dvh-var(--chrome-top))] md:max-w-none md:px-[var(--app-borde)]">
      <div className="flex w-full flex-1 flex-col md:max-w-[40rem] lg:contents">
      {/* Cabecera «Pase» como las demás pantallas del adentro (ADR-0039): en el
          celular la franja negra con el título en tiza; desde `lg` es el
          encabezado de una fila sobre el lienzo (`.cielo-compu`). */}
      <div className="app-cielo cielo-limpio cielo-compu cielo-compu-vuelta -mx-4 -mt-4 flex items-center gap-3 px-4 pb-5 pt-4 md:mx-0 md:mt-0 md:rounded-b-2xl lg:rounded-none">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Cerrar"
          className="vuelta-compu boton-compu boton-compu-sec boton-vidrio h-10 w-10 shrink-0"
        >
          <ChevronLeftIcon size={18} />
        </button>
        <h1 className="titulo-pantalla encabezado-compu-titulo">Asistente</h1>
      </div>

      <div className="asistente-tarjeta-compu tarjeta-compu flex flex-1 flex-col">
      <div className="asistente-cuerpo-compu mt-4 flex-1 space-y-3 overflow-y-auto">
        {history.length === 0 ? (
          // Tarjeta blanca, no bg-surface (reporte real de Julieta: "todo
          // beige, se confunde, parece teñido") — bg-surface es para chips/
          // insets (ver DESIGN_TOKENS.md §3.1), no para la única tarjeta de
          // contenido de una pantalla vacía; mismo tratamiento que el resto
          // de las tarjetas reales de la app (perfil, resumen del wizard).
          // El ícono usa Espresso (ADR-0011, "momento de marca") en vez de
          // naranja — distingue esta tarjeta de bienvenida de los globos de
          // chat de abajo, que sí son naranja/superficie.
          <div className="asistente-bienvenida flex flex-col items-center gap-2 rounded-2xl bg-card px-4 py-8 text-center shadow-[var(--shadow-soft)] ring-1 ring-line">
            <span className="asistente-glifo flex h-10 w-10 items-center justify-center rounded-full bg-[var(--color-structure)]">
              <LogoGlyph size={18} color="#fff" />
            </span>
            <p className="text-sm text-ink-soft">{emptyStateMessage}</p>
          </div>
        ) : (
          history.map((entry) => (
            <div key={entry.id} className="space-y-1.5">
              {/* `ph-no-capture`: lo que se le pide al asistente y lo que contesta no se graba ni se
                  mide, igual que un chat o una consulta a soporte (ADR-0044): puede nombrar a una
                  persona. El botón de la respuesta sí se mide: su texto es fijo. */}
              <p className="asistente-burbuja-usuario ph-no-capture ml-auto w-fit max-w-[85%] rounded-2xl rounded-tr-md bg-primary px-3.5 py-2 text-sm text-white">
                {entry.question}
              </p>
              <div className="asistente-burbuja-respuesta mr-auto w-fit max-w-[85%] rounded-2xl rounded-tl-md bg-surface px-3.5 py-2.5">
                <p className="ph-no-capture text-sm text-ink">{entry.result.message}</p>
                {entry.result.actionLabel && entry.result.onAction && (
                  <Button
                    type="button"
                    size="sm"
                    variant="surface"
                    className="boton-compu boton-compu-sec boton-compu-chico mt-2"
                    onClick={entry.result.onAction}
                  >
                    {entry.result.actionLabel}
                  </Button>
                )}
              </div>
            </div>
          ))
        )}
        {loading && (
          <div className="mr-auto w-fit rounded-2xl rounded-tl-md bg-surface px-3.5 py-2.5">
            <OidoLoader size="sm" label="Oído está escuchando…" />
          </div>
        )}
        <div ref={historyEndRef} />
      </div>

      {/* `data-campo-y-enviar`: el campo y su «Enviar», como un formulario (guardián de diseño, regla 5). */}
      <div data-campo-y-enviar className="asistente-pie-compu sticky bottom-0 mt-3 bg-background pt-1 lg:static lg:mt-0 lg:bg-transparent lg:pt-0">
        <div className="relative">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            maxLength={500}
            disabled={sinCupo}
            aria-describedby={remainingToday !== null && remainingToday <= AVISO_CUPO_DESDE ? "asistente-cupo" : undefined}
            placeholder={placeholder}
            className="asistente-campo-compu w-full resize-none rounded-2xl bg-surface px-3.5 py-2.5 text-sm text-ink outline-none ring-1 ring-line disabled:opacity-60 pr-10"
          />
          {(capacidadDictado.puedeIntentar || listening) && (
            <button
              type="button"
              onClick={toggleDictation}
              aria-label={listening ? "Detener dictado" : "Dictar por voz"}
              aria-pressed={listening}
              disabled={sinCupo}
              className={`absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full transition disabled:opacity-50 ${
                listening
                  ? "animate-pulse bg-danger text-white"
                  : "bg-card text-ink-mute ring-1 ring-line"
              }`}
            >
              {listening ? <MicOffIcon size={14} /> : <MicIcon size={14} />}
            </button>
          )}
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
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
          ) : error ? (
            <p className="text-xs text-danger-text">{error}</p>
          ) : !sePuedeUsar(capacidadDictado.estado) ? (
            <ComoHabilitarlo
              capacidad="microfono"
              lectura={capacidadDictado}
              className="min-w-0 text-xs text-ink-soft"
            />
          ) : errorDeDictado && errorDeDictado !== "permiso" ? (
            <p role="status" data-testid="dictado-error" className="text-xs text-danger-text">
              {mensajeDeErrorDeDictado(errorDeDictado)}
            </p>
          ) : null}
          <Button
            type="button"
            size="sm"
            className="boton-compu boton-compu-ambar ml-auto"
            disabled={!text.trim() || sinCupo}
            aria-describedby={sinCupo ? "asistente-cupo" : !text.trim() ? "asistente-motivo" : undefined}
            loading={loading}
            onClick={handleSubmit}
          >
            Enviar
          </Button>
          <span id="asistente-motivo" className="sr-only">
            Escribí qué buscás para enviar.
          </span>
        </div>
        {remainingToday !== null && remainingToday <= AVISO_CUPO_DESDE && (
          <p
            id="asistente-cupo"
            data-testid="asistente-cupo"
            role={sinCupo ? "status" : undefined}
            className={`mt-1.5 text-xs ${sinCupo ? "font-semibold text-warning-text" : "text-ink-soft"}`}
          >
            {sinCupo
              ? "Ya usaste las consultas de hoy. El asistente vuelve mañana."
              : remainingToday === 1
                ? "Te queda 1 consulta hoy."
                : `Te quedan ${remainingToday} consultas hoy.`}
          </p>
        )}
      </div>
      </div>

      {/* Sólo en la compu: lo que dice el mensaje de bienvenida, en renglones. */}
      <aside
        aria-labelledby="asistente-pedidos"
        className="asistente-pedidos-compu tarjeta-compu hidden lg:block"
      >
        <h2 id="asistente-pedidos" className="tarjeta-compu-titulo">
          Qué podés pedirle
        </h2>
        <ul>
          {pedidos.map((pedido) => (
            <li key={pedido}>
              <span aria-hidden />
              {pedido}
            </li>
          ))}
        </ul>
      </aside>
      </div>
    </div>
  );
}
