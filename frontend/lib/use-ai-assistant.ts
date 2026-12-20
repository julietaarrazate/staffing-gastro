"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { AI_EVENT_DRAFT_STORAGE_KEY, AI_SHIFT_DRAFT_STORAGE_KEY } from "@/lib/cambio-de-cuenta";
import { getErrorMessage } from "@/lib/errors";
import { AssistantEventRole, AssistantQueryResponse, ParsedShiftDraft } from "@/lib/types";
import { useAssistantQuota } from "@/lib/use-assistant-quota";
import { useVoiceDictation } from "@/lib/use-voice-dictation";

/** Claves de sessionStorage para pasarle el draft ya parseado al wizard
 * correspondiente (ver los efectos de handoff en esas páginas). */
export { AI_SHIFT_DRAFT_STORAGE_KEY, AI_EVENT_DRAFT_STORAGE_KEY };

/** Draft de evento (`crear_evento`): el horario y el pago compartidos, y en
 * cada rol los suyos cuando el pedido dijo otros (2026-12-19). Cada uno se
 * puede ajustar a mano en el formulario. */
export interface AssistantEventDraft {
  event_positions: AssistantEventRole[];
  missing?: string[];
  assumptions?: string[];
  start_at: string | null;
  end_at: string | null;
  pay_amount: string | null;
  urgent: boolean;
  meal: boolean;
  tips: boolean;
  dress_code: string | null;
}

export interface InlineResult {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

/** Un intercambio ya resuelto (pregunta del comercio + respuesta del
 * asistente) — el "lugar propio" del asistente (`/assistant`, pedido de
 * Julieta: "que no sea un botón escondido, que tenga su lugar para
 * pedirle") se siente como una conversación, no como un formulario de un
 * solo uso. Vive sólo en memoria de esta visita a la página — no es la
 * memoria persistente entre sesiones que Julieta decidió no construir
 * todavía (ver `AssistantQueryLogEntry` en el backend para la señal que sí
 * se guarda, como base de un aprendizaje real futuro). */
export interface AssistantHistoryEntry {
  id: string;
  question: string;
  result: InlineResult;
}

/**
 * Lógica compartida del asistente de IA del comercio (clasifica intención vía
 * `POST /assistant/query` y rama según el resultado) — separada de la
 * presentación (`/assistant`, la pantalla dedicada) para que el disparador
 * (`AIAssistantBar`, que sólo navega ahí) no cargue
 * con esta lógica.
 */
export function useAIAssistant() {
  const { token } = useAuth();
  const router = useRouter();
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<AssistantHistoryEntry[]>([]);
  const { remainingToday, actualizar: actualizarCupo } = useAssistantQuota(token, "/assistant/quota");
  const {
    listening,
    capacidad: capacidadDictado,
    toggle: toggleDictation,
    detener: detenerDictado,
    interim: dictadoEnVivo,
    error: errorDeDictado,
  } = useVoiceDictation(
    (transcript) => setText((prev) => (prev ? `${prev} ${transcript}` : transcript).slice(0, 500))
  );

  function reset() {
    setText("");
    setError(null);
  }

  function goTo(to: string) {
    reset();
    router.push(to);
  }

  /** Agrega el intercambio al historial de la sesión y limpia el campo de
   * texto para la próxima pregunta — mismo gesto que un chat. */
  function showInline(question: string, result: InlineResult) {
    setHistory((prev) => [...prev, { id: crypto.randomUUID(), question, result }]);
    setText("");
  }

  function handleResult(question: string, result: AssistantQueryResponse) {
    switch (result.intent) {
      // `repetir_turno` es un borrador como el de `crear_turno`, con los datos
      // del turno original: mismo camino, y cae en el chequeo previo.
      case "repetir_turno":
      case "crear_turno": {
        const draft: ParsedShiftDraft = {
          position: result.position,
          start_at: result.start_at,
          end_at: result.end_at,
          pay_amount: result.pay_amount,
          urgent: result.urgent ?? false,
          meal: result.meal ?? false,
          tips: result.tips ?? false,
          dress_code: result.dress_code,
          missing: result.missing ?? [],
          assumptions: result.assumptions ?? [],
          aviso: result.intent === "repetir_turno" ? result.message : null,
          repeated_from_shift_id: result.repeated_from_shift_id ?? null,
        };
        sessionStorage.setItem(AI_SHIFT_DRAFT_STORAGE_KEY, JSON.stringify(draft));
        goTo("/shifts/new?ai=1");
        return;
      }
      case "crear_evento": {
        const draft: AssistantEventDraft = {
          event_positions: result.event_positions ?? [],
          start_at: result.start_at,
          end_at: result.end_at,
          pay_amount: result.pay_amount,
          urgent: result.urgent ?? false,
          meal: result.meal ?? false,
          tips: result.tips ?? false,
          dress_code: result.dress_code,
          missing: result.missing ?? [],
          assumptions: result.assumptions ?? [],
        };
        sessionStorage.setItem(AI_EVENT_DRAFT_STORAGE_KEY, JSON.stringify(draft));
        goTo("/shifts/new-event?ai=1");
        return;
      }
      case "buscar_candidatos": {
        const query = result.search_position ? `?skill=${result.search_position}` : "";
        goTo(`/search${query}`);
        return;
      }
      case "ver_postulantes": {
        if (result.matched_shift_id) {
          goTo(`/shifts/${result.matched_shift_id}/candidates`);
          return;
        }
        showInline(question, { message: "No encontré un turno tuyo así — revisalo en el panel." });
        return;
      }
      case "consultar_turnos": {
        showInline(question, {
          message: result.query_summary ?? "Listo.",
          actionLabel: "Ver en el panel",
          onAction: () => goTo(`/shifts?tab=${result.query_tab ?? "todos"}`),
        });
        return;
      }
      case "consultar_verificacion": {
        const name = result.verification_full_name ?? "Esa persona";
        showInline(question, {
          message: result.verification_verified
            ? `Sí, ${name} tiene la identidad verificada.`
            : `No, ${name} todavía no verificó su identidad.`,
        });
        return;
      }
      default: {
        showInline(question, {
          message: result.message ?? "No entendí bien qué necesitás. ¿Podés reformularlo?",
        });
      }
    }
  }

  async function handleSubmit() {
    const question = text.trim();
    if (!token || !question || remainingToday === 0) return;
    detenerDictado();
    setError(null);
    setLoading(true);
    try {
      const result = await api.post<AssistantQueryResponse>(
        "/assistant/query",
        { text: question },
        token
      );
      actualizarCupo(result.remaining_today);
      handleResult(question, result);
    } catch (err) {
      setError(getErrorMessage(err, "No pudimos interpretar el texto. Probá describirlo distinto."));
    } finally {
      setLoading(false);
    }
  }

  return {
    text,
    setText,
    loading,
    error,
    history,
    remainingToday,
    listening,
    capacidadDictado,
    toggleDictation,
    dictadoEnVivo,
    errorDeDictado,
    handleSubmit,
  };
}
