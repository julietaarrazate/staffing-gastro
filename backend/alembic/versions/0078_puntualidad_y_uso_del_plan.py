"""puntualidad sin llegada marcada (ADR-0047) y uso del plan al completar (ADR-0048)

Columnas nuevas:

- `shifts.arrival_on_time_at_close`: lo que respondió el comercio a «¿Llegó a
  horario?» al cerrar un turno sin llegada marcada.
- `shifts.plan_usage_counted_at`: cuándo se sumó el turno al uso del plan (se
  cuenta una sola vez, al completarse con alguien que lo trabajó).
- `worker_profiles.punctuality_samples` y `punctuality_on_time`: cuántos
  turnos cuentan para la puntualidad y cuántos de ésos fueron a horario.

Recálculo, una vez y desde los turnos reales (`recalcular`, idempotente: se
puede volver a correr y da lo mismo). Una sola lectura de los turnos, las
escrituras de perfiles y suscripciones van en tanda (executemany) y la marca
de los turnos es un solo UPDATE:

1. Puntualidad: por cada persona, los turnos completados (`finalizado` o
   `pagado`) que trabajó y que cuentan con la regla nueva (llegada marcada por ella o por el
   comercio, o respondida al cerrar; no los del reemplazo que tomó un turno ya
   empezado). `punctuality_rate` = a horario / que cuentan. Sin ninguno que
   cuente queda en 1 si tiene turnos hechos (como antes, «sin llegadas tarde
   registradas», para ordenar candidatos) y en 0 si no; las pantallas no
   muestran el porcentaje hasta 3 turnos que cuenten.
2. Uso del plan: cada turno ya completado (`finalizado` o `pagado`) con alguien queda marcado como contado
   (con la hora aproximada de cierre: el cierre automático, la salida o el fin)
   y `turnos_usados_mes` pasa a ser cuántos de ésos cayeron en la ventana de
   uso vigente de cada suscripción. Hoy no se cobra: el número es informativo.

Revision ID: 0078
Revises: 0076 (dispositivo de cada sesión). Si entra después de la 0077
(invitar a un turno), cambiar `down_revision` a "0077".
"""

from collections.abc import Sequence
from datetime import datetime, timedelta, timezone

import sqlalchemy as sa

from alembic import op

revision: str = "0078"
down_revision: str | None = "0076"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# La misma tolerancia que `shift/domain/punctuality.py` (copiada a propósito:
# una migración no importa código de la app, que puede cambiar después).
TOLERANCIA = timedelta(minutes=5)


def _utc(dt: datetime | str | None) -> datetime | None:
    """Datetime sin zona, en UTC (SQLite devuelve texto o naive; Postgres, con
    zona)."""
    if dt is None:
        return None
    if isinstance(dt, str):
        dt = datetime.fromisoformat(dt)
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _cuenta(fila) -> bool | None:
    """Lo mismo que `punctuality_of`: True (a horario), False (tarde) o None
    (el turno no cuenta)."""
    start = _utc(fila.start_at)
    confirmed = _utc(fila.confirmed_at)
    if fila.reoffered_at is not None and confirmed is not None and confirmed > start:
        return None
    # La respuesta del comercio al cerrar manda sobre la llegada marcada.
    if fila.arrival_on_time_at_close is not None:
        return bool(fila.arrival_on_time_at_close)
    if fila.arrival_on_time is not None:
        return bool(fila.arrival_on_time)
    check_in = _utc(fila.check_in_at)
    if check_in is not None:
        return check_in - start <= TOLERANCIA
    return None


def recalcular(bind) -> None:
    """Recalcula puntualidad y uso del plan desde los turnos. Idempotente."""
    # 2a. Marca de uso: un solo UPDATE, con la hora aproximada del cierre.
    bind.execute(
        sa.text(
            "UPDATE shifts SET plan_usage_counted_at = "
            "COALESCE(auto_finished_at, check_out_at, end_at) "
            "WHERE status IN ('finalizado', 'pagado') AND worker_profile_id IS NOT NULL AND plan_usage_counted_at IS NULL"
        )
    )
    filas = bind.execute(
        sa.text(
            "SELECT company_id, worker_profile_id, start_at, confirmed_at, reoffered_at, "
            "check_in_at, arrival_on_time, arrival_on_time_at_close, plan_usage_counted_at "
            "FROM shifts WHERE status IN ('finalizado', 'pagado') AND worker_profile_id IS NOT NULL"
        )
    ).all()

    # 1. Puntualidad.
    por_persona: dict[object, list[int]] = {}
    for fila in filas:
        valor = _cuenta(fila)
        if valor is None:
            continue
        muestras = por_persona.setdefault(fila.worker_profile_id, [0, 0])
        muestras[0] += 1
        muestras[1] += 1 if valor else 0
    perfiles = bind.execute(sa.text("SELECT id, events_completed FROM worker_profiles")).all()
    cambios = []
    for perfil in perfiles:
        muestras, a_horario = por_persona.get(perfil.id, (0, 0))
        if muestras:
            tasa = a_horario / muestras
        else:
            tasa = 1.0 if (perfil.events_completed or 0) > 0 else 0.0
        cambios.append({"m": muestras, "a": a_horario, "t": tasa, "id": perfil.id})
    if cambios:
        bind.execute(
            sa.text(
                "UPDATE worker_profiles SET punctuality_samples = :m, "
                "punctuality_on_time = :a, punctuality_rate = :t WHERE id = :id"
            ),
            cambios,
        )

    # 2b. Uso del plan: cuántos cierres caen en la ventana vigente.
    cierres: dict[object, list[datetime]] = {}
    for fila in filas:
        cierres.setdefault(fila.company_id, []).append(_utc(fila.plan_usage_counted_at))
    suscripciones = bind.execute(
        sa.text("SELECT id, company_id, period_start, period_end FROM subscriptions")
    ).all()
    usos = []
    for sub in suscripciones:
        desde, hasta = _utc(sub.period_start), _utc(sub.period_end)
        usados = sum(1 for c in cierres.get(sub.company_id, []) if desde <= c < hasta)
        usos.append({"u": usados, "id": sub.id})
    if usos:
        bind.execute(
            sa.text("UPDATE subscriptions SET turnos_usados_mes = :u WHERE id = :id"),
            usos,
        )


def upgrade() -> None:
    op.add_column("shifts", sa.Column("arrival_on_time_at_close", sa.Boolean(), nullable=True))
    op.add_column(
        "shifts",
        sa.Column("plan_usage_counted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "worker_profiles",
        sa.Column("punctuality_samples", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "worker_profiles",
        sa.Column("punctuality_on_time", sa.Integer(), nullable=False, server_default="0"),
    )
    recalcular(op.get_bind())


def downgrade() -> None:
    op.drop_column("worker_profiles", "punctuality_on_time")
    op.drop_column("worker_profiles", "punctuality_samples")
    op.drop_column("shifts", "plan_usage_counted_at")
    op.drop_column("shifts", "arrival_on_time_at_close")
