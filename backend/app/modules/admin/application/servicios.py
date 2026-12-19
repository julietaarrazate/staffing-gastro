"""Caso de uso de la pantalla «Servicios» del panel de admin."""

from abc import ABC, abstractmethod
from dataclasses import dataclass, replace
from datetime import date
from uuid import UUID, uuid4

from app.modules.admin.domain.servicios import (
    CATALOGO,
    MAX_VENCIMIENTOS,
    Medicion,
    Semaforo,
    Servicio,
    Vencimiento,
    dias_que_faltan,
    peor,
    semaforo_de_uso,
    semaforo_de_vencimiento,
)


class VencimientoNoEncontradoError(Exception):
    pass


class DemasiadosVencimientosError(Exception):
    pass


class ServiceUsageReader(ABC):
    """Puerto: el uso de los servicios que el backend sabe leer."""

    @abstractmethod
    async def read(self) -> list[Medicion]:
        """Una medición por cupo. Un servicio que no se pudo leer no viene."""


class ExpirationRepository(ABC):
    @abstractmethod
    async def list(self) -> list[Vencimiento]:
        """Todos, el que vence antes primero."""

    @abstractmethod
    async def get(self, vencimiento_id: UUID) -> Vencimiento | None: ...

    @abstractmethod
    async def count(self) -> int: ...

    @abstractmethod
    async def add(self, vencimiento: Vencimiento) -> None: ...

    @abstractmethod
    async def update(self, vencimiento: Vencimiento) -> None: ...

    @abstractmethod
    async def delete(self, vencimiento_id: UUID) -> None: ...


@dataclass(frozen=True)
class MedicionVista:
    nombre: str
    porcentaje: float
    detalle: str
    al_tope: str
    semaforo: Semaforo


@dataclass(frozen=True)
class ServicioVista:
    servicio: Servicio
    semaforo: Semaforo
    mediciones: list[MedicionVista]


@dataclass(frozen=True)
class VencimientoVista:
    vencimiento: Vencimiento
    dias: int
    semaforo: Semaforo


@dataclass(frozen=True)
class ResumenServicios:
    servicios: list[ServicioVista]
    vencimientos: list[VencimientoVista]


class ServiciosService:
    def __init__(
        self,
        usage: ServiceUsageReader,
        expirations: ExpirationRepository,
        *,
        aviso: int,
        critico: int,
    ) -> None:
        self._usage = usage
        self._expirations = expirations
        self._aviso = aviso
        self._critico = critico

    async def resumen(self, hoy: date) -> ResumenServicios:
        mediciones = await self._usage.read()
        servicios: list[ServicioVista] = []
        for servicio in CATALOGO:
            if not servicio.medido:
                servicios.append(ServicioVista(servicio, "a_mano", []))
                continue
            vistas = [
                MedicionVista(
                    nombre=m.nombre,
                    porcentaje=m.porcentaje,
                    detalle=m.detalle,
                    al_tope=m.al_tope,
                    semaforo=semaforo_de_uso(m.porcentaje, self._aviso, self._critico),
                )
                for m in mediciones
                if m.servicio == servicio.clave
            ]
            servicios.append(ServicioVista(servicio, peor([v.semaforo for v in vistas]), vistas))
        return ResumenServicios(
            servicios=servicios,
            vencimientos=[self._vista(v, hoy) for v in await self._expirations.list()],
        )

    async def cargar(
        self, *, servicio: str, concepto: str, vence: date, nota: str | None, hoy: date
    ) -> VencimientoVista:
        if await self._expirations.count() >= MAX_VENCIMIENTOS:
            raise DemasiadosVencimientosError
        vencimiento = Vencimiento(
            id=uuid4(), servicio=servicio, concepto=concepto, vence=vence, nota=nota or None
        )
        await self._expirations.add(vencimiento)
        return self._vista(vencimiento, hoy)

    async def editar(
        self,
        vencimiento_id: UUID,
        *,
        servicio: str,
        concepto: str,
        vence: date,
        nota: str | None,
        hoy: date,
    ) -> VencimientoVista:
        actual = await self._expirations.get(vencimiento_id)
        if actual is None:
            raise VencimientoNoEncontradoError
        nuevo = replace(
            actual, servicio=servicio, concepto=concepto, vence=vence, nota=nota or None
        )
        await self._expirations.update(nuevo)
        return self._vista(nuevo, hoy)

    async def borrar(self, vencimiento_id: UUID) -> None:
        if await self._expirations.get(vencimiento_id) is None:
            raise VencimientoNoEncontradoError
        await self._expirations.delete(vencimiento_id)

    @staticmethod
    def _vista(vencimiento: Vencimiento, hoy: date) -> VencimientoVista:
        return VencimientoVista(
            vencimiento,
            dias_que_faltan(vencimiento.vence, hoy),
            semaforo_de_vencimiento(vencimiento.vence, hoy),
        )
