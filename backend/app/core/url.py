"""Validación de URLs que carga el usuario (fotos, CV, documentos).

El frontend las muestra como enlaces (`<a href>`) o imágenes. Un texto libre
permitía guardar `javascript:…`, `data:…` o un `http://` cualquiera, y quien
abría "Ver CV" o la evidencia en la cola del admin iba a parar ahí
(auditoría de seguridad del 2026-10-14). Sólo se aceptan URLs `https://`
absolutas, con host.
"""

from typing import Annotated
from urllib.parse import urlsplit

from pydantic import AfterValidator, Field

from app.core.config import settings


def _https_only(value: str) -> str:
    parts = urlsplit(value.strip())
    if parts.scheme != "https" or not parts.netloc:
        raise ValueError("La dirección tiene que empezar con https://")
    return value.strip()


HttpsUrl = Annotated[str, Field(max_length=512), AfterValidator(_https_only)]
"""URL `https://` de hasta 512 caracteres (el largo de las columnas)."""


_CLOUDINARY_HOST = "res.cloudinary.com"


def _imagen_de_nuestra_cuenta(value: str) -> str:
    """Foto, logo o portada: sólo archivos de la cuenta propia de Cloudinary
    (`https://res.cloudinary.com/<cloud>/…`), que es donde sube la app con
    firma. Sin `cloudinary_cloud_name` (tests, desarrollo) rige sólo `https`.
    Se valida al escribir; lo ya guardado no se toca."""
    limpio = _https_only(value)
    cloud = settings.cloudinary_cloud_name
    if not cloud:
        return limpio
    if "\\" in limpio or any(c.isspace() or ord(c) < 32 for c in limpio):
        raise ValueError("La imagen tiene que estar subida desde la app")
    partes = urlsplit(limpio)
    try:
        puerto = partes.port
    except ValueError:
        puerto = -1
    # `hostname` pasa a minúsculas y `netloc` conserva usuario, clave y puerto:
    # se exige que sea exactamente el host (sin punto final, `@` ni `:`).
    if (
        partes.netloc != _CLOUDINARY_HOST
        or partes.hostname != _CLOUDINARY_HOST
        or puerto is not None
        or partes.username is not None
        or partes.password is not None
    ):
        raise ValueError("La imagen tiene que estar subida desde la app")
    if not (partes.path + "/").startswith(f"/{cloud}/"):
        raise ValueError("La imagen tiene que estar subida desde la app")
    return limpio


ImagenCloudinaryUrl = Annotated[
    str, Field(max_length=512), AfterValidator(_imagen_de_nuestra_cuenta)
]
"""URL de una imagen de nuestra cuenta de Cloudinary (foto, logo, portada)."""
