"use client";

import { useCallback, useEffect, useState } from "react";
import { FilaSuave, FilasSuaves } from "@/components/profile/ProfileParts";
import { Button, Modal, Skeleton, useToast } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import {
  avisoDeCierre,
  cuantasOtras,
  detalleDeLaSesion,
  preguntaDeCierre,
  sesionesDe,
  type OtrasSesionesCerradas,
  type SesionAbierta,
} from "@/lib/sesiones";

const mensajeDe = (err: unknown, porDefecto: string) =>
  err instanceof Error && err.message ? err.message : porDefecto;

/**
 * «Sesiones abiertas» en Ajustes (2026-12-19): en qué dispositivos está
 * abierta la cuenta, cuál es este, y «Cerrar las demás sesiones» con una
 * confirmación. Todo lo decide el servidor (`/auth/sessions`): acá se
 * muestra lo que contesta.
 */
export default function SesionesAbiertas() {
  const { user, token } = useAuth();
  const toast = useToast();
  // `null` mientras carga.
  const [sesiones, setSesiones] = useState<SesionAbierta[] | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  // El servidor no muestra las sesiones de una cuenta compartida (invitada o
  // de prueba): reintentar no cambia nada, así que va el aviso sin botón.
  const [sinAcceso, setSinAcceso] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [cerrando, setCerrando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setFallo(null);
    setSinAcceso(false);
    try {
      setSesiones(sesionesDe(await api.getFresco<unknown>("/auth/sessions", token)));
    } catch (err) {
      setSesiones(null);
      setSinAcceso(err instanceof ApiError && err.status === 403);
      setFallo(mensajeDe(err, "No pudimos traer tus sesiones. Probá de nuevo."));
    }
  }, [token]);

  useEffect(() => {
    if (user) void cargar();
  }, [user, cargar]);

  if (!user) return null;

  function volver() {
    if (cerrando) return;
    setConfirmando(false);
    setError(null);
  }

  async function cerrarLasDemas() {
    if (cerrando) return;
    setCerrando(true);
    setError(null);
    try {
      const r = await api.post<OtrasSesionesCerradas>("/auth/sessions/revoke-others", undefined, token);
      setSesiones(sesionesDe(r));
      setConfirmando(false);
      toast(avisoDeCierre(r.closed));
    } catch (err) {
      setError(mensajeDe(err, "No pudimos cerrar las demás sesiones. Probá de nuevo."));
    } finally {
      setCerrando(false);
    }
  }

  const otras = sesiones ? cuantasOtras(sesiones) : 0;

  return (
    <>
      <p className="sesiones-bajada mt-1 text-sm text-ink-soft">
        Los dispositivos donde tu cuenta está abierta ahora.
      </p>
      <div className="mt-3">
        {fallo ? (
          <div className="sesiones-bajada" role={sinAcceso ? "note" : "alert"}>
            <p className="text-sm text-ink-soft">{fallo}</p>
            {sinAcceso ? (
              <div className="pb-3" />
            ) : (
              <div className="mt-3 pb-3">
                <Button variant="surface" size="sm" onClick={() => void cargar()}>
                  Reintentar
                </Button>
              </div>
            )}
          </div>
        ) : !sesiones ? (
          <div className="sesiones-bajada pb-3" role="status" aria-label="Cargando tus sesiones">
            <Skeleton className="h-14 w-full" />
          </div>
        ) : sesiones.length === 0 ? null : (
          <FilasSuaves enTarjeta>
            {sesiones.map((s) => (
              <div
                key={s.id}
                data-testid="sesion-abierta"
                className="flex min-h-[54px] flex-col justify-center py-2.5 pl-4 pr-3.5"
              >
                <span className="text-fila font-semibold text-ink">{s.device}</span>
                <span className="text-sm text-ink-soft">{detalleDeLaSesion(s)}</span>
              </div>
            ))}
            {otras > 0 && (
              <FilaSuave peligro onClick={() => setConfirmando(true)}>
                Cerrar las demás sesiones
              </FilaSuave>
            )}
          </FilasSuaves>
        )}
      </div>

      <Modal open={confirmando} onClose={volver} title="Cerrar las demás sesiones">
        <p className="text-sm text-ink-soft">{preguntaDeCierre(otras)}</p>
        {error && (
          <p role="alert" className="mt-3 text-sm text-danger-text">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="surface" size="sm" onClick={volver} disabled={cerrando}>
            Volver
          </Button>
          <Button variant="danger" size="sm" onClick={() => void cerrarLasDemas()} disabled={cerrando}>
            {cerrando ? "Cerrando…" : "Cerrar las demás"}
          </Button>
        </div>
      </Modal>
    </>
  );
}
