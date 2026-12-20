"use client";

import Link from "next/link";
import { useState } from "react";
import { FilaSuave, FilasSuaves } from "@/components/profile/ProfileParts";
import { Button, Modal, Spinner, TextField, useToast } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import {
  AVISO_CUENTA_ELIMINADA,
  PALABRA_DE_BAJA,
  cuerpoDeLaBaja,
  descargarJson,
  loQuePasaConLaBaja,
  nombreDelArchivoDeDatos,
  puedeConfirmarLaBaja,
  type ChequeoDeBaja,
} from "@/lib/mis-datos";

const mensajeDe = (err: unknown, porDefecto: string) =>
  err instanceof Error && err.message ? err.message : porDefecto;

/**
 * «Tus datos» en Ajustes (2026-12-19): descargar una copia de lo que la
 * cuenta cargó o generó, y eliminar la cuenta. Las dos cosas las decide el
 * servidor (`/auth/me/export`, `/auth/me/delete`): acá sólo se pregunta, se
 * explica y se muestra lo que contesta, tal cual.
 */
export default function TusDatos() {
  const { user, token, logout } = useAuth();
  const toast = useToast();
  const [descargando, setDescargando] = useState(false);
  const [abierto, setAbierto] = useState(false);
  // `null` mientras se pregunta si se puede y cómo se confirma.
  const [chequeo, setChequeo] = useState<ChequeoDeBaja | null>(null);
  const [valor, setValor] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Lo que impide la baja (lo dijo el servidor, antes o al confirmar).
  const [impedimento, setImpedimento] = useState<string | null>(null);
  const [eliminando, setEliminando] = useState(false);

  if (!user) return null;

  async function descargar() {
    if (descargando) return;
    setDescargando(true);
    try {
      const datos = await api.getFresco<unknown>("/auth/me/export", token);
      descargarJson(datos, nombreDelArchivoDeDatos());
      toast("Listo: se descargó el archivo con tus datos.");
    } catch (err) {
      toast(mensajeDe(err, "No pudimos armar el archivo. Probá de nuevo."), "error", 6000);
    } finally {
      setDescargando(false);
    }
  }

  async function abrir() {
    setAbierto(true);
    setChequeo(null);
    setValor("");
    setError(null);
    setImpedimento(null);
    try {
      const r = await api.getFresco<ChequeoDeBaja>("/auth/me/delete", token);
      setChequeo(r);
      setImpedimento(r.impedimento);
    } catch (err) {
      setImpedimento(mensajeDe(err, "No pudimos comprobar tu cuenta. Probá de nuevo."));
    }
  }

  function cerrar() {
    if (eliminando) return;
    setAbierto(false);
  }

  async function eliminar() {
    if (!chequeo || eliminando || !puedeConfirmarLaBaja(chequeo.confirmacion, valor)) return;
    setEliminando(true);
    setError(null);
    try {
      await api.post("/auth/me/delete", cuerpoDeLaBaja(chequeo.confirmacion, valor), token);
    } catch (err) {
      setEliminando(false);
      const mensaje = mensajeDe(err, "No pudimos eliminar tu cuenta. Probá de nuevo.");
      // 409: hay algo que resolver primero. Va el texto del servidor, entero.
      if (err instanceof ApiError && err.status === 409) setImpedimento(mensaje);
      else setError(mensaje);
      return;
    }
    // La cuenta ya no existe: se cierra la sesión de este dispositivo y se
    // vuelve a la portada, con el aviso.
    setAbierto(false);
    toast(AVISO_CUENTA_ELIMINADA, "success", 8000);
    await logout();
  }

  const explica = loQuePasaConLaBaja(user.role);
  const conPalabra = chequeo?.confirmacion === "palabra";

  return (
    <>
      <p className="tus-datos-bajada mt-1 text-sm text-ink-soft">
        Podés llevarte una copia de lo que cargaste en Oído, o eliminar tu cuenta.
      </p>
      <div className="mt-3">
        <FilasSuaves enTarjeta>
          <FilaSuave onClick={() => void descargar()}>
            {descargando ? "Armando el archivo…" : "Descargar mis datos"}
          </FilaSuave>
          <FilaSuave peligro onClick={() => void abrir()}>
            Eliminar mi cuenta
          </FilaSuave>
        </FilasSuaves>
      </div>

      <Modal open={abierto} onClose={cerrar} title="¿Seguro que querés eliminar tu cuenta?">
        {impedimento ? (
          <>
            <p role="alert" className="text-sm text-ink-soft">
              {impedimento}
            </p>
            <div className="mt-5 flex justify-end">
              <Button variant="surface" size="sm" onClick={cerrar}>
                Entendido
              </Button>
            </div>
          </>
        ) : !chequeo ? (
          <div className="flex justify-center py-6" role="status" aria-label="Comprobando tu cuenta">
            <Spinner />
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void eliminar();
            }}
          >
            <div className="space-y-3 text-sm text-ink-soft">
              <p>
                <strong className="font-bold text-ink">Se borra.</strong> {explica.seBorra}
              </p>
              <p>
                <strong className="font-bold text-ink">Queda sin tu nombre.</strong> {explica.queda}
              </p>
              <p>
                <strong className="font-bold text-ink">No se puede deshacer.</strong> Si más adelante
                querés volver, vas a tener que crear una cuenta nueva.
              </p>
            </div>
            <div className="mt-4">
              {conPalabra ? (
                <TextField
                  label={`Para confirmar, escribí ${PALABRA_DE_BAJA}`}
                  name="confirmacion"
                  value={valor}
                  onChange={setValor}
                  autoComplete="off"
                  error={error ?? undefined}
                />
              ) : (
                <TextField
                  label="Para confirmar, escribí tu contraseña"
                  name="password"
                  type="password"
                  value={valor}
                  onChange={setValor}
                  autoComplete="current-password"
                  error={error ?? undefined}
                />
              )}
              {!conPalabra && (
                <p className="mt-2 text-xs text-ink-soft">
                  ¿Entrás con Google y no tenés contraseña? Creala con{" "}
                  <Link href="/recuperar" className="font-semibold text-ink underline">
                    «Olvidé mi contraseña»
                  </Link>{" "}
                  y volvé.
                </p>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="surface" size="sm" onClick={cerrar} disabled={eliminando}>
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="danger"
                size="sm"
                disabled={eliminando || !puedeConfirmarLaBaja(chequeo.confirmacion, valor)}
              >
                {eliminando ? "Eliminando…" : "Eliminar mi cuenta"}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
