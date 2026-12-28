"use client";

import { useEffect, useState } from "react";
import { ApiError, api } from "@/lib/api";
import type { CompanyProfile } from "@/lib/types";

/**
 * El local del comercio como zona de publicación. Lo usan el asistente de
 * turno (`/shifts/new`) y el formulario de evento (`/shifts/new-event`): los
 * dos arrancan en el local y dejan cambiarlo, para no pedir la zona en cada
 * publicación (auditoría de interfaz 2026-10-11, U04/B03).
 */
export type CompanyPlace = {
  label: string;
  /** La dirección escrita del local, si la tiene (`label` cae a la ciudad o al nombre). */
  address: string | null;
  city: string;
  latitude: number;
  longitude: number;
};

/** `null` si el local todavía no tiene coordenadas: sin ellas no hay zona. */
export function companyPlaceFromProfile(
  company: Pick<CompanyProfile, "name" | "address" | "city" | "latitude" | "longitude">
): CompanyPlace | null {
  if (company.latitude == null || company.longitude == null) return null;
  return {
    label: company.address || company.city || company.name,
    address: company.address?.trim() || null,
    city: company.city ?? "",
    latitude: company.latitude,
    longitude: company.longitude,
  };
}

/**
 * Lee el perfil del comercio una vez por sesión de pantalla. `loaded` pasa a
 * true cuando terminó el pedido (con o sin local): sirve para no mostrar el
 * pedido de elegir zona mientras todavía se está buscando el local. Sin perfil
 * o sin red, `place` queda en `null` y `error` en true: el asistente y el
 * evento lo tratan como «sin local» (el comercio elige la zona a mano), pero
 * `/search` muestra el error con `retry`, porque ahí «sin local» no busca.
 * `sinPerfil` separa los dos casos: el comercio todavía no creó su perfil (el
 * servidor contesta 404), que no se arregla reintentando sino creándolo.
 */
export function useCompanyPlace(token: string | null): {
  place: CompanyPlace | null;
  loaded: boolean;
  /** true si el pedido falló: «no sé dónde está el local», distinto de «no tiene». */
  error: boolean;
  /** true si falló porque el comercio todavía no creó su perfil (404). */
  sinPerfil: boolean;
  /** La dirección escrita del local cuando no tiene coordenadas («no la pudimos
   *  ubicar»), para no decirle que no la cargó. `null` si no hay dirección. */
  direccionSinUbicar: string | null;
  retry: () => void;
} {
  const [place, setPlace] = useState<CompanyPlace | null>(null);
  const [direccionSinUbicar, setDireccionSinUbicar] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [sinPerfil, setSinPerfil] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setError(false);
    setSinPerfil(false);
    setLoaded(false);
    api
      .get<CompanyProfile>("/companies/me/profile", token)
      .then((company) => {
        if (cancelled) return;
        const lugar = companyPlaceFromProfile(company);
        setPlace(lugar);
        setDireccionSinUbicar(lugar ? null : company.address?.trim() || null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(true);
        setSinPerfil(err instanceof ApiError && err.status === 404);
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token, attempt]);

  return { place, loaded, error, sinPerfil, direccionSinUbicar, retry: () => setAttempt((n) => n + 1) };
}
