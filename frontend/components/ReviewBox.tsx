"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ApiError, api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import { MyReview, Review, Shift } from "@/lib/types";
import { cuandoLaVe, plazoCerrado } from "@/lib/resenas";
import StarRating from "@/components/StarRating";
import { StarIcon } from "@/components/icons";
import { Button } from "@/components/ui";

/** `onMiNota`: la fila compacta del Panel en la compu (ADR-0033) muestra si ya
 *  calificaste («Tu calificación» y las estrellas) o falta («Calificar»).
 *
 *  `preguntarLlegada` (ADR-0047): el turno se completó sin llegada marcada, o
 *  la persona la marcó tarde (`minutosTarde`); el comercio puede responder
 *  «¿Llegó a horario?» junto con la reseña y su respuesta reemplaza al dato
 *  de la llegada. Es opcional: sin respuesta, un turno sin llegada no cuenta
 *  para la puntualidad y uno marcado tarde queda tarde.
 *
 *  `miResena`: la calificación que ya dejó quien mira, si la pantalla la trajo
 *  con el turno (`null`: todavía no calificó). Sin ella, se pide. Al calificar
 *  avisa `onCalificado`, para que quien tiene la lista la guarde.
 *
 *  `cierraEl`: hasta cuándo se puede calificar ese turno (`review_closes_at`).
 *  La reseña se le muestra a la otra parte cuando las dos calificaron o ese
 *  día; pasado el plazo, quien no calificó ya no puede. */
export default function ReviewBox({
  shiftId,
  cierraEl,
  miResena,
  onCalificado,
  onMiNota,
  preguntarLlegada = false,
  minutosTarde = null,
  onLlegadaRespondida,
}: {
  shiftId: string;
  cierraEl?: string | null;
  miResena?: MyReview | null;
  onCalificado?: (resena: MyReview) => void;
  onMiNota?: (nota: number | null) => void;
  preguntarLlegada?: boolean;
  minutosTarde?: number | null;
  onLlegadaRespondida?: (shift: Shift) => void;
}) {
  const { token, user } = useAuth();
  const [reviews, setReviews] = useState<Review[]>([]);
  const hayQuePedirla = miResena === undefined;
  const [loading, setLoading] = useState(hayQuePedirla);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<{ mensaje: string; delComentario: boolean } | null>(null);
  const idError = useId();
  const [submitting, setSubmitting] = useState(false);
  // «¿Llegó a horario?»: `null` = sin responder (no cuenta).
  const [llegoAHorario, setLlegoAHorario] = useState<boolean | null>(null);
  const [llegadaSinGuardar, setLlegadaSinGuardar] = useState(false);
  // Ya quedó respondida: se guardó recién, o el servidor dijo que el turno ya
  // no la pide (se respondió por otro lado).
  const [llegadaYaRespondida, setLlegadaYaRespondida] = useState(false);
  // Idempotencia (product/IDEMPOTENCIA_SPEC.md): una key por intento de
  // calificar. Se reusa mientras el pedido (rating+comment) sea el mismo
  // que el último intento (reintento manual tras un error de red); si el
  // trabajador cambia la calificación antes de reintentar, es un pedido
  // distinto y se genera una key nueva (si no, el backend respondería 422
  // "misma clave, pedido distinto").
  const lastAttemptRef = useRef<{ rating: number; comment: string; key: string } | null>(null);
  function idempotencyKeyForCurrentInput(): string {
    const last = lastAttemptRef.current;
    if (last && last.rating === rating && last.comment === comment) {
      return last.key;
    }
    const key = crypto.randomUUID();
    lastAttemptRef.current = { rating, comment, key };
    return key;
  }

  const load = useCallback(() => {
    if (!token || !hayQuePedirla) return;
    setLoading(true);
    setLoadError(null);
    api
      .get<Review[]>(`/reviews/shifts/${shiftId}`, token)
      .then(setReviews)
      .catch((err) => setLoadError(getErrorMessage(err, "No pudimos cargar las reseñas")))
      .finally(() => setLoading(false));
  }, [token, shiftId, hayQuePedirla]);

  useEffect(() => {
    load();
  }, [load]);

  const myReview = miResena ?? reviews.find((r) => r.reviewer_user_id === user?.id) ?? null;
  const miNota = !loading && !loadError && user ? (myReview?.rating ?? null) : undefined;
  useEffect(() => {
    if (miNota !== undefined) onMiNota?.(miNota);
  }, [miNota, onMiNota]);

  if (loading || !user) return null;

  // Distinguimos el error de red del estado vacío legítimo (antes cualquier
  // falla se enmascaraba como "todavía no hay reseñas").
  if (loadError) {
    return (
      <p className="text-sm text-danger-text">
        {loadError}{" "}
        <button
          type="button"
          onClick={load}
          className="font-semibold underline decoration-danger/40 underline-offset-2 hover:opacity-80"
        >
          Reintentar
        </button>
      </p>
    );
  }

  const preguntaLlegada = preguntarLlegada && (
    <fieldset className="mt-3" data-testid="pregunta-llegada">
      <legend className="text-xs font-semibold text-ink-soft">
        {minutosTarde != null
          ? `Marcó la llegada ${minutosTarde} min tarde. ¿Llegó a horario?`
          : "¿Llegó a horario?"}
      </legend>
      <div className="mt-1.5 flex flex-wrap gap-2">
        {([
          [true, "Sí"],
          [false, "No"],
        ] as const).map(([valor, rotulo]) => (
          <button
            key={rotulo}
            type="button"
            aria-pressed={llegoAHorario === valor}
            // Tocar la elegida la desmarca: la respuesta es opcional.
            onClick={() => setLlegoAHorario(llegoAHorario === valor ? null : valor)}
            className={`chip-suave chip-filtro${llegoAHorario === valor ? " chip-elegido" : ""}`}
          >
            {rotulo}
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-ink-soft">
        {minutosTarde != null
          ? "Si no respondés, queda como llegada tarde."
          : "Nadie marcó la llegada. Si no respondés, este turno no cuenta para su puntualidad."}
      </p>
    </fieldset>
  );

  const guardarRespuesta = (
    <div className="mt-2">
      <Button
        type="button"
        size="sm"
        variant="surface"
        className="boton-hondo"
        loading={submitting}
        textoCargando="Guardando…"
        disabled={llegoAHorario === null || submitting}
        onClick={async () => {
          setSubmitting(true);
          await guardarLlegada();
          setSubmitting(false);
        }}
      >
        Guardar respuesta
      </Button>
    </div>
  );

  if (myReview) {
    return (
      <div className="caja-resena rounded-xl bg-surface px-3 py-2.5">
        <p className="text-xs font-semibold text-ink-soft">Tu calificación</p>
        <div className="mt-1 flex items-center gap-2">
          <StarRating value={myReview.rating} size={16} />
        </div>
        {myReview.comment && (
          // Comentario de reseña ya escrito: contenido de lectura genuino
          // (como los mensajes de chat), seleccionable aunque la tarjeta que
          // lo envuelve (ShiftCard) sea `.no-select` (bug C0 #2 / fix 2).
          <p className="mt-1 select-text text-sm text-ink-soft">{myReview.comment}</p>
        )}
        {myReview.comment_hidden && (
          <p className="mt-1.5 text-xs text-ink-soft" data-testid="comentario-oculto">
            Ocultamos este comentario porque no cumple las reglas. La nota sigue contando.
          </p>
        )}
        {myReview.published_at === null && (
          <p className="mt-1.5 text-xs text-ink-soft" data-testid="resena-sin-publicar">
            Todavía no se publicó: la otra parte la ve {cuandoLaVe(myReview.window_closes_at ?? cierraEl)}.
          </p>
        )}
        {/* Si el turno ya no la pide, se había guardado y se perdió la respuesta. */}
        {llegadaSinGuardar && preguntarLlegada && (
          <p role="alert" className="mt-1.5 text-sm text-danger-text">
            Tu calificación quedó guardada, pero no pudimos guardar si llegó a horario.{" "}
            <button
              type="button"
              disabled={submitting}
              onClick={async () => {
                setSubmitting(true);
                await guardarLlegada();
                setSubmitting(false);
              }}
              className="font-semibold underline decoration-danger/40 underline-offset-2 hover:opacity-80"
            >
              Reintentar
            </button>
          </p>
        )}
        {/* Sin respuesta guardada (se cortó la conexión y se recargó, o no se
            contestó al calificar) se sigue pudiendo responder. */}
        {!llegadaSinGuardar && !llegadaYaRespondida && preguntaLlegada ? (
          <>
            {preguntaLlegada}
            {guardarRespuesta}
          </>
        ) : null}
      </div>
    );
  }

  if (plazoCerrado(cierraEl)) {
    const cerrado = (
      <p className="text-xs text-ink-soft" data-testid="plazo-para-calificar-cerrado">
        Quedó sin calificar: el plazo cierra a los 14 días de terminado el turno.
      </p>
    );
    if (!preguntarLlegada || llegadaYaRespondida) return cerrado;
    // La llegada no tiene plazo: sigue contando para la puntualidad de la
    // persona aunque el turno ya no se pueda calificar.
    return (
      <div className="caja-resena rounded-xl bg-surface px-3 py-3">
        {cerrado}
        {preguntaLlegada}
        {llegadaSinGuardar && (
          <p role="alert" className="mt-1.5 text-sm text-danger-text">
            No pudimos guardar si llegó a horario. Probá de nuevo.
          </p>
        )}
        {guardarRespuesta}
      </div>
    );
  }

  /** Se responde una sola vez y no se cambia: por eso va después de la reseña,
   *  que el servidor puede rechazar por el comentario. */
  async function guardarLlegada() {
    if (!preguntarLlegada || llegoAHorario === null || !token) return;
    try {
      const updated = await api.post<Shift>(
        `/shifts/${shiftId}/arrival-at-close`,
        { on_time: llegoAHorario },
        token
      );
      setLlegadaSinGuardar(false);
      setLlegadaYaRespondida(true);
      onLlegadaRespondida?.(updated);
    } catch (err) {
      // 400: el turno ya no la pide. Se cortó la conexión y sí había llegado,
      // o se respondió desde otro teléfono: no hay nada más que preguntar.
      const yaNoLaPide = err instanceof ApiError && err.status === 400;
      setLlegadaSinGuardar(!yaNoLaPide);
      if (yaNoLaPide) setLlegadaYaRespondida(true);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (rating === 0 || !token) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.post<Review>(
        `/reviews/shifts/${shiftId}`,
        { rating, comment: comment || null },
        token,
        undefined,
        idempotencyKeyForCurrentInput()
      );
      await guardarLlegada();
      setReviews((prev) => [...prev, created]);
      onCalificado?.(created);
    } catch (err) {
      setError({
        mensaje: getErrorMessage(err, "No se pudo enviar la calificación"),
        delComentario: err instanceof ApiError && Boolean(err.code?.startsWith("resena_")),
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} className="caja-resena rounded-xl bg-surface px-3 py-3">
      <p className="text-xs font-semibold text-ink-soft">Calificar este turno</p>
      <div className="mt-1.5">
        <StarRating value={rating} onChange={setRating} />
      </div>
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder="Comentario (opcional)"
        maxLength={1000}
        rows={2}
        aria-invalid={error?.delComentario || undefined}
        aria-describedby={error?.delComentario ? idError : undefined}
        className="mt-2 w-full rounded-lg border border-line px-2.5 py-1.5 text-sm"
      />
      {error?.delComentario && (
        <p id={idError} role="alert" className="mt-1 text-sm text-danger-text">
          {error.mensaje}
        </p>
      )}
      {preguntaLlegada}
      <p className="mt-2 text-xs text-ink-soft" data-testid="cuando-se-publica">
        La otra parte la ve {cuandoLaVe(cierraEl)}. Una vez enviada, no se puede cambiar ni borrar.
      </p>
      {error && !error.delComentario && (
        <p role="alert" className="mt-1 text-sm text-danger-text">
          {error.mensaje}
        </p>
      )}
      <div className="mt-2">
        {/* La acción de fila, no la principal de la pantalla: Mis turnos y el
            Panel ya tienen la suya. */}
        <Button
          type="submit"
          size="sm"
          variant="surface"
          className="boton-hondo"
          leftIcon={<StarIcon size={17} aria-hidden className="tono-estrella shrink-0" />}
          loading={submitting}
          textoCargando="Enviando…"
          disabled={rating === 0 || submitting}
        >
          Enviar calificación
        </Button>
      </div>
    </form>
  );
}
