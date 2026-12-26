"""Caso de uso de la pantalla «Servicios» del panel de admin."""

from abc import ABC, abstractmethod
from dataclasses import dataclass, replace
from datetime import date
from decimal import Decimal
from uuid import UUID, uuid4

from app.modules.admin.domain.servicios import (
    CATALOGO,
    MAX_VENCIMIENTOS,
    Medicion,
    Moneda,
    Repeticion,
    Semaforo,
    Servicio,
    Vencimiento,
    dias_que_faltan,
    fechas_de,
    peor,
    proximo,
    semaforo_de_uso,
    semaforo_de_vencimiento,
    ventana_del_almanaque,
)


def _con_centavos(importe: Decimal | None) -> Decimal | None:
    """Con dos decimales, como lo guarda la base: lo que devuelve cargar o
    corregir es igual a lo que después se lee."""
    return None if importe is None else importe.quantize(Decimal("0.01"))


class _SinTocar:
    """Marca de «este dato no vino»: al corregir, se deja el guardado."""


SIN_TOCAR = _SinTocar()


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
        """Todos, por su primera fecha."""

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
    rotulo: str | None = None


@dataclass(frozen=True)
class ServicioVista:
    servicio: Servicio
    semaforo: Semaforo
    mediciones: list[MedicionVista]


@dataclass(frozen=True)
class VencimientoVista:
    vencimiento: Vencimiento
    # La próxima vez que vence (ver `proximo`); `dias` y `semaforo` van contra
    # esta fecha, no contra la primera.
    proximo: date
    dias: int
    semaforo: Semaforo
    # Cada día en que cae dentro del almanaque: la pantalla no calcula fechas.
    fechas: list[date]


@dataclass(frozen=True)
class ResumenServicios:
    servicios: list[ServicioVista]
    # El que vence antes, primero.
    vencimientos: list[VencimientoVista]
    almanaque_desde: date
    almanaque_hasta: date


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
                    rotulo=m.rotulo,
                    semaforo=semaforo_de_uso(m.porcentaje, self._aviso, self._critico),
                )
                for m in mediciones
                if m.servicio == servicio.clave
            ]
            servicios.append(ServicioVista(servicio, peor([v.semaforo for v in vistas]), vistas))
        desde, hasta = ventana_del_almanaque(hoy)
        vistas = [self._vista(v, hoy) for v in await self._expirations.list()]
        return ResumenServicios(
            servicios=servicios,
            # `sorted` es estable: a igual fecha queda el orden del repositorio.
            vencimientos=sorted(vistas, key=lambda v: v.proximo),
            almanaque_desde=desde,
            almanaque_hasta=hasta,
        )

    async def cargar(
        self,
        *,
        servicio: str,
        concepto: str,
        vence: date,
        nota: str | None,
        importe: Decimal | None = None,
        moneda: Moneda = "USD",
        repite: Repeticion = "no",
        hoy: date,
    ) -> VencimientoVista:
        if await self._expirations.count() >= MAX_VENCIMIENTOS:
            raise DemasiadosVencimientosError
        vencimiento = Vencimiento(
            id=uuid4(),
            servicio=servicio,
            concepto=concepto,
            vence=vence,
            nota=nota or None,
            importe=_con_centavos(importe),
            moneda=moneda,
            repite=repite,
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
        importe: Decimal | None | _SinTocar = SIN_TOCAR,
        moneda: Moneda | _SinTocar = SIN_TOCAR,
        repite: Repeticion | _SinTocar = SIN_TOCAR,
        hoy: date,
    ) -> VencimientoVista:
        """El importe, la moneda y la repetición que no vienen quedan como
        estaban: una pantalla abierta desde antes de que existieran (una
        pestaña sin actualizar) no los manda, y corregir una nota no puede
        borrar el importe ni hacer que algo mensual deje de avisar."""
        actual = await self._expirations.get(vencimiento_id)
        if actual is None:
            raise VencimientoNoEncontradoError
        nuevo = replace(
            actual, servicio=servicio, concepto=concepto, vence=vence, nota=nota or None
        )
        if not isinstance(importe, _SinTocar):
            nuevo = replace(nuevo, importe=_con_centavos(importe))
        if not isinstance(moneda, _SinTocar):
            nuevo = replace(nuevo, moneda=moneda)
        if not isinstance(repite, _SinTocar):
            nuevo = replace(nuevo, repite=repite)
        await self._expirations.update(nuevo)
        return self._vista(nuevo, hoy)

    async def borrar(self, vencimiento_id: UUID) -> None:
        if await self._expirations.get(vencimiento_id) is None:
            raise VencimientoNoEncontradoError
        await self._expirations.delete(vencimiento_id)

    @staticmethod
    def _vista(vencimiento: Vencimiento, hoy: date) -> VencimientoVista:
        cuando = proximo(vencimiento, hoy)
        return VencimientoVista(
            vencimiento,
            cuando,
            dias_que_faltan(cuando, hoy),
            semaforo_de_vencimiento(cuando, hoy, vencimiento.repite),
            fechas_de(vencimiento, *ventana_del_almanaque(hoy)),
        )
