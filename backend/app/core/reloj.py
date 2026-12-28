"""Pedirle al reloj interno que mire ya, desde cualquier módulo.

El reloj (`shift/application/scheduler.py`) duerme hasta la próxima fecha que
conoce. Quien le deja una fecha nueva fuera del módulo de turnos (prender
«Disponible ahora», un archivo cuyo borrado falló o quedó sin intentar,
eliminar una cuenta) lo despierta por acá, sin importar ese módulo: `app/main.py` registra a quién
llamar, como con `set_gemini_threshold_listener`.
"""

from collections.abc import Callable

_despertador: Callable[[], None] | None = None


def set_despertador(despertador: Callable[[], None] | None) -> None:
    """Lo registra `app/main.py`: `core` no importa módulos de negocio."""
    global _despertador
    _despertador = despertador


def despertar_reloj() -> None:
    """Hay trabajo nuevo para el reloj. Sin reloj registrado no hace nada."""
    if _despertador is not None:
        _despertador()
