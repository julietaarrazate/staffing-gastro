"use client";

// "Herramientas": cuentas de prueba para ver la app como trabajador o
// comercio sin usar datos de usuarios reales (reutiliza "Ver como" sobre 2
// cuentas que se crean solas la primera vez, `AdminService.get_or_create_test_accounts`).
// Antes ocupaban el primer lugar del panel.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import type { TestAccount } from "@/lib/types";
import Link from "next/link";
import { BOTON_LISO, Button, CuadroPapel, ErrorBanner, Skeleton } from "@/components/ui";
import { EyeIcon, FlaskIcon, UsersIcon } from "@/components/icons";
import BloqueAdmin, { TarjetaPapel } from "@/components/admin/BloqueAdmin";
import { AdminHeading } from "@/components/admin/AdminStats";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { useEsCompu } from "@/lib/use-es-compu";

const TEST_ACCOUNT_ROLE_LABELS: Record<string, string> = {
  worker: "Ver como trabajador",
  employer: "Ver como comercio",
};

export default function AdminToolsPage() {
  const { token, impersonate } = useAuth();
  const router = useRouter();
  const [accounts, setAccounts] = useState<TestAccount[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    api
      .get<TestAccount[]>("/admin/test-accounts", token)
      .then(setAccounts)
      .catch((err) => setError(getErrorMessage(err, "No se pudieron cargar las cuentas de prueba")));
  }, [token]);

  async function handleImpersonate(userId: string) {
    setBusy(userId);
    try {
      await impersonate(userId);
      router.push("/");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : getErrorMessage(err, "No se pudo entrar como este usuario")
      );
      setBusy(null);
    }
  }

  // ADR-0033 (maqueta `compu-tarjetas/admin-herramientas.html`): una tarjeta ancha.
  const compu = useEsCompu();
  const bajada = "Para probar la app sin tocar cuentas de usuarios reales.";
  const encabezado = <AdminHeading title="Herramientas" subtitle={bajada} />;
  // Las cuentas de prueba arrancan vacías a propósito: sirven para ver cómo
  // empieza alguien nuevo. Para ver lo que ve una persona real se entra desde
  // su ficha (ADM-10).
  const explicacion = (
    <p className={`${compu ? "" : "mt-3"} text-sm text-ink-soft`}>
      Son cuentas de muestra, vacías: sirven para ver cómo arranca alguien nuevo. Para ver lo que
      ve una persona real, elegila en{" "}
      <Link href="/admin/personas" className="py-3 font-semibold text-ink underline underline-offset-2 lg:py-0">
        Personas
      </Link>{" "}
      y tocá «Ver como esta persona».
    </p>
  );
  const cuentas = (
    <div className={`mt-3 flex gap-2 ${compu ? "flex-wrap" : "flex-col"}`}>
      {accounts === null && !error ? (
        <Skeleton className="h-10 w-48" />
      ) : (
        (accounts ?? []).map((account) => (
          <Button
            key={account.id}
            size="sm"
            variant="surface"
            className={compu ? undefined : "min-h-12!"}
            leftIcon={<EyeIcon size={14} />}
            disabled={busy !== null}
            loading={busy === account.id}
            onClick={() => handleImpersonate(account.id)}
          >
            {TEST_ACCOUNT_ROLE_LABELS[account.role] ?? account.full_name}
          </Button>
        ))
      )}
    </div>
  );

  if (compu) {
    return (
      <div className="admin-grilla admin-grilla-alta">
        {encabezado}
        {error && (
          <div className="admin-c12">
            <ErrorBanner message={error} />
          </div>
        )}
        <TarjetaAdmin
          className="admin-c12"
          titulo={
            <span className="inline-flex items-center gap-2">
              <FlaskIcon size={18} className="text-ink-soft" />
              Mis cuentas de prueba
            </span>
          }
        >
          {explicacion}
          {cuentas}
        </TarjetaAdmin>
      </div>
    );
  }

  return (
    <div>
      {encabezado}
      <BloqueAdmin titulo="Herramientas" bajada={bajada} />
      {error && (
        <div className="mt-3">
          <ErrorBanner message={error} />
        </div>
      )}
      <TarjetaPapel className="mt-3 p-4">
        <div className="flex items-center gap-3">
          <CuadroPapel size="xl">
            <FlaskIcon size={24} />
          </CuadroPapel>
          <h2 className="min-w-0 text-fila font-extrabold text-ink">Mis cuentas de prueba</h2>
        </div>
        {explicacion}
        {cuentas}
        <Link href="/admin/personas" className={`boton ${BOTON_LISO} active:scale-100! mt-2 min-h-12! w-full px-4 text-sm`}>
          <UsersIcon size={18} aria-hidden="true" />
          Ir a Personas
        </Link>
      </TarjetaPapel>
    </div>
  );
}
