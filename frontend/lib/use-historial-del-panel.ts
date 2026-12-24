"use client";

import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { HISTORIAL_POR_PAGINA, conPagina, faltaHistorial, type TurnosDelPanel } from "@/lib/historial-del-panel";
import type { Shift } from "@/lib/types";

/**
 * Trae solo el historial que le falta a la semana que se ve: al ir hacia atrás
 * pide las páginas de a una, hasta cubrirla. Si una falla no insiste: queda el
 * error, y sigue con `reintentar` o al ir a otra semana.
 */
export function useHistorialDelPanel({
  token,
  listo,
  turnos,
  setTurnos,
  inicioDeSemana,
}: {
  token: string | null;
  /** Los turnos ya se cargaron y son de fiar. */
  listo: boolean;
  turnos: TurnosDelPanel;
  setTurnos: Dispatch<SetStateAction<TurnosDelPanel>>;
  /** El lunes de la semana que se ve («YYYY-MM-DD»). */
  inicioDeSemana: string;
}) {
  const [fallo, setFallo] = useState<{ semana: string; mensaje: string } | null>(null);
  const error = fallo?.semana === inicioDeSemana ? fallo.mensaje : null;
  const falta = listo && faltaHistorial(turnos, inicioDeSemana);
  const { pedidos } = turnos;

  useEffect(() => {
    if (!token || !falta || error) return;
    let vigente = true;
    api
      .get<Shift[]>(`/shifts/me?limit=${HISTORIAL_POR_PAGINA}&offset=${pedidos}`, token)
      .then((pagina) => {
        if (vigente) setTurnos((antes) => conPagina(antes, pagina));
      })
      .catch((err) => {
        if (vigente) setFallo({ semana: inicioDeSemana, mensaje: getErrorMessage(err, "No pudimos traer los turnos de esas fechas") });
      });
    return () => {
      vigente = false;
    };
  }, [token, falta, error, pedidos, setTurnos, inicioDeSemana]);

  return {
    /** A esta semana todavía le puede faltar algún turno. */
    falta,
    error: falta ? error : null,
    reintentar: () => setFallo(null),
  };
}
