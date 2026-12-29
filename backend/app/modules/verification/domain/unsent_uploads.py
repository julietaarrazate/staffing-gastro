"""Lo que se subió y nadie envió (ADR-0021, actualización 2026-12-29).

Las fotos del DNI, la selfie y la constancia del comercio suben al elegir el
archivo, antes de «Enviar a revisión». Si la persona cambia la foto o cierra
la pantalla, ese archivo quedaba guardado para siempre sin que nada en la
base lo apuntara (auditoría antes de la beta, A6 y N2).

Desde ahora el servidor anota cada subida que firma (el nombre del archivo lo
elige él) y, pasado `UNSENT_UPLOAD_LIFETIME` sin que nadie la envíe, la manda
a la cola de borrado. Sólo se borra lo que esta misma base firmó: no se lista
el storage, así que correr contra otra base con las mismas claves no puede
borrar el documento de una verificación pendiente.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta

from app.modules.verification.domain.value_objects import EvidenceFile

# Cuánto vive una subida que nadie envió a revisión.
UNSENT_UPLOAD_LIFETIME = timedelta(hours=24)

# Deja de aceptarse un rato antes de borrarse: así un envío que entra justo
# sobre la hora nunca queda apuntando a un archivo que la pasada ya borró.
SUBMIT_MARGIN = timedelta(hours=1)


def upload_name(public_id: str) -> str:
    """El nombre que eligió el servidor al firmar, sin la carpeta (la
    respuesta de la subida lo trae con o sin ella, según la cuenta)."""
    return public_id.rsplit("/", 1)[-1]


@dataclass(frozen=True)
class PendingUpload:
    """Una subida firmada que todavía no forma parte de ningún envío."""

    name: str
    folder: str
    resource_type: str
    delivery_type: str
    signed_at: datetime

    @property
    def delete_at(self) -> datetime:
        return self.signed_at + UNSENT_UPLOAD_LIFETIME

    def can_still_be_sent(self, now: datetime) -> bool:
        return now < self.delete_at - SUBMIT_MARGIN

    def public_ids(self) -> tuple[str, str]:
        """Las dos formas en que el storage puede haberlo guardado."""
        return (f"{self.folder}/{self.name}", self.name)

    def files(self) -> list[EvidenceFile]:
        """Lo que hay que mandar a borrar: una entrada por cada forma. La que
        no exista contesta «no existe», que cuenta como borrada."""
        return [
            EvidenceFile(
                public_id=public_id,
                resource_type=self.resource_type,
                format="",
                delivery_type=self.delivery_type,
            )
            for public_id in self.public_ids()
        ]
