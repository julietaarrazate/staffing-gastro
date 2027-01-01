"use client";

// Pendientes del panel de admin: lo que espera una acción de la admin. Lo
// carga el layout de `/admin` (para los contadores del menú) y lo lee "Hoy".
// Se recarga al cambiar de sección, así que después de aprobar un DNI o
// cerrar un ticket el contador ya está al día al volver.

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { isNotFound } from "@/lib/errors";
import type { AdminTodayCounts, LeadSummary } from "@/lib/types";

/** Tope de la consulta de tickets: si llega al tope se muestra "100+". */
export const INBOX_LIST_LIMIT = 100;

export interface AdminInbox {
  /** `null` = no se pudo saber (la sección se muestra igual, sin número). */
  identities: number | null;
  openTickets: number | null;
  newLeads: number | null;
  /** Turnos urgentes todavía sin nadie asignado (`/admin/today`). */
  urgentUncovered: number | null;
  /** Ausencias (no-show) marcadas hoy, día argentino. */
  noShowsToday: number | null;
  /** Turnos en pausa por un aviso de problema, de cualquier día (ADR-0057). */
  openProblems: number | null;
  /** Llegadas avisadas sin ubicación que el comercio no confirmó (ADR-0061). */
  arrivalReviews: number | null;
  /** Locales que esperan validación (ADR-0063). */
  pendingLocations: number | null;
}

const EMPTY: AdminInbox = {
  identities: null,
  openTickets: null,
  newLeads: null,
  urgentUncovered: null,
  noShowsToday: null,
  openProblems: null,
  arrivalReviews: null,
  pendingLocations: null,
};

const AdminInboxContext = createContext<{
  inbox: AdminInbox;
  loaded: boolean;
  /** Vuelve a pedir los pendientes (el «Reintentar» de «Hoy»). */
  reload: () => void;
}>({
  inbox: EMPTY,
  loaded: false,
  reload: () => {},
});

/** Algún número no se pudo saber: «Hoy» no puede decir «Al día» por eso. */
export function inboxIncompleto(inbox: AdminInbox): boolean {
  return Object.values(inbox).some((n) => n === null);
}

async function count(promise: Promise<unknown[]>): Promise<number | null> {
  try {
    return (await promise).length;
  } catch {
    return null;
  }
}

export function AdminInboxProvider({
  token,
  refreshKey,
  children,
}: {
  token: string | null;
  refreshKey: string;
  children: ReactNode;
}) {
  const [inbox, setInbox] = useState<AdminInbox>(EMPTY);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    const [identities, openTickets, newLeads, today, pendingLocations] = await Promise.all([
      // El total de la cola, no el largo de una página (la cola se pagina).
      api
        .get<{ total: number }>("/identity/claims/pending/summary", token)
        .then((s) => (typeof s.total === "number" ? s.total : null))
        .catch(() => null),
      count(
        api.get<unknown[]>(`/support/tickets?status=abierto&limit=${INBOX_LIST_LIMIT}`, token)
      ),
      api
        .get<LeadSummary>("/admin/leads/summary", token)
        .then((s) => s.counts.nuevo ?? 0)
        .catch(() => null),
      api.get<AdminTodayCounts>("/admin/today", token).catch(() => null),
      // Un servidor anterior no tiene este pedido (404): ahí no hay nada que validar.
      api
        .get<{ total: number }>("/admin/locations/pending/summary", token)
        .then((s) => (typeof s.total === "number" ? s.total : 0))
        .catch((err) => (isNotFound(err) ? 0 : null)),
    ]);
    setInbox({
      identities,
      openTickets,
      newLeads,
      urgentUncovered: today?.urgent_uncovered ?? null,
      noShowsToday: today?.no_shows_today ?? null,
      // Viene en el mismo pedido. Un servidor anterior no lo manda: cero.
      openProblems: today ? (today.open_problems ?? 0) : null,
      arrivalReviews: today ? (today.arrival_reviews ?? 0) : null,
      pendingLocations,
    });
    setLoaded(true);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return (
    <AdminInboxContext.Provider value={{ inbox, loaded, reload: () => void load() }}>{children}</AdminInboxContext.Provider>
  );
}

export function useAdminInbox() {
  return useContext(AdminInboxContext);
}

/** Número para un contador: "100+" si la lista llegó al tope. */
export function formatCount(n: number, cap = INBOX_LIST_LIMIT): string {
  return n >= cap ? `${cap}+` : String(n);
}
