"use client";

// «Registro»: qué hizo cada admin, sobre quién y cuándo (revisión previa a la
// beta, tanda 9). Antes esas acciones quedaban sólo en los registros del
// servidor. Los textos de cada acción van con los nombres que guarda el
// backend (`admin/application/ports.py`).

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import { formatDayMonth, formatShiftTime } from "@/lib/datetime";
import { RESULTADOS } from "@/lib/problema";
import { Button, EmptyState, ErrorBanner, Skeleton } from "@/components/ui";
import { ShieldIcon } from "@/components/icons";
import { AdminHeading } from "@/components/admin/AdminStats";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import BloqueAdmin, { TarjetaPapel } from "@/components/admin/BloqueAdmin";
import { useEsCompu } from "@/lib/use-es-compu";

type AdminAction = {
  id: string;
  created_at: string;
  admin_user_id: string;
  admin_name: string | null;
  action: string;
  target_type: string;
  target_id: string;
  target_name: string | null;
  reason: string | null;
};

const PAGINA = 50;

/** El verbo de cada acción; `a` dice si después va «a <persona>». */
const ACCIONES: Record<string, { verbo: string; a: boolean }> = {
  suspender: { verbo: "suspendió", a: true },
  reactivar: { verbo: "reactivó", a: true },
  verificar_email: { verbo: "dio por confirmado el email de", a: false },
  promover_a_admin: { verbo: "hizo admin", a: true },
  quitar_admin: { verbo: "le quitó el rol de admin", a: true },
  ver_como: { verbo: "entró a ver la app como", a: false },
  corregir_nombre: { verbo: "corrigió el nombre de", a: false },
  recordar_identidad: { verbo: "le recordó verificar la identidad", a: true },
  cerrar_turno: { verbo: "cerró un turno", a: false },
  resolver_problema: { verbo: "resolvió el aviso de problema de un turno", a: false },
  resolver_llegada: { verbo: "resolvió una llegada avisada sin ubicación", a: false },
  registrar_compromiso: { verbo: "registró el compromiso de pago de", a: false },
  borrar_compromiso: { verbo: "borró el compromiso de pago de", a: false },
  borrar_contacto_encuesta: { verbo: "borró el contacto de una respuesta de la encuesta", a: false },
  cargar_vencimiento: { verbo: "cargó un vencimiento en «Servicios»", a: false },
  editar_vencimiento: { verbo: "corrigió un vencimiento en «Servicios»", a: false },
  borrar_vencimiento: { verbo: "borró un vencimiento de «Servicios»", a: false },
  cerrar_otras_sesiones: { verbo: "cerró las demás sesiones de", a: false },
  ocultar_comentario: { verbo: "ocultó el comentario de una reseña que dejó", a: false },
  mostrar_comentario: { verbo: "volvió a mostrar el comentario de una reseña que dejó", a: false },
  // Cuentas de prueba (ADR-0049).
  marcar_cuenta_de_prueba: { verbo: "marcó como cuenta de prueba a", a: false },
  desmarcar_cuenta_de_prueba: { verbo: "le sacó la marca de prueba a", a: false },
  verificar_identidad_de_prueba: { verbo: "dio por verificada sin documentos (cuenta de prueba) la identidad de", a: false },
  revocar_identidad_de_prueba: { verbo: "revocó, al sacarle la marca de prueba, la identidad verificada sin documentos de", a: false },
};

function Fila({ accion }: { accion: AdminAction }) {
  const texto = ACCIONES[accion.action] ?? { verbo: accion.action, a: false };
  const sobreUsuario = accion.target_type === "usuario";
  return (
    <li className="py-3">
      <p className="text-sm text-ink">
        <span className="font-semibold">{accion.admin_name ?? "Una cuenta que ya no existe"}</span>{" "}
        {texto.verbo}
        {sobreUsuario && (
          <>
            {texto.a ? " a " : " "}
            {accion.target_name ? (
              <Link
                href={`/admin/personas/${accion.target_id}`}
                // En el celular el relleno agranda el blanco del dedo sin mover el renglón.
                className="py-3 font-semibold underline underline-offset-2 lg:py-0"
              >
                {accion.target_name}
              </Link>
            ) : (
              "una cuenta que ya no existe"
            )}
          </>
        )}
      </p>
      {accion.reason &&
        (accion.action === "resolver_problema" ? (
          <p className="mt-0.5 text-sm text-ink-soft">
            Resultado: {RESULTADOS.find((r) => r.valor === accion.reason)?.texto ?? accion.reason}
          </p>
        ) : accion.action === "resolver_llegada" ? (
          <p className="mt-0.5 text-sm text-ink-soft">
            Resultado: {accion.reason === "llego" ? "Sí, llegó" : "No se presentó"}
          </p>
        ) : (
          <p className="mt-0.5 text-sm text-ink-soft">Motivo: {accion.reason}</p>
        ))}
      <p className="mt-0.5 text-xs text-ink-soft">
        {formatDayMonth(accion.created_at)} · {formatShiftTime(accion.created_at)}
      </p>
    </li>
  );
}

export default function AdminRegistroPage() {
  const { token } = useAuth();
  const [acciones, setAcciones] = useState<AdminAction[] | null>(null);
  const [hayMas, setHayMas] = useState(false);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(
    async (desde: number) => {
      if (!token) return;
      try {
        const pagina = await api.get<AdminAction[]>(
          `/admin/actions?limit=${PAGINA}&offset=${desde}`,
          token
        );
        setAcciones((antes) => {
          if (desde === 0) return pagina;
          // Si entró una acción nueva entre página y página, la lista se
          // corre un lugar: no se repite la fila que ya estaba.
          const vistas = new Set((antes ?? []).map((a) => a.id));
          return [...(antes ?? []), ...pagina.filter((a) => !vistas.has(a.id))];
        });
        setHayMas(pagina.length === PAGINA);
        setError(null);
      } catch (err) {
        setError(getErrorMessage(err, "No se pudo cargar el registro"));
      }
    },
    [token]
  );

  useEffect(() => {
    cargar(0);
  }, [cargar]);

  async function verMas() {
    setCargandoMas(true);
    await cargar(acciones?.length ?? 0);
    setCargandoMas(false);
  }

  const compu = useEsCompu();
  const bajada = "Qué hizo cada admin, sobre quién y cuándo.";
  const encabezado = <AdminHeading title="Registro" subtitle={bajada} />;
  const lista =
    acciones === null && !error ? (
      <Skeleton className="h-40 w-full" />
    ) : acciones && acciones.length === 0 ? (
      <EmptyState
        icon={<ShieldIcon size={22} />}
        title="Todavía no hay acciones"
        queHacer="Acá va a quedar cada suspensión, corrección de nombre o entrada a ver la app como otra persona."
      />
    ) : (
      <>
        <ul className="divide-y divide-line">
          {(acciones ?? []).map((accion) => (
            <Fila key={accion.id} accion={accion} />
          ))}
        </ul>
        {hayMas && (
          <div className="mt-3">
            <Button size="sm" variant="surface" className="max-lg:min-h-11!" loading={cargandoMas} onClick={verMas}>
              Ver más
            </Button>
          </div>
        )}
      </>
    );

  if (compu) {
    return (
      <div className="admin-grilla admin-grilla-alta">
        {encabezado}
        {error && (
          <div className="admin-c12">
            <ErrorBanner message={error} onRetry={() => cargar(0)} />
          </div>
        )}
        <TarjetaAdmin className="admin-c12">{lista}</TarjetaAdmin>
      </div>
    );
  }
  const cuantas = acciones?.length ?? null;
  return (
    <div>
      {encabezado}
      <BloqueAdmin
        titulo="Registro"
        bajada={bajada}
        cifras={[
          {
            // Con más páginas sin traer no se sabe el total: «50+».
            valor: cuantas === null ? null : `${cuantas}${hayMas ? "+" : ""}`,
            rotulo: cuantas === 1 ? "Acción" : "Acciones",
          },
        ]}
      />
      {error && (
        <div className="mt-3">
          <ErrorBanner message={error} onRetry={() => cargar(0)} />
        </div>
      )}
      {/* Si la primera carga falló no hay lista: sin esto quedaba una tarjeta vacía. */}
      {acciones === null && error ? null : acciones && acciones.length === 0 ? (
        <TarjetaPapel className="mt-3 pb-8 [&>[data-estado-vacio]]:mt-0 [&>[data-estado-vacio]]:pt-8">{lista}</TarjetaPapel>
      ) : (
        <TarjetaPapel className="mt-3 px-5 py-2">{lista}</TarjetaPapel>
      )}
    </div>
  );
}
