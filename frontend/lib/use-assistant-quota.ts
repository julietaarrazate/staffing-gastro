"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { AssistantQuota } from "@/lib/types";

/**
 * Cuántas consultas al asistente le quedan hoy a la cuenta («te quedan N
 * consultas hoy»). Al entrar se pregunta al servidor (no gasta ninguna) y
 * después se actualiza con lo que trae cada respuesta (`remaining_today`).
 * `null` mientras no se sabe: la pantalla no muestra nada ni bloquea.
 */
export function useAssistantQuota(token: string | null, path: "/assistant/quota" | "/assistant/worker-quota") {
  const [remainingToday, setRemainingToday] = useState<number | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api
      .get<AssistantQuota>(path, token)
      .then((quota) => {
        if (!cancelled && typeof quota?.remaining_today === "number") {
          setRemainingToday(quota.remaining_today);
        }
      })
      .catch(() => {
        // Sin el dato no se muestra el contador; el asistente sigue andando.
      });
    return () => {
      cancelled = true;
    };
  }, [token, path]);

  const actualizar = useCallback((valor: number | null | undefined) => {
    if (typeof valor === "number") setRemainingToday(valor);
  }, []);

  return { remainingToday, actualizar };
}
