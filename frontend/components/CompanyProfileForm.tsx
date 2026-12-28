"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api, ApiError } from "@/lib/api";
import { getErrorMessage, isNotFound } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import { CompanyProfile } from "@/lib/types";
import LocationPicker, { LocationSelection } from "@/components/LocationPicker";
import type { MapAddressSelection } from "@/components/map/MapAddressPicker";
import ImageUpload from "@/components/ImageUpload";
import CoverPhotoUpload from "@/components/CoverPhotoUpload";
import { Button, ErrorBanner, Skeleton, TextField } from "@/components/ui";
import { LIMITES } from "@/lib/limites";
import { saveCompanyProfilePart, type CompanyProfileChanges } from "@/lib/company-profile";
import { useEsCompu } from "@/lib/use-es-compu";

// maplibre pesa ~286 KB comprimidos: se carga recién cuando se muestra el
// mapa, no con la página (medido 2026-10-22, ver historial).
const MapAddressPicker = dynamic(() => import("@/components/map/MapAddressPicker"), {
  ssr: false,
  loading: () => (
    <div className="flex flex-col gap-3">
      <div className="h-12 w-full animate-pulse rounded-[var(--radius-input)] bg-surface" />
      <div className="h-64 w-full animate-pulse rounded-[var(--radius-card)] bg-surface" />
    </div>
  ),
});

/** Lo que el formulario edita, normalizado para compararlo con lo cargado. */
type CompanyFields = Required<CompanyProfileChanges>;

function fieldsOf(p: CompanyProfile): CompanyFields {
  return {
    name: p.name,
    logo_url: p.logo_url ?? null,
    cover_photo_url: p.cover_photo_url ?? null,
    address: p.address || null,
    city: p.city || null,
    latitude: p.latitude ?? null,
    longitude: p.longitude ?? null,
  };
}

/**
 * Sólo lo que la persona tocó respecto de lo que cargó el formulario (ESC-02,
 * 2026-11-19): lo demás lo pone `saveCompanyProfilePart` con lo que tiene el
 * servidor, así un formulario abierto desde antes no revierte, por ejemplo, un
 * logo cambiado en otro lado. La ubicación va junta (dirección, ciudad y
 * coordenadas cambian en un mismo gesto del selector).
 */
export function changedCompanyFields(
  now: CompanyFields,
  loaded: CompanyFields
): CompanyProfileChanges {
  const out: CompanyProfileChanges = {};
  if (now.name !== loaded.name) out.name = now.name;
  if (now.logo_url !== loaded.logo_url) out.logo_url = now.logo_url;
  if (now.cover_photo_url !== loaded.cover_photo_url) out.cover_photo_url = now.cover_photo_url;
  if (
    now.address !== loaded.address ||
    now.city !== loaded.city ||
    now.latitude !== loaded.latitude ||
    now.longitude !== loaded.longitude
  ) {
    out.address = now.address;
    out.city = now.city;
    out.latitude = now.latitude;
    out.longitude = now.longitude;
  }
  return out;
}

/** El formulario recién abierto y sin perfil: nada cargado todavía. */
const SIN_CARGAR: CompanyFields = {
  name: "",
  logo_url: null,
  cover_photo_url: null,
  address: null,
  city: null,
  latitude: null,
  longitude: null,
};

const FORM_ID = "form-perfil-comercio";

export default function CompanyProfileForm({
  encabezado = null,
}: {
  /** ADR-0033: desde `lg`, el lugar del encabezado de la pantalla donde va
   *  «Guardar cambios» (con el aviso de error o de «guardado»). Sin él, o en el
   *  celular y la tablet, el botón va al pie del formulario. */
  encabezado?: HTMLElement | null;
}) {
  const { token } = useAuth();
  const compu = useEsCompu();
  const [exists, setExists] = useState(false);
  const [name, setName] = useState("");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  // El mapa (ADR-0006) es el método principal de ubicación; el selector
  // manual por provincia/localidad queda como fallback (geocoder caído, o el
  // comercio prefiere cargar a mano).
  const [loadedFields, setLoadedFields] = useState<CompanyFields | null>(null);
  const [useManualPicker, setUseManualPicker] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  // Mientras el logo o la foto del local suben, guardar mandaría el perfil sin
  // la imagen (y diría «Perfil guardado»): se espera a que terminen.
  const [subiendoLogo, setSubiendoLogo] = useState(false);
  const [subiendoPortada, setSubiendoPortada] = useState(false);
  const subiendoImagen = subiendoLogo || subiendoPortada;

  // Llena el formulario y lo «cargado» con lo que tiene el servidor: al abrir y
  // después de guardar, así la pantalla muestra lo que quedó y el próximo
  // guardado compara contra esa verdad.
  const applyProfile = useCallback((p: CompanyProfile) => {
    setName(p.name);
    setLogoUrl(p.logo_url ?? null);
    setCoverUrl(p.cover_photo_url ?? null);
    setAddress(p.address ?? "");
    setCity(p.city ?? "");
    setLatitude(p.latitude ?? null);
    setLongitude(p.longitude ?? null);
    setLoadedFields(fieldsOf(p));
  }, []);

  const load = useCallback(() => {
    if (!token) return;
    setLoading(true);
    setLoadError(null);
    api
      .get<CompanyProfile>("/companies/me/profile", token)
      .then((p) => {
        setExists(true);
        applyProfile(p);
      })
      .catch((err) => {
        // Sólo un 404 real significa "todavía no hay perfil". Cualquier otro
        // error (red, 5xx) NO puede interpretarse como eso: si lo hiciéramos,
        // el próximo submit haría POST y pisaría un perfil existente.
        if (isNotFound(err)) {
          setExists(false);
        } else {
          setLoadError(getErrorMessage(err, "No pudimos cargar tu perfil"));
        }
      })
      .finally(() => setLoading(false));
  }, [token, applyProfile]);

  useEffect(() => {
    load();
  }, [load]);

  // Rubro, descripción, capacidad y horarios no se editan acá y no se mandan:
  // el backend trata lo que no vino como «no tocar» (actualización parcial).
  const current: CompanyFields = {
    name,
    logo_url: logoUrl ?? null,
    cover_photo_url: coverUrl,
    address: address || null,
    city: city || null,
    latitude,
    longitude,
  };
  // «Perfil guardado» vale mientras lo que se ve es lo que se guardó: con el
  // primer cambio se va (antes quedaba puesto sobre datos sin guardar).
  const guardadoALaVista =
    saved && loadedFields !== null && Object.keys(changedCompanyFields(current, loadedFields)).length === 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // Enter en «Nombre del comercio» manda el formulario sin pasar por el botón.
    if (subiendoImagen) return;
    setError(null);
    setSaved(false);
    setSubmitting(true);
    try {
      if (exists) {
        applyProfile(
          await saveCompanyProfilePart(
            token,
            loadedFields ? changedCompanyFields(current, loadedFields) : current
          )
        );
      } else {
        // Todavía no hay perfil: no hay nada que preservar.
        try {
          applyProfile(await api.post<CompanyProfile>("/companies/me/profile", current, token));
        } catch (err) {
          // 409: el perfil se creó mientras este formulario estaba abierto
          // (otra pestaña, la bienvenida, o un primer toque cuya respuesta se
          // perdió). Se sigue como una edición y va sólo lo que la persona
          // cargó acá: lo que dejó vacío no borra lo que ya está guardado.
          if (!(err instanceof ApiError && err.status === 409)) throw err;
          applyProfile(
            await saveCompanyProfilePart(token, changedCompanyFields(current, SIN_CARGAR))
          );
        }
      }
      setExists(true);
      setSaved(true);
    } catch (err) {
      setError(getErrorMessage(err, "No se pudo guardar el perfil"));
    } finally {
      setSubmitting(false);
    }
  }

  // ADR-0033: al terminar de guardar (con error o con «Perfil guardado») el aviso vive en el
  // encabezado; si la página está desplazada, se lo trae a la vista. Sólo en la compu.
  useEffect(() => {
    if (compu && encabezado && (saved || error)) encabezado.scrollIntoView({ block: "nearest" });
  }, [compu, encabezado, saved, error]);

  if (loading) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-20 w-20 rounded-xl" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (loadError) {
    return <ErrorBanner message={loadError} onRetry={load} />;
  }

  // El aviso y el botón de guardar: al pie del formulario, o (ADR-0033, desde
  // `lg`) en el encabezado de la pantalla. El mismo botón, el mismo manejador.
  const alEncabezado = compu && encabezado;
  const guardar = (
    <>
      {error && (
        <p role="alert" className="aviso-guardar-compu break-words text-sm text-danger-text">
          {error}
        </p>
      )}
      {guardadoALaVista && (
        <p className="aviso-guardar-compu text-sm font-medium text-success-text">Perfil guardado</p>
      )}
      {subiendoImagen && (
        <p role="status" className="aviso-guardar-compu text-sm font-medium text-ink-soft">
          Esperá a que termine de subir la imagen.
        </p>
      )}
      <Button
        type="submit"
        form={FORM_ID}
        loading={submitting}
        textoCargando="Guardando…"
        disabled={submitting || subiendoImagen}
        className={alEncabezado ? "boton-compu boton-compu-ambar" : undefined}
      >
        {exists ? "Guardar cambios" : "Crear perfil"}
      </Button>
    </>
  );

  return (
    // ADR-0033 (2026-12-08, maqueta `compu-tarjetas/editar-perfil-comercio.html`):
    // desde `lg`, a la izquierda (5 columnas) «Nombre del comercio» con el logo y
    // «Foto del local», y a la derecha (7) la ubicación con el mapa. El orden del
    // DOM es el del celular.
    <form
      id={FORM_ID}
      onSubmit={handleSubmit}
      className="flex flex-col gap-5 lg:grid lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:gap-5"
    >
      <div className="perfil-nombre-compu flex flex-col gap-5 tarjeta-compu lg:col-span-5 lg:col-start-1 lg:row-start-1">
        <ImageUpload
          value={logoUrl}
          onChange={setLogoUrl}
          onUploadingChange={setSubiendoLogo}
          fallbackLabel={name || "C"}
          shape="square"
        />

        <TextField
          label="Nombre del comercio"
          value={name}
          onChange={setName}
          required
          maxLength={LIMITES.nombreComercio}
        />
      </div>
      <div className="tarjeta-compu flex flex-col lg:col-span-5 lg:col-start-1 lg:row-start-2">
        <CoverPhotoUpload value={coverUrl} onChange={setCoverUrl} onUploadingChange={setSubiendoPortada} />
      </div>
      <div className="perfil-ubicacion-compu tarjeta-compu lg:col-span-7 lg:col-start-6 lg:row-span-2 lg:row-start-1">
        {/* No es un `<label>`: no hay un único control al que asociar (el
            selector de ubicación de abajo es un widget compuesto, mapa o
            cascada de provincia/localidad — jsx-a11y/label-has-associated-
            control, TECH_DEBT.md F4). */}
        <p className="tarjeta-compu-titulo text-sm font-semibold text-ink">Ubicación del comercio</p>
        <div className="mt-2">
          {useManualPicker ? (
            <div className="flex flex-col gap-2">
              <LocationPicker
                initialCity={city}
                onSelect={(loc: LocationSelection) => {
                  setCity(loc.city);
                  setLatitude(loc.latitude);
                  setLongitude(loc.longitude);
                }}
              />
              <button
                type="button"
                onClick={() => setUseManualPicker(false)}
                className="w-fit text-xs font-medium text-ink-mute underline decoration-line underline-offset-2 hover:text-ink-soft"
              >
                Volver a buscar en el mapa
              </button>
            </div>
          ) : (
            <MapAddressPicker
              initial={{ address, city, latitude: latitude ?? undefined, longitude: longitude ?? undefined }}
              onChange={(loc: MapAddressSelection) => {
                setAddress(loc.address);
                setCity(loc.city);
                setLatitude(loc.latitude);
                setLongitude(loc.longitude);
              }}
              onFallback={() => setUseManualPicker(true)}
            />
          )}
        </div>
        {city && (
          <p className="mt-2 text-sm font-medium text-ink/70">
            Ubicación: <span className="text-primary-text">{city}</span>
          </p>
        )}
      </div>

      {alEncabezado ? (
        createPortal(guardar, encabezado)
      ) : (
        <div className="flex flex-col gap-5">{guardar}</div>
      )}
    </form>
  );
}
