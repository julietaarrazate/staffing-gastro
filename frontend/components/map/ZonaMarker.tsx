"use client";

import { memo } from "react";
import { Marker } from "@vis.gl/react-maplibre";
import { nombreDeZonaEnElMapa, type ZonaEnElMapa } from "@/lib/personas-cerca";

/**
 * La gente de una zona en el mapa de «Buscar personas» (ADR-0059): un círculo
 * con cuántas son y, debajo, el nombre de la zona. No es un pin de persona a
 * propósito: de esta gente se sabe qué zona eligió, no dónde está. El pin con
 * foto (`WorkerMarker`) queda para quien está «Disponible ahora».
 *
 * El círculo lleva la misma clase que el grupo de turnos (`.pin-grupo`): tecla
 * blanca con aro, sin tomate. Tocarlo acerca el mapa a la zona.
 */
function ZonaMarker({
  zona,
  delayMs = 0,
  onClick,
}: {
  zona: ZonaEnElMapa;
  delayMs?: number;
  /** Recibe la zona: un handler estable en el padre sirve para todas. */
  onClick: (zona: ZonaEnElMapa) => void;
}) {
  return (
    <Marker
      longitude={zona.longitude}
      latitude={zona.latitude}
      anchor="center"
      onClick={(e) => {
        e.originalEvent?.stopPropagation();
        onClick(zona);
      }}
    >
      {/* Fill `both`: mantiene scale(0) durante el delay (ver `ClusterMarker`). */}
      <div
        className="flex flex-col items-center gap-1 [animation:markerPop_0.45s_cubic-bezier(0.3,1.4,0.5,1)_both]"
        style={{ animationDelay: `${delayMs}ms` }}
      >
        <button
          type="button"
          data-testid="zona-en-el-mapa"
          aria-label={`${nombreDeZonaEnElMapa(zona)}, tocá para acercar`}
          onClick={(e) => {
            e.stopPropagation();
            onClick(zona);
          }}
          className="pin-grupo flex h-11 min-w-11 items-center justify-center rounded-full bg-card px-2 text-sm font-extrabold text-ink transition-transform active:scale-90"
        >
          {zona.personas}
        </button>
        {zona.nombre && (
          <span aria-hidden className="zona-nombre max-w-28 truncate rounded-full bg-card px-2 py-0.5 text-caption font-semibold text-ink">
            {zona.nombre}
          </span>
        )}
      </div>
    </Marker>
  );
}

export default memo(ZonaMarker);
