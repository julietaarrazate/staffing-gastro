import { ErrorBanner, Skeleton } from "@/components/ui";

/** Lo que devuelve `useHistorialDelPanel`. */
export interface Historial {
  falta: boolean;
  error: string | null;
  reintentar: () => void;
}

/**
 * Debajo de los turnos de una semana de antes, mientras llegan los que faltan:
 * filas en espera o, si no se pudo, el error con «Reintentar». Lo usan el Panel
 * del celular y el de la compu.
 */
export default function HistorialEnCamino({ historial }: { historial: Historial }) {
  if (!historial.falta) return null;
  if (historial.error) return <ErrorBanner message={historial.error} onRetry={historial.reintentar} />;
  return (
    <div role="status" aria-busy="true" data-testid="historial-en-camino" className="mt-6 flex flex-col gap-3">
      <span className="sr-only">Trayendo los turnos de esas fechas…</span>
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-20 w-full" />
    </div>
  );
}
