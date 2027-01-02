"use client";

// «Tus locales» del comercio (ADR-0063, dibujo 16, cuadro 5): dónde pide
// personal, cada local con su estado. Uno nuevo, o uno al que le cambian la
// dirección, queda en revisión hasta que lo valida el equipo.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { getErrorMessage, isNotFound } from "@/lib/errors";
import { useRequireAuth } from "@/lib/use-require-auth";
import { useEsCompu } from "@/lib/use-es-compu";
import { cuentaPorEstado, ESTADOS, loQueFaltaDeLaConstancia, type Local } from "@/lib/locales";
import { businessClaim, type IdentitySummary } from "@/lib/identity";
import HojaLocal from "@/components/company/HojaLocal";
import { Pastilla } from "@/components/admin/PiezasPersonas";
import { SubpaginaSuave } from "@/components/profile/ProfileParts";
import { CuadroMas, CuadroPapel, EmptyState, ErrorBanner, Renglon, Renglones, Skeleton, useToast } from "@/components/ui";
import { CheckCircleIcon, ChevronRightIcon, MapPinIcon } from "@/components/icons";

const COLOR = { validado: "var(--estado-verde)", en_revision: "var(--estado-ambar)", rechazado: "var(--estado-rojo)" };

/** La barra de validados / en revisión, con su cuenta en palabras. */
function Barra({ locales }: { locales: Local[] }) {
  const cuentas = cuentaPorEstado(locales);
  return (
    <div className="mt-4" data-testid="barra-de-locales">
      <div aria-hidden className="flex h-2.5 gap-1 overflow-hidden rounded-full">
        {cuentas.map((c) => (
          <span key={c.estado} style={{ flex: c.n, background: COLOR[c.estado] }} />
        ))}
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {cuentas.map((c) => (
          <li key={c.estado} className="flex items-center gap-1.5">
            <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: COLOR[c.estado] }} />
            <b>{c.n}</b> {c.rotulo}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function TusLocalesPage() {
  const { token } = useRequireAuth({ roles: ["employer"] });
  const router = useRouter();
  const compu = useEsCompu();
  const toast = useToast();
  /** `null` = todavía no llegó. */
  const [locales, setLocales] = useState<Local[] | null>(null);
  const [sinComercio, setSinComercio] = useState(false);
  const [errorDeCarga, setErrorDeCarga] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  // La hoja: qué local se abrió (`null` = nuevo) y cuántas veces se abrió, para
  // que cada vez arranque limpia sin perder la animación de cierre.
  const [hoja, setHoja] = useState<{ local: Local | null; vez: number; abierta: boolean }>({
    local: null,
    vez: 0,
    abierta: false,
  });
  // El estado de la constancia, como lo lee la tarjeta del perfil. Sin
  // saberlo (todavía, o no cargó) no se dice que falte nada.
  const [identidad, setIdentidad] = useState<IdentitySummary | null>(null);
  const pedido = useRef(0);

  const cargar = useCallback(() => {
    if (!token) return;
    const mio = ++pedido.current;
    setErrorDeCarga(null);
    api
      .get<Local[]>("/companies/me/locations", token)
      .then((lista) => {
        if (mio !== pedido.current) return;
        setSinComercio(false);
        setLocales(lista);
      })
      .catch((err) => {
        if (mio !== pedido.current) return;
        // 404: todavía no cargó su comercio.
        if (isNotFound(err)) {
          setSinComercio(true);
          setLocales([]);
        } else setErrorDeCarga(getErrorMessage(err, "No pudimos cargar tus locales"));
      });
  }, [token]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    if (!token) return;
    api
      .get<IdentitySummary>("/identity/me", token)
      .then((d) => setIdentidad(Array.isArray(d?.claims) ? d : null))
      .catch(() => {});
  }, [token]);
  const falta = identidad ? loQueFaltaDeLaConstancia(businessClaim(identidad)?.status) : null;

  const abrir = (local: Local | null) => {
    setAviso(null);
    setHoja((h) => ({ local, vez: h.vez + 1, abierta: true }));
  };
  const cerrar = () => setHoja((h) => ({ ...h, abierta: false }));
  const listo = (mensaje: string) => {
    cerrar();
    toast(mensaje);
    cargar();
  };

  const barra = locales && locales.length > 0 ? <Barra locales={locales} /> : null;

  return (
    <SubpaginaSuave
      formulario
      tarjetas
      title="Tus locales"
      bajada="Donde pedís personal"
      debajo={compu ? null : barra}
    >
      {aviso && (
        <p role="alert" className="mb-4 rounded-xl bg-warning-tint px-4 py-3 text-sm font-medium text-warning-text">
          {aviso}
        </p>
      )}
      {errorDeCarga && <ErrorBanner message={errorDeCarga} onRetry={cargar} />}
      {!errorDeCarga && locales === null && (
        <div aria-hidden>
          <Skeleton className="h-40 w-full" />
          <Skeleton className="mt-4 h-16 w-full" />
        </div>
      )}
      {!errorDeCarga && locales?.length === 0 && (
        <EmptyState
          icon={<MapPinIcon size={34} />}
          title={sinComercio ? "Primero cargá tu comercio" : "Todavía no cargaste ningún local"}
          subtitle={
            sinComercio
              ? "Con el nombre y la dirección ya queda tu primer local."
              : "Cargá la dirección donde pedís personal. La validamos y listo."
          }
          primaryAction={
            sinComercio
              ? { label: "Cargar mi comercio", onClick: () => router.push("/profile/edit") }
              : { label: "Cargar mi local", onClick: () => abrir(null) }
          }
        />
      )}
      {!errorDeCarga && locales && locales.length > 0 && (
        <div className="lg:grid lg:grid-cols-12 lg:items-start lg:gap-5">
          <div className="flex flex-col gap-4 tarjeta-compu lg:col-span-8">
            {compu && barra}
            <Renglones etiqueta="Tus locales">
              {locales.map((local) => (
                <Renglon
                  key={local.id}
                  data-testid="local"
                  aria-haspopup="dialog"
                  onTocar={() => abrir(local)}
                  icono={
                    <CuadroPapel size="lg">
                      <MapPinIcon size={20} />
                    </CuadroPapel>
                  }
                  titulo={local.name}
                  detalle={local.address}
                  debajo={
                    local.status === "en_revision" &&
                    falta && (
                      <Link
                        href="/profile#verificacion"
                        data-testid="falta-constancia"
                        className="flex min-h-11 items-center gap-1 pb-1 text-sm font-semibold text-ink underline underline-offset-2"
                      >
                        {falta}
                        <ChevronRightIcon size={16} aria-hidden className="shrink-0" />
                      </Link>
                    )
                  }
                  derecha={
                    <span className="flex items-center gap-1.5">
                      <Pastilla tono={ESTADOS[local.status].tono}>{ESTADOS[local.status].rotulo}</Pastilla>
                      <ChevronRightIcon size={16} aria-hidden className="shrink-0 text-ink-soft" />
                    </span>
                  }
                >
                  {local.status === "rechazado" && (
                    <span className="mt-1.5 block text-xs leading-snug">
                      <span className="block break-words text-danger-text">{local.rejection_reason}</span>
                      <span className="mt-1 inline-block font-bold underline underline-offset-2">Corregir</span>
                    </span>
                  )}
                </Renglon>
              ))}
            </Renglones>
            <Renglones etiqueta="Sumar un local">
              <Renglon
                aria-haspopup="dialog"
                onTocar={() => abrir(null)}
                icono={<CuadroMas />}
                titulo="Sumar otro local"
                detalle="Buscás la dirección y acomodás el pin"
                derecha={<ChevronRightIcon size={18} aria-hidden className="text-ink-soft" />}
              />
            </Renglones>
          </div>
          <p className="mt-4 flex items-start gap-2.5 px-1 text-sm leading-snug text-ink-soft tarjeta-compu lg:col-span-4 lg:mt-0">
            <CheckCircleIcon size={18} aria-hidden className="mt-0.5 shrink-0" />
            <span>
              Si cambiás la dirección de un local, lo volvemos a validar. Los turnos ya publicados quedan como están.
            </span>
          </p>
        </div>
      )}
      <HojaLocal
        key={hoja.vez}
        abierta={hoja.abierta}
        local={hoja.local}
        token={token}
        onCerrar={cerrar}
        onGuardado={(guardado) => listo(guardado.status === "en_revision" ? "Lo vamos a validar" : "Guardado")}
        onBorrado={() => listo("Local borrado")}
        onDesactualizado={(mensaje) => {
          cerrar();
          setAviso(mensaje);
          cargar();
        }}
      />
    </SubpaginaSuave>
  );
}
