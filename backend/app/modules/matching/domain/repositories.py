"""Puerto del repositorio de candidatos para el motor de matching."""

from abc import ABC, abstractmethod
from dataclasses import dataclass

from app.modules.matching.domain.entities import CandidateProfile
from app.modules.worker.domain.value_objects import WorkerSkill


@dataclass(frozen=True)
class NearArea:
    """Zona alrededor de un punto, para que la base descarte a quien está
    lejos antes de traerlo. Es un filtro grueso (una caja): quien la pide mide
    después la distancia exacta. `radius_km` ya trae el margen que haga falta."""

    latitude: float
    longitude: float
    radius_km: float

    # Lo que el comercio ve es la distancia a un punto desplazado (ADR-0014):
    # hasta ~0,6 km del real, redondeada a 0,1. Con este margen la caja nunca
    # corta a alguien que esa distancia pública hubiera dejado adentro.
    MARGIN_KM = 1.0

    @classmethod
    def around(
        cls, latitude: float | None, longitude: float | None, radius_km: float | None
    ) -> "NearArea | None":
        """La zona, o `None` si falta el punto o el radio (sin contra qué
        medir no se puede descartar a nadie en la base)."""
        if latitude is None or longitude is None or radius_km is None:
            return None
        return cls(latitude, longitude, radius_km + cls.MARGIN_KM)


@dataclass(frozen=True)
class PeopleGroup:
    """Personas disponibles que comparten zona y puestos: cuántas son y cuántas
    tienen los avisos prendidos en algún teléfono. `city` es el texto del
    perfil, sin normalizar."""

    city: str | None
    skills: tuple[str, ...]
    people: int
    with_push: int


class CandidateRepository(ABC):
    """Puerto de lectura de candidatos elegibles para un turno."""

    @abstractmethod
    async def list_available(
        self,
        skill: WorkerSkill | None = None,
        near: NearArea | None = None,
        arenero: bool | None = None,
        incluir_inactivas: bool = False,
        solo_en_vivo: bool = False,
    ) -> list[CandidateProfile]:
        """Lista trabajadores disponibles, opcionalmente filtrados por habilidad.

        Sólo quienes abrieron la app en los últimos 14 días (ADR-0059). Con
        `incluir_inactivas` vienen todos, y `CandidateProfile.activa` dice
        quién es quién: lo piden los avisos, que les siguen llegando.

        `arenero` (ADR-0049): `True` sólo cuentas de prueba, `False` sólo
        reales, `None` todas (la admin).

        Con `near`, sólo quienes pueden estar dentro de esa zona: los que
        tienen su ubicación (la del perfil o la de «Disponible ahora») dentro
        de la caja y los que no tienen ubicación en el perfil (a esos se los
        cuenta por ciudad, que decide quien llama). Nunca deja afuera a
        alguien que la regla de «cerca» hubiera aceptado.

        Con `solo_en_vivo`, sólo quienes tienen «Disponible ahora» prendido
        y vigente (`CandidateProfile.is_live_position`): lo pide el tablero de
        la administración, que no necesita traer a todos para quedarse con
        esos.

        Sólo cuentas con rol trabajador y activas: un perfil de trabajador
        colgado de un admin o de una cuenta suspendida no es candidato ni
        recibe avisos de turnos cerca."""

    @abstractmethod
    async def count_people(self, arenero: bool | None = None) -> list[PeopleGroup]:
        """Cuánta gente hay para avisarle, agrupada por zona y puestos. Las
        mismas personas que `list_available` sin filtros y con
        `incluir_inactivas`, contadas: entra también quien no abre la app hace
        rato, porque el aviso le sigue llegando."""
