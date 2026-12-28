"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { RATE_LIMITED_MESSAGE, setEmailNotConfirmedHandler } from "@/lib/api";
import { REENVIO_FALLO, useReenviarMail } from "@/lib/use-reenviar-mail";
import { Button, Modal } from "@/components/ui";
import type { User } from "@/lib/types";

/** Lo que no es «el adentro» de la app: la portada, el acceso y las páginas
 *  públicas. Ahí la banda no va (la bienvenida ya tiene su propio aviso,
 *  `components/acceso/AvisoMail.tsx`). */
const FUERA_DE_LA_APP = [
  "/login",
  "/register",
  "/recuperar",
  "/restablecer",
  "/verificar-email",
  "/bienvenida",
  "/historia",
  "/encuesta",
  "/terminos",
  "/privacidad",
  "/como-funciona",
  "/para-comercios",
  "/para-trabajar",
  "/precios",
  "/buenos-aires",
  "/puestos",
  "/turno",
];

function esAdentro(pathname: string): boolean {
  if (pathname === "/") return false;
  return !FUERA_DE_LA_APP.some((ruta) => pathname === ruta || pathname.startsWith(`${ruta}/`));
}

/** Lo que la persona todavía no puede hacer, dicho con su rol. */
function accionFrenada(user: User): string {
  return user.role === "employer" ? "publicar turnos" : "postularte";
}

const PEDIDO = "Lo pedimos. Revisá tu correo y el spam; si te mandamos uno hace poco, puede tardar unos minutos.";

/**
 * El email sin confirmar, adentro de la app (decisión de producto,
 * 2026-12-19): no se borra ninguna cuenta, se le recuerda a la persona que
 * confirme.
 *
 * - **La banda**: arriba de todo mientras el email esté sin confirmar, para
 *   trabajador y comercio. Como el banner de «Viendo como», no es pegajosa:
 *   es lo primero que se ve al entrar a cada pantalla y corre con el
 *   contenido. Su botón es secundario: no compite con la acción en tomate de
 *   la pantalla.
 * - **El aviso**: cuando el servidor frena publicar o postularse (403
 *   `email_not_confirmed`, ver `lib/api.ts`), se abre con el mismo «Reenviar
 *   mail» en vez del error de siempre.
 *
 * Con `email_confirmation_required` en falso el mail de confirmación todavía
 * no le salió a esta cuenta (cupo de mails agotado, cuenta de antes): no se
 * la frena y la banda no dice «te mandamos un mail», porque no es cierto.
 *
 * Al volver a la pestaña se relee la cuenta: quien confirmó desde el mail en
 * otra pestaña deja de ver la banda sin recargar.
 */
export default function EmailSinConfirmar() {
  const { user, impersonating, refreshUser } = useAuth();
  const pathname = usePathname();
  const [frenado, setFrenado] = useState(false);

  const pendiente =
    !!user && !user.is_verified && !impersonating && (user.role === "worker" || user.role === "employer");

  useEffect(() => {
    if (!pendiente) return;
    setEmailNotConfirmedHandler(() => setFrenado(true));
    function alVolver() {
      if (document.visibilityState === "visible") void refreshUser();
    }
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      setEmailNotConfirmedHandler(null);
      document.removeEventListener("visibilitychange", alVolver);
    };
    // `refreshUser` cambia de identidad en cada render: no va en la lista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendiente, user?.id]);

  if (!pendiente || !user) return null;

  return (
    <>
      {esAdentro(pathname) && <Banda user={user} />}
      <Modal open={frenado} onClose={() => setFrenado(false)} title="Confirmá tu email">
        <AvisoFrenado user={user} onClose={() => setFrenado(false)} />
      </Modal>
    </>
  );
}

function Banda({ user }: { user: User }) {
  const { enviando, pedido, aviso, limitado, fallo, reenviar } = useReenviarMail();
  return (
    <div
      role="status"
      data-testid="banda-email-sin-confirmar"
      className="banda-email border-b border-line bg-surface px-4 py-2 text-sm text-ink print:hidden"
    >
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <p className="min-w-0 flex-1 basis-56 break-words">
          {user.email_confirmation_required ? (
            <>
              <strong>Confirmá tu email para {accionFrenada(user)}.</strong> Te mandamos un mail a{" "}
              <span className="ph-no-capture break-words">{user.email}</span>.
            </>
          ) : (
            <>
              <strong>Falta confirmar tu email.</strong> Pedí el mail para{" "}
              <span className="ph-no-capture break-words">{user.email}</span> y tocá el enlace.
            </>
          )}
        </p>
        {pedido ? (
          <p data-testid="banda-email-pedido" className="basis-full font-medium text-ink-soft">
            {PEDIDO}
          </p>
        ) : (
          <Button type="button" variant="surface" size="sm" onClick={reenviar} disabled={enviando}>
            {enviando ? "Pidiendo…" : "Reenviar mail"}
          </Button>
        )}
        {aviso && (
          <p data-testid="banda-email-aviso" className="basis-full font-medium text-ink-soft">
            {aviso}
          </p>
        )}
        {(limitado || fallo) && (
          <p role="alert" className="basis-full text-danger-text">
            {limitado ? RATE_LIMITED_MESSAGE : REENVIO_FALLO}
          </p>
        )}
      </div>
    </div>
  );
}

function AvisoFrenado({ user, onClose }: { user: User; onClose: () => void }) {
  const { enviando, pedido, aviso, limitado, fallo, reenviar } = useReenviarMail();
  return (
    <div data-testid="aviso-email-sin-confirmar">
      <p className="text-sm text-ink-soft">
        Para {accionFrenada(user)} primero tenés que confirmar tu email. Te mandamos un mail a{" "}
        <strong className="ph-no-capture break-words text-ink">{user.email}</strong> con el enlace.
      </p>
      {pedido && (
        <p data-testid="aviso-email-pedido" className="mt-3 text-sm font-medium text-ink">
          {PEDIDO}
        </p>
      )}
      {aviso && (
        <p data-testid="aviso-email-aviso" className="mt-3 text-sm font-medium text-ink">
          {aviso}
        </p>
      )}
      {(limitado || fallo) && (
        <p role="alert" className="mt-3 text-sm text-danger-text">
          {limitado ? RATE_LIMITED_MESSAGE : REENVIO_FALLO}
        </p>
      )}
      <div className="mt-5 flex flex-col gap-2">
        {!pedido && (
          <Button type="button" variant="surface" fullWidth onClick={reenviar} disabled={enviando}>
            {enviando ? "Pidiendo…" : "Reenviar mail"}
          </Button>
        )}
        <Button type="button" variant="ghost" fullWidth onClick={onClose}>
          Cerrar
        </Button>
      </div>
    </div>
  );
}
