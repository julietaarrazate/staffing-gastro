"use client";

// Cargar o editar un local (ADR-0063): la dirección con el pin (el mismo
// buscador del perfil) y un nombre corto. En un local nuevo el nombre aparece
// recién con la dirección elegida, ya propuesto con el barrio.

import dynamic from "next/dynamic";
import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { barrioDe, cambioElLugar, faltaParaGuardar, MAX_NOMBRE_LOCAL, type Local, type Lugar } from "@/lib/locales";
import LocationPicker from "@/components/LocationPicker";
import { Button, HojaDeCarga, Modal, TextField } from "@/components/ui";

// maplibre pesa: se carga recién cuando se abre la hoja.
const MapAddressPicker = dynamic(() => import("@/components/map/MapAddressPicker"), {
  ssr: false,
  loading: () => <div className="h-64 w-full animate-pulse rounded-[var(--radius-card)] bg-surface" />,
});

export default function HojaLocal({
  abierta,
  local,
  token,
  onCerrar,
  onGuardado,
  onBorrado,
  onDesactualizado,
}: {
  abierta: boolean;
  /** `null` = uno nuevo. */
  local: Local | null;
  token: string | null;
  onCerrar: () => void;
  onGuardado: (guardado: Local) => void;
  onBorrado: () => void;
  /** El local cambió o ya no está (409 o 404): hay que volver a pedir la lista. */
  onDesactualizado: (aviso: string) => void;
}) {
  const [nombre, setNombre] = useState<string | null>(local?.name ?? null);
  const [lugar, setLugar] = useState<Partial<Lugar>>(
    local ? { address: local.address, city: local.city, latitude: local.latitude, longitude: local.longitude } : {}
  );
  const [aMano, setAMano] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [borrando, setBorrando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nombreVisible = nombre ?? barrioDe(lugar.city ?? "");
  const falta = faltaParaGuardar(nombreVisible, lugar);
  const conPunto = lugar.latitude !== undefined && lugar.longitude !== undefined;
  const otroLugar = local !== null && falta === null && cambioElLugar(local, lugar as Lugar);

  function fallo(err: unknown, porDefecto: string) {
    const aviso = getErrorMessage(err, porDefecto);
    if (err instanceof ApiError && (err.status === 409 || err.status === 404)) onDesactualizado(aviso);
    else setError(aviso);
  }

  async function guardar() {
    if (falta !== null || guardando) return;
    setError(null);
    setGuardando(true);
    const cuerpo = {
      name: nombreVisible.trim(),
      address: lugar.address!.trim(),
      city: lugar.city!.trim(),
      latitude: lugar.latitude,
      longitude: lugar.longitude,
    };
    try {
      onGuardado(
        local
          ? await api.put<Local>(`/companies/me/locations/${local.id}`, cuerpo, token)
          : await api.post<Local>("/companies/me/locations", cuerpo, token)
      );
    } catch (err) {
      fallo(err, "No pudimos guardar el local");
    } finally {
      setGuardando(false);
    }
  }

  async function borrar() {
    if (!local || borrando) return;
    setError(null);
    setBorrando(true);
    try {
      await api.del(`/companies/me/locations/${local.id}`, undefined, token);
      onBorrado();
    } catch (err) {
      fallo(err, "No pudimos borrar el local");
    } finally {
      setBorrando(false);
      setConfirmando(false);
    }
  }

  const campoNombre = (
    <TextField
      label="Nombre del local"
      value={nombreVisible}
      onChange={setNombre}
      maxLength={MAX_NOMBRE_LOCAL}
      placeholder="Ej: Palermo"
    />
  );

  return (
    <>
      <HojaDeCarga
        abierta={abierta}
        // Mientras manda no se cierra: la respuesta es de este local.
        onCerrar={() => {
          if (!guardando) onCerrar();
        }}
        titulo={local ? "Editar local" : "Sumar un local"}
        onGuardar={() => void guardar()}
        ancha
        pie={
          <>
            {error && (
              <p role="alert" className="break-words text-sm font-medium text-danger-text">
                {error}
              </p>
            )}
            <Button
              type="submit"
              fullWidth
              loading={guardando}
              textoCargando="Guardando…"
              disabled={falta !== null}
              motivoApagado={falta}
            >
              Guardar
            </Button>
          </>
        }
      >
        {local?.status === "rechazado" && (
          <p className="rounded-xl bg-danger-tint px-4 py-3 text-sm font-medium text-danger-text">
            <span className="block break-words">{local.rejection_reason}</span>
            <span className="mt-1 block font-normal">Corregilo y guardá: lo volvemos a mirar.</span>
          </p>
        )}
        {local && campoNombre}
        {aMano ? (
          <div className="flex flex-col gap-3">
            <TextField
              label="Dirección"
              value={lugar.address ?? ""}
              onChange={(address) => setLugar((l) => ({ ...l, address }))}
              placeholder="Calle y altura"
            />
            <LocationPicker
              initialCity={lugar.city}
              onSelect={(l) => setLugar((antes) => ({ ...antes, ...l }))}
            />
            <button
              type="button"
              onClick={() => setAMano(false)}
              className="min-h-11 w-fit text-xs font-medium text-ink-soft underline underline-offset-2"
            >
              Volver a buscar en el mapa
            </button>
          </div>
        ) : (
          <MapAddressPicker initial={lugar} onChange={setLugar} onFallback={() => setAMano(true)} />
        )}
        {!local && conPunto && campoNombre}
        {otroLugar && local.status !== "rechazado" && (
          <p role="status" className="text-sm font-medium text-ink">
            Cambiaste la dirección: lo volvemos a validar.
          </p>
        )}
        {local &&
          (local.is_main ? (
            <p className="text-xs text-ink-soft">
              Es tu local principal: es la dirección de tu perfil y no se borra. Si te mudaste, cambiala.
            </p>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmando(true)}
              className="min-h-11 w-fit text-sm font-semibold text-danger-text underline underline-offset-2"
            >
              Borrar este local
            </button>
          ))}
      </HojaDeCarga>
      <Modal
        open={confirmando}
        // Mientras se borra no se cierra: si se abriera otro local, la
        // respuesta del borrado le cerraría esa hoja con lo que tuviera escrito.
        onClose={() => {
          if (!borrando) setConfirmando(false);
        }}
        title="¿Borrar este local?"
      >
        {/* El nombre va en el texto, que corta una palabra larga; el título no. */}
        <p className="break-words text-sm text-ink-soft">
          Vas a borrar «{local?.name}». Los turnos ya publicados quedan como están.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="surface" onClick={() => setConfirmando(false)} disabled={borrando}>
            Volver
          </Button>
          <Button variant="danger" loading={borrando} onClick={() => void borrar()}>
            Borrar local
          </Button>
        </div>
      </Modal>
    </>
  );
}
