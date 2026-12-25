"""Validación de URLs que carga el usuario (fotos, CV, documentos).

El frontend las muestra como enlaces (`<a href>`) o imágenes. Un texto libre
permitía guardar `javascript:…`, `data:…` o un `http://` cualquiera, y quien
abría "Ver CV" o la evidencia en la cola del admin iba a parar ahí
(auditoría de seguridad del 2026-10-14). Sólo se aceptan URLs `https://`
absolutas, con host.
"""

import re
from typing import Annotated
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import AfterValidator, Field

from app.core.cloudinary import FOLDERS, is_image_upload_of, parse_cloudinary_url
from app.core.config import settings


def _https_only(value: str) -> str:
    parts = urlsplit(value.strip())
    if parts.scheme != "https" or not parts.netloc:
        raise ValueError("La dirección tiene que empezar con https://")
    return value.strip()


HttpsUrl = Annotated[str, Field(max_length=512), AfterValidator(_https_only)]
"""URL `https://` de hasta 512 caracteres (el largo de las columnas)."""


_EXTENSIONES_DE_IMAGEN = "jpg|jpeg|png|webp|heic|heif"
_CARPETAS_DE_IMAGEN = "|".join(
    re.escape(FOLDERS[clave]) for clave in ("profile", "cover")
)
MENSAJE_IMAGEN_NO_ACEPTADA = "No pudimos guardar esa imagen. Subila de nuevo."


def es_imagen_de_nuestra_cuenta(value: str) -> bool:
    """Foto, logo o portada: sólo un archivo que subió la app con firma a
    nuestra cuenta de Cloudinary, con la forma exacta que devuelve su
    `secure_url`:

        https://res.cloudinary.com/<cloud>/image/upload[/v<n>]/<carpeta>/<nombre>.<ext>

    con `<carpeta>` la de perfiles o la de portadas. NINGUNA transformación
    entre `upload/` y la carpeta (así no hay `fetch`, `l_fetch` ni `u_fetch`
    para traer contenido de otro sitio), nada de `..`, `%`, `?`, `#`, `\\`,
    `//`, espacios ni caracteres de control. Sin `cloudinary_cloud_name`
    (tests, desarrollo) alcanza con que sea `https`. Se aplica al CAMBIAR el
    valor (ver los servicios de perfil), no a lo que ya estaba guardado."""
    try:
        limpio = _https_only(value)
    except ValueError:
        return False
    cloud = settings.cloudinary_cloud_name
    if not cloud:
        # Sin nube configurada no hay subida posible: en producción se
        # rechaza (falla cerrado); en tests y desarrollo alcanza con https.
        return not settings.is_production
    if limpio != value:  # espacios o saltos de línea en las puntas
        return False
    patron = (
        rf"https://res\.cloudinary\.com/{re.escape(cloud)}/image/upload/"
        rf"(?:v[0-9]+/)?(?:{_CARPETAS_DE_IMAGEN})/"
        rf"[A-Za-z0-9_-]+\.(?:{_EXTENSIONES_DE_IMAGEN})"
    )
    return re.fullmatch(patron, limpio, flags=re.ASCII) is not None


def es_imagen_subida_por(value: str, user_id: UUID) -> bool:
    """Una imagen de nuestra cuenta de Cloudinary que subió esta persona o este
    comercio: el nombre lleva su marca (`is_image_upload_of`). La dirección de
    una imagen publicada la ve cualquiera, y es de quien la subió: nadie más
    la puede poner en su perfil. Sin nube configurada (tests, desarrollo) no
    hay nombres que mirar."""
    if not es_imagen_de_nuestra_cuenta(value):
        return False
    if not settings.cloudinary_cloud_name:
        return True
    parsed = parse_cloudinary_url(value)
    return parsed is not None and is_image_upload_of(parsed.public_id, user_id)


def imagen_cambiada_es_aceptable(nueva: str | None, actual: str | None, user_id: UUID) -> bool:
    """`None` (sacar la imagen) y el mismo valor que ya estaba guardado pasan
    sin mirar; cualquier valor nuevo lo tiene que haber subido esta cuenta."""
    return not nueva or nueva == actual or es_imagen_subida_por(nueva, user_id)
