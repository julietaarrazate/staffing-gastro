"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { getErrorMessage, isNotFound } from "@/lib/errors";
import { formatReviewDate } from "@/lib/datetime";
import type { AdminReview } from "@/lib/types";
import { useTapGuard } from "@/lib/use-tap-guard";
import { Badge, Button, ErrorBanner, useToast } from "@/components/ui";
import { Estrellas } from "@/components/profile/ProfileParts";
import { SectionLabel } from "@/components/admin/AdminStats";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";

/** Cuántas se ven sin desplegar. */
const A_LA_VISTA = 3;
const PAGINA = 50;

/**
 * «Reseñas» en la ficha de una persona: las que recibió y las que dejó, las más
 * nuevas primero. Desde acá se oculta un comentario que no cumple las reglas, y
 * se puede volver a mostrar: por eso no pide confirmación. La nota no cambia.
 * Sin reseñas no se dibuja.
 */
export default function ResenasDePersona({ userId, token, compu }: { userId: string; token: string; compu: boolean }) {
  const [resenas, setResenas] = useState<AdminReview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hayMas, setHayMas] = useState(false);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [todas, setTodas] = useState(false);
  const [ocupada, setOcupada] = useState<string | null>(null);
  // El botón cambia de «Ocultar» a «Volver a mostrar» en el mismo lugar: un
  // doble toque lo ocultaba y lo volvía a mostrar.
  const tapGuard = useTapGuard();
  const toast = useToast();

  const pedir = useCallback(
    (desde: number) =>
      api.get<AdminReview[]>(`/admin/users/${userId}/reviews?limit=${PAGINA}&offset=${desde}`, token),
    [userId, token],
  );

  const cargar = useCallback(() => {
    setError(null);
    pedir(0)
      .then((pagina) => {
        setResenas(pagina);
        setHayMas(pagina.length === PAGINA);
      })
      .catch((err) => {
        if (isNotFound(err)) setResenas([]);
        else setError(getErrorMessage(err, "No pudimos cargar las reseñas"));
      });
  }, [pedir]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function verMas() {
    setCargandoMas(true);
    try {
      const pagina = await pedir(resenas?.length ?? 0);
      setResenas((antes) => {
        // Si entró una reseña nueva, la lista se corrió un lugar: la que ya estaba no se repite.
        const vistas = new Set((antes ?? []).map((r) => r.id));
        return [...(antes ?? []), ...pagina.filter((r) => !vistas.has(r.id))];
      });
      setHayMas(pagina.length === PAGINA);
    } catch (err) {
      toast(getErrorMessage(err, "No pudimos cargar más reseñas"), "error");
    } finally {
      setCargandoMas(false);
    }
  }

  function cambiar(resena: AdminReview) {
    const hidden = !resena.comment_hidden;
    void tapGuard.run(async () => {
      setOcupada(resena.id);
      try {
        await api.put(`/admin/reviews/${resena.id}/comment-visibility`, { hidden }, token);
        setResenas((antes) => antes?.map((r) => (r.id === resena.id ? { ...r, comment_hidden: hidden } : r)) ?? null);
        toast(hidden ? "Comentario oculto. La nota sigue contando." : "El comentario se ve de nuevo.", "success");
      } catch (err) {
        toast(getErrorMessage(err, "No se pudo cambiar el comentario"), "error");
      } finally {
        setOcupada(null);
      }
    });
  }

  if (!error && !resenas?.length) return null;

  const contenido = error ? (
    <ErrorBanner message={error} onRetry={cargar} />
  ) : (
    <>
      <ul className={compu ? "filas-compu" : "perfil-filas !mt-2"}>
        {(todas ? resenas! : resenas!.slice(0, A_LA_VISTA)).map((r) => (
          <li key={r.id} data-testid="resena-de-persona" className={compu ? "py-3" : "px-4 py-3"}>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-ink-soft">
              <Estrellas valor={r.rating} size={14} />
              <span className="min-w-0 break-words">
                {r.written_by_them ? "Dejada a " : "Recibida de "}
                {r.other_name ? (
                  <Link
                    href={`/admin/personas/${r.other_user_id}`}
                    className="font-semibold text-ink underline underline-offset-2"
                  >
                    {r.other_name}
                  </Link>
                ) : (
                  "una cuenta que ya no existe"
                )}
              </span>
              <span>{formatReviewDate(r.created_at)}</span>
              {r.comment_hidden && <Badge tone="neutral">Comentario oculto</Badge>}
              {r.published_at === null && <Badge tone="neutral">Sin publicar todavía</Badge>}
            </div>
            {r.comment && (
              <div className="mt-1.5 flex flex-col items-start gap-2.5">
                <p className={`max-w-[68ch] break-words text-sm ${r.comment_hidden ? "text-ink-soft" : "text-ink"}`}>
                  «{r.comment}»
                </p>
                <Button
                  size="sm"
                  variant="surface"
                  // En el celular la fila es blanca y el botón blanco no se distinguía del texto.
                  className={compu ? "" : "boton-quieto"}
                  disabled={tapGuard.locked}
                  loading={ocupada === r.id}
                  onClick={() => cambiar(r)}
                >
                  {r.comment_hidden ? "Volver a mostrar" : "Ocultar comentario"}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {resenas!.length > A_LA_VISTA && (
        <div className={`mt-2 flex flex-wrap items-center gap-x-5 ${compu ? "" : "px-1"}`}>
          {todas && hayMas && (
            <Button size="sm" variant="surface" loading={cargandoMas} onClick={verMas}>
              Ver más
            </Button>
          )}
          <button
            type="button"
            aria-expanded={todas}
            onClick={() => setTodas((v) => !v)}
            className={compu ? "enlace-compu" : "flex min-h-11 items-center text-sm font-semibold text-primary-text"}
          >
            {todas ? "Ver menos" : hayMas ? "Ver todas" : `Ver las ${resenas!.length}`}
          </button>
        </div>
      )}
    </>
  );

  return compu ? (
    <TarjetaAdmin titulo="Reseñas">{contenido}</TarjetaAdmin>
  ) : (
    <div className="mt-8">
      <SectionLabel>Reseñas</SectionLabel>
      {contenido}
    </div>
  );
}
