"use client";

// Encuesta para locales (ADR-0025), dentro de «Crecimiento»: el resumen de lo
// que contestaron y la lista de quienes dejaron cómo escribirles. Sólo lectura.

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { getErrorMessage } from "@/lib/errors";
import {
  CHANNELS,
  EVENTUAL_RANGES,
  LOCAL_KINDS,
  PRICING_PREFERENCES,
  RESPONDENT_ROLES,
  ROLES,
  TEAM_MODELS,
  etiquetaDe,
  filasDeDistribucion,
  type EncuestaLista,
  type EncuestaResumen,
  type Opcion,
} from "@/lib/encuesta";
import { formatArs } from "@/lib/format";
import { TARJETA_PAPEL } from "@/components/admin/BloqueAdmin";
import { SectionLabel, StatCard, StatCardSkeleton } from "@/components/admin/AdminStats";
import { Badge, Button, EmptyState, ErrorBanner } from "@/components/ui";
import { BuildingIcon, CopyIcon, MessageIcon } from "@/components/icons";
import { ENCUESTA_URL, encuestaWhatsAppHref } from "@/lib/business-invite";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { useEsCompu } from "@/lib/use-es-compu";
import { useListo } from "@/lib/use-listo";

const PAGINA = 20;

export default function EncuestaPanel() {
  return (
    <>
      <CompartirEncuesta />
      <EncuestaResultados />
    </>
  );
}

/** Desde acá se manda la encuesta: copiar el link o abrir WhatsApp con el
 * mensaje listo. La acción principal (tomate) es WhatsApp. */
function CompartirEncuesta() {
  const compu = useEsCompu();
  const [copiado, avisarCopiado] = useListo("Link copiado");
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(ENCUESTA_URL);
      avisarCopiado();
    } catch {
      // Sin permiso de portapapeles: el link queda a la vista para copiarlo a mano.
    }
  };
  const cuerpo = (
    <>
      <p className="font-semibold text-ink">Compartir la encuesta</p>
      <p className="mt-1 text-sm text-ink-soft">
        Mandásela a un dueño o encargado de local: son 2 minutos y no necesita cuenta.
      </p>
      <p className="mt-2 break-all rounded-[var(--radius-card)] bg-surface px-3 py-2 font-mono text-xs text-ink" data-testid="encuesta-link">
        {ENCUESTA_URL}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          onClick={() => window.open(encuestaWhatsAppHref(), "_blank", "noopener,noreferrer")}
        >
          <MessageIcon size={16} /> Mandar por WhatsApp
        </Button>
        <Button size="sm" variant="surface" onClick={copiar} listo={copiado}>
          <CopyIcon size={16} /> Copiar link
        </Button>
      </div>
    </>
  );
  return compu ? (
    <div className="admin-grilla">
      <TarjetaAdmin className="admin-c12">{cuerpo}</TarjetaAdmin>
    </div>
  ) : (
    <div className={`${TARJETA_PAPEL} mt-5 p-4`}>{cuerpo}</div>
  );
}

function EncuestaResultados() {
  const { token } = useAuth();
  const [resumen, setResumen] = useState<EncuestaResumen | null>(null);
  const [lista, setLista] = useState<EncuestaLista | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargandoMas, setCargandoMas] = useState(false);
  // ADR-0033 (maqueta `compu-tarjetas/admin-leads-encuesta.html`): desde `lg`,
  // indicadores en una fila de tarjetas, distribuciones 2 × 2 y los contactos.
  const compu = useEsCompu();

  const cargar = useCallback(() => {
    if (!token) return;
    setError(null);
    Promise.all([
      api.get<EncuestaResumen>("/admin/encuesta/summary", token),
      api.get<EncuestaLista>(`/admin/encuesta?with_contact=true&limit=${PAGINA}`, token),
    ])
      .then(([r, l]) => {
        setResumen(r);
        setLista(l);
      })
      .catch((err) => setError(getErrorMessage(err, "No se pudo cargar la encuesta")));
  }, [token]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [borrando, setBorrando] = useState(false);

  /** Borra el contacto de una respuesta: ya no es «con contacto», así que sale
   * de la lista y el resumen se vuelve a pedir. */
  const borrarContacto = async (id: string) => {
    if (!token || !lista) return;
    setBorrando(true);
    try {
      await api.post(`/admin/encuesta/${id}/borrar-contacto`, undefined, token);
      setLista({ items: lista.items.filter((r) => r.id !== id), total: Math.max(0, lista.total - 1) });
      setConfirmando(null);
      api
        .get<EncuestaResumen>("/admin/encuesta/summary", token)
        .then(setResumen)
        .catch(() => undefined);
    } catch (err) {
      setError(getErrorMessage(err, "No se pudo borrar el contacto"));
    } finally {
      setBorrando(false);
    }
  };

  const verMas = async () => {
    if (!token || !lista) return;
    setCargandoMas(true);
    try {
      const mas = await api.get<EncuestaLista>(
        `/admin/encuesta?with_contact=true&limit=${PAGINA}&offset=${lista.items.length}`,
        token
      );
      setLista({ items: [...lista.items, ...mas.items], total: mas.total });
    } catch (err) {
      setError(getErrorMessage(err, "No se pudo cargar más"));
    } finally {
      setCargandoMas(false);
    }
  };

  if (error && !resumen) return <ErrorBanner message={error} onRetry={cargar} />;
  if (!resumen || !lista) {
    return (
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
        <StatCardSkeleton />
        <StatCardSkeleton />
        <StatCardSkeleton />
      </div>
    );
  }

  const filasContacto = (
    <>
    {lista.items.map((r) => (
      <li key={r.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 p-4">
        <div className="min-w-0">
          <p className="font-semibold text-ink">{r.business_name}</p>
          <p className="mt-0.5 text-sm text-ink-soft">
            {[
              r.contact_name,
              etiquetaDe(RESPONDENT_ROLES, r.respondent_role),
              etiquetaDe(LOCAL_KINDS, r.local_kind),
              r.barrio,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-sm">
            {r.phone && (
              <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} className="font-medium text-ink underline">
                {r.phone}
              </a>
            )}
            {r.email && (
              <a href={`mailto:${r.email.split("?")[0]}`} className="font-medium text-ink underline">
                {r.email}
              </a>
            )}
          </div>
          <p className="mt-1.5 text-xs text-ink-soft">
            {[
              `Eventuales: ${etiquetaDe(EVENTUAL_RANGES, r.eventuals_normal_month).toLowerCase()}`,
              r.roles.length > 0
                ? r.roles.map((x) => etiquetaDe(ROLES, x).toLowerCase()).join(", ")
                : null,
              r.current_channels.length > 0
                ? `Hoy: ${r.current_channels.map((x) => etiquetaDe(CHANNELS, x).toLowerCase()).join(", ")}`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1 text-xs text-ink-soft">
          {r.wants_beta && <Badge tone="secondary">Quiere la beta</Badge>}
          <span>{new Date(r.created_at).toLocaleDateString("es-AR")}</span>
          {r.source && <span className="font-mono">ref: {r.source}</span>}
        </div>
        <div className="w-full pt-2">
          {confirmando === r.id ? (
            <div
              role="group"
              aria-label={`Confirmar el borrado del contacto de ${r.business_name}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--radius-card)] bg-surface p-3 text-sm text-ink"
            >
              <span className="font-medium">
                ¿Borrar el contacto de {r.business_name}? Queda la respuesta como estadística.
              </span>
              <span className="flex gap-2">
                <Button size="sm" variant="surface" onClick={() => setConfirmando(null)} disabled={borrando}>
                  Cancelar
                </Button>
                <Button size="sm" variant="danger" onClick={() => borrarContacto(r.id)} loading={borrando}>
                  Borrar contacto
                </Button>
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmando(r.id)}
              aria-label={`Borrar contacto de ${r.business_name}`}
              className="text-sm font-semibold text-danger-text underline underline-offset-2"
            >
              Borrar contacto
            </button>
          )}
        </div>
      </li>
    ))}
    </>
  );

  const estadisticas = [
    { etiqueta: "Respuestas en total", valor: resumen.total },
    { etiqueta: "De dueños y encargados", valor: resumen.deciders },
    { etiqueta: "Con contacto para la beta", valor: resumen.with_contact },
    {
      etiqueta:
        resumen.pay_per_shift_samples > 0
          ? `Mediana del pago por jornada (${resumen.pay_per_shift_samples} ${resumen.pay_per_shift_samples === 1 ? "respuesta" : "respuestas"})`
          : "Mediana del pago por jornada",
      valor:
        resumen.pay_per_shift_median_ars === null ? "Sin datos" : formatArs(resumen.pay_per_shift_median_ars),
    },
  ];
  const notaDeciders = (
    <>
      Las distribuciones y la mediana del pago cuentan sólo las {resumen.deciders} respuestas de
      dueños y encargados, que son quienes deciden.
    </>
  );
  const distribuciones = (
    <>
      <Distribucion compu={compu} titulo="Cómo arman el equipo" conteo={resumen.team_model} opciones={TEAM_MODELS} />
      <Distribucion
        compu={compu}
        titulo="Eventuales en un mes normal"
        conteo={resumen.eventuals_normal_month}
        opciones={EVENTUAL_RANGES}
      />
      <Distribucion compu={compu} titulo="Puestos que buscan" conteo={resumen.roles} opciones={ROLES} />
      <Distribucion
        compu={compu}
        titulo="Cómo preferirían pagar"
        conteo={resumen.pricing_preference}
        opciones={PRICING_PREFERENCES}
      />
    </>
  );
  const masContactos = lista.items.length < lista.total && (
    <div className={compu ? "mt-4" : "mt-3"}>
      <Button size="sm" variant="surface" onClick={verMas} loading={cargandoMas}>
        Ver más
      </Button>
    </div>
  );

  if (compu) {
    return (
      <div className="admin-grilla admin-grilla-alta">
        {estadisticas.map((e) => (
          <div key={e.etiqueta} className="tarjeta-compu indicador-compu admin-c3">
            <p className="indicador-compu-numero">{e.valor}</p>
            <p className="indicador-compu-etiqueta">{e.etiqueta}</p>
          </div>
        ))}
        <p className="admin-nota-compu">{notaDeciders}</p>
        {distribuciones}
        <TarjetaAdmin titulo={`Locales que dejaron contacto · ${lista.total}`} className="admin-c12" aria-label="Locales con contacto">
          {lista.items.length === 0 ? (
            <EmptyState
              icon={<BuildingIcon size={28} />}
              title="Todavía nadie dejó su contacto"
              queHacer="Cuando alguien lo deje en la encuesta, aparece acá."
            />
          ) : (
            <ul className="filas-compu">{filasContacto}</ul>
          )}
          {masContactos}
          {error && <ErrorBanner message={error} />}
        </TarjetaAdmin>
      </div>
    );
  }

  return (
    <div className="mt-5 space-y-8">
      <section aria-label="Resumen de la encuesta">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
          <StatCard label="Respuestas en total" value={resumen.total} />
          <StatCard label="De dueños y encargados" value={resumen.deciders} />
          <StatCard label="Con contacto para la beta" value={resumen.with_contact} />
          <StatCard
            label={
              resumen.pay_per_shift_samples > 0
                ? `Mediana del pago por jornada (${resumen.pay_per_shift_samples} ${resumen.pay_per_shift_samples === 1 ? "respuesta" : "respuestas"})`
                : "Mediana del pago por jornada"
            }
            value={
              resumen.pay_per_shift_median_ars === null
                ? "Sin datos"
                : formatArs(resumen.pay_per_shift_median_ars)
            }
          />
        </div>

        <p className="mt-6 text-sm text-ink-soft">
          Las distribuciones y la mediana del pago cuentan sólo las {resumen.deciders} respuestas de
          dueños y encargados, que son quienes deciden.
        </p>
        <div className="mt-4 grid gap-x-10 gap-y-6 md:grid-cols-2">
          <Distribucion titulo="Cómo arman el equipo" conteo={resumen.team_model} opciones={TEAM_MODELS} />
          <Distribucion
            titulo="Eventuales en un mes normal"
            conteo={resumen.eventuals_normal_month}
            opciones={EVENTUAL_RANGES}
          />
          <Distribucion titulo="Puestos que buscan" conteo={resumen.roles} opciones={ROLES} />
          <Distribucion
            titulo="Cómo preferirían pagar"
            conteo={resumen.pricing_preference}
            opciones={PRICING_PREFERENCES}
          />
        </div>
      </section>

      <section aria-label="Locales con contacto">
        <SectionLabel>Locales que dejaron contacto · {lista.total}</SectionLabel>
        {lista.items.length === 0 ? (
          <div className="mt-3">
            <EmptyState
              icon={<BuildingIcon size={28} />}
              title="Todavía nadie dejó su contacto"
              queHacer="Cuando alguien lo deje en la encuesta, aparece acá."
            />
          </div>
        ) : (
          <ul className="perfil-filas !mt-3">
            {filasContacto}
          </ul>
        )}
        {lista.items.length < lista.total && (
          <div className="mt-3">
            <Button size="sm" variant="surface" onClick={verMas} loading={cargandoMas}>
              Ver más
            </Button>
          </div>
        )}
        {error && <ErrorBanner message={error} />}
      </section>
    </div>
  );
}

/** Una distribución simple: una fila por opción, con su barra. */
function Distribucion<T extends string>({
  titulo,
  conteo,
  opciones,
  compu = false,
}: {
  titulo: string;
  conteo: Record<string, number>;
  opciones: Opcion<T>[];
  compu?: boolean;
}) {
  const filas = filasDeDistribucion(conteo, opciones);
  const lista = (
    <ul className={compu ? "distribucion-compu space-y-1.5" : "mt-2 space-y-1.5"}>
        {filas.map((f) => (
          <li key={f.etiqueta} className="grid grid-cols-[minmax(0,11rem)_1fr_2rem] items-center gap-2 text-sm">
            <span className="text-ink-soft">{f.etiqueta}</span>
            <span className="h-2 overflow-hidden rounded-full bg-surface" aria-hidden>
              <span
                className="block h-full rounded-full bg-primary-text"
                style={{ width: `${Math.round(f.parte * 100)}%` }}
              />
            </span>
            <span className="text-right font-semibold tabular-nums text-ink">{f.cantidad}</span>
          </li>
        ))}
      </ul>
  );
  if (compu) return <TarjetaAdmin titulo={titulo} className="admin-c6">{lista}</TarjetaAdmin>;
  return (
    <div>
      <SectionLabel>{titulo}</SectionLabel>
      {lista}
    </div>
  );
}
