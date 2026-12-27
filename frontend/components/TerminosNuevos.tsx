"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { api, sesionFrenadaPorTerminos, setTermsRequiredHandler } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { getErrorMessage } from "@/lib/errors";
import { reloadCurrentPage } from "@/lib/restart-at-home";
import { Button, Modal, useToast } from "@/components/ui";

/** Las páginas que se tienen que poder leer antes de aceptar. */
const LEGALES = ["/terminos", "/privacidad"];

/** Lo que se puede usar sin aceptar (decisión de Julieta, 2026-12-11;
 * ADR-0035, punto 6): soporte, y el plan del comercio para darlo de baja o
 * arrepentirse. El servidor abre esos mismos pedidos y frena todo lo demás. */
const SIN_ACEPTAR = ["/support", "/subscription"];

/** La excepción es para quien reclama por lo suyo: a la admin, que en
 * soporte atiende los tickets de los demás, el servidor la frena igual. */
function esLibre(pathname: string, role: string | undefined): boolean {
  if (LEGALES.includes(pathname)) return true;
  if (role === "admin") return false;
  return SIN_ACEPTAR.some((base) => pathname === base || pathname.startsWith(`${base}/`));
}

/**
 * Los Términos cambiaron desde lo último que aceptó esta persona
 * (`terms_acceptance_required` en `/auth/me`): la app le pide aceptar la
 * versión vigente antes de seguir (decisión de Julieta, 2026-11-26). Antes la
 * aceptación sólo quedaba registrada al crear la cuenta.
 *
 * El servidor también frena a quien no aceptó (ADR-0035, punto 6): si un
 * pedido vuelve con `terms_acceptance_required`, el cartel aparece aunque
 * `/auth/me` todavía no lo hubiera dicho (los Términos cambiaron con la app
 * abierta), y al aceptar la pantalla se carga de nuevo, porque lo que pidió
 * mientras tanto fue rechazado.
 *
 * No se puede cerrar sin decidir: se acepta o se cierra la sesión. No aparece
 * sobre las páginas legales (hay que poder leerlas), ni sobre soporte y Mi
 * plan (`SIN_ACEPTAR`: se llega desde el mismo cartel y al salir de ahí el
 * cartel vuelve), ni mientras una admin mira la cuenta de otra persona con
 * «Ver como»: aceptar es de la persona.
 */
export default function TerminosNuevos() {
  const { user, token, impersonating, logout } = useAuth();
  const pathname = usePathname();
  const toast = useToast();
  const [aceptadoPor, setAceptadoPor] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  // El dato viene en `/auth/me`. Al iniciar sesión (login, Google, alta) el
  // usuario llega embebido en la respuesta de los tokens, sin ese campo: sin
  // esta consulta el cartel recién aparecía al recargar la app.
  const [consultado, setConsultado] = useState<{ id: string; requerido: boolean } | null>(null);
  const userId = user?.id ?? null;
  const sinDato = user !== null && user.terms_acceptance_required === undefined;
  useEffect(() => {
    if (!token || !userId || !sinDato || impersonating !== null) return;
    let vigente = true;
    api
      .get<{ terms_acceptance_required?: boolean }>("/auth/me", token)
      .then((me) => {
        if (vigente) setConsultado({ id: userId, requerido: Boolean(me.terms_acceptance_required) });
      })
      // Si falla, no se pide nada ahora: se vuelve a mirar al abrir la app.
      .catch(() => {});
    return () => {
      vigente = false;
    };
  }, [token, userId, sinDato, impersonating]);
  // A qué sesión le frenó un pedido el servidor por los Términos. Se anota la
  // sesión y no la persona: si sale, acepta en otro lado y vuelve a entrar,
  // la sesión nueva arranca sin el cartel.
  const [frenado, setFrenado] = useState<string | null>(null);
  useEffect(() => {
    if (!token || !userId || impersonating !== null) return;
    setTermsRequiredHandler(() => {
      setFrenado(token);
      // Un freno posterior a haber aceptado (salió una versión nueva con la
      // pantalla abierta) vuelve a mostrar el cartel.
      setAceptadoPor(null);
    });
    // El rechazo pudo llegar antes de que este cartel empezara a escuchar
    // (la pantalla pide sus datos apenas hay sesión): `api.ts` lo deja
    // anotado y acá se levanta.
    if (sesionFrenadaPorTerminos()) setFrenado(token);
    return () => setTermsRequiredHandler(null);
  }, [token, userId, impersonating]);
  const requerido =
    (frenado !== null && frenado === token) ||
    (user?.terms_acceptance_required ?? (consultado?.id === userId ? consultado.requerido : false));

  const pendiente =
    requerido &&
    !user?.two_factor_setup_required &&
    aceptadoPor !== user?.id &&
    impersonating === null &&
    !esLibre(pathname, user?.role);

  // Mientras el cartel está, el recorrido guiado espera (`GuidedTour`): si no,
  // quedaba encima y tapaba «Acepto».
  useEffect(() => {
    if (!pendiente) return;
    document.body.setAttribute("data-terminos-pendientes", "");
    return () => document.body.removeAttribute("data-terminos-pendientes");
  }, [pendiente]);

  async function aceptar() {
    if (!token || !user) return;
    setGuardando(true);
    let recargando = false;
    try {
      await api.post("/auth/terms/accept", undefined, token);
      // Lo que la pantalla de atrás pidió antes de aceptar fue rechazado: se
      // carga de nuevo. El cartel sigue a la vista, con los botones
      // bloqueados, hasta que recarga.
      if (sesionFrenadaPorTerminos()) {
        recargando = true;
        reloadCurrentPage();
        return;
      }
      setAceptadoPor(user.id);
    } catch (err) {
      toast(getErrorMessage(err, "No pudimos guardar tu respuesta. Probá de nuevo."), "error");
    } finally {
      if (!recargando) setGuardando(false);
    }
  }

  return (
    <Modal open={pendiente} onClose={() => {}} title="Actualizamos los Términos">
      <p className="text-sm text-ink-soft">
        Cambiamos los{" "}
        <Link href="/terminos" className="font-semibold text-primary-text underline">
          Términos y Condiciones
        </Link>{" "}
        y la{" "}
        <Link href="/privacidad" className="font-semibold text-primary-text underline">
          Política de Privacidad
        </Link>
        . Para seguir usando Oído necesitamos que los aceptes.
      </p>
      <div className="mt-4 flex flex-col gap-2">
        <Button fullWidth onClick={() => void aceptar()} loading={guardando} textoCargando="Guardando…">
          Acepto
        </Button>
        <Button fullWidth variant="surface" onClick={() => void logout()} disabled={guardando}>
          Cerrar sesión
        </Button>
      </div>
      {user?.role === "admin" ? null : (
        <p className="mt-4 text-sm text-ink-soft">
          Si no querés aceptarlos, igual podés{" "}
          <Link href="/support" className="font-semibold text-primary-text underline">
            escribir a soporte
          </Link>
          {user?.role === "employer" ? (
            <>
              {" "}
              o{" "}
              <Link href="/subscription" className="font-semibold text-primary-text underline">
                ver tu plan
              </Link>{" "}
              para darlo de baja o arrepentirte de la compra
            </>
          ) : null}
          .
        </p>
      )}
    </Modal>
  );
}
