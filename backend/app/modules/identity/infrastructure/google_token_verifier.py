"""Verificación de los ID tokens de Google («Continuar con Google»).

`GoogleLocalVerifier` (el que se usa): valida la firma del token acá, con las
claves públicas de Google guardadas en memoria (se renuevan solas). Un ingreso
no le cuesta ninguna llamada a Google, salvo cuando hay que traer las claves.

`GoogleTokenInfoVerifier` (el anterior, queda de respaldo): le pregunta a
Google por cada ingreso (`tokeninfo`). Google documenta ese endpoint como de
depuración y avisa que puede limitar o fallar; en una tanda grande de altas el
botón de Google, que es el camino más usado, dependía de eso (revisión previa
a la beta, 2026-12-16). Hoy sólo se usa si no se pudieron traer las claves.

`pyjwt` y `cryptography` ya eran dependencias (los tokens propios y el 2FA):
no se suma ningún paquete. Ver docs/reference/ACCESO_MODERNO.md.
"""

import asyncio
import logging

import httpx
import jwt
from jwt import PyJWKClient
from jwt.exceptions import PyJWKClientConnectionError

from app.core.config import Settings
from app.modules.identity.domain.exceptions import (
    GoogleAuthNotConfiguredError,
    GoogleTokenInvalidError,
)
from app.modules.identity.domain.google_verifier import GoogleIdentity, GoogleTokenVerifier

logger = logging.getLogger(__name__)

_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"


class GoogleTokenInfoVerifier(GoogleTokenVerifier):
    """Adaptador real: valida el ID token contra el endpoint tokeninfo de Google."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    async def verify(self, id_token: str) -> GoogleIdentity:
        if not self._settings.google_client_id:
            raise GoogleAuthNotConfiguredError()

        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                response = await client.get(_TOKENINFO_URL, params={"id_token": id_token})
        except Exception as exc:
            logger.warning("GoogleTokenInfoVerifier: no se pudo contactar a Google: %s", exc)
            raise GoogleTokenInvalidError() from exc

        if response.status_code != 200:
            # Google devuelve 400 con {"error_description": "..."} para
            # tokens inválidos/expirados/malformados.
            raise GoogleTokenInvalidError()

        info = response.json()

        # Audience: el token debe haber sido emitido para ESTA app, no para
        # cualquier cliente de Google — si no se chequea, cualquier ID token
        # válido de Google (de otra app) serviría para loguearse acá.
        if info.get("aud") != self._settings.google_client_id:
            raise GoogleTokenInvalidError()

        return _identity_from_claims(info)


def _identity_from_claims(info: dict) -> GoogleIdentity:
    email = (info.get("email") or "").strip().lower()
    if not email:
        raise GoogleTokenInvalidError()

    # `email_verified` viaja como string ("true"/"false") en algunas
    # respuestas del endpoint tokeninfo y como bool en otras (y en el token
    # mismo): se normaliza en vez de asumir un tipo.
    email_verified = str(info.get("email_verified", "")).lower() == "true"

    return GoogleIdentity(
        email=email,
        email_verified=email_verified,
        full_name=info.get("name") or email.split("@")[0],
    )


_GOOGLE_CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs"
_GOOGLE_ISSUERS = ("https://accounts.google.com", "accounts.google.com")
# Las claves de Google rotan cada varios días; una hora en memoria alcanza y
# una clave nueva (un `kid` desconocido) las vuelve a pedir en el momento.
_jwks = PyJWKClient(_GOOGLE_CERTS_URL, cache_keys=True, lifespan=3600, timeout=10)


class GoogleLocalVerifier(GoogleTokenVerifier):
    """Valida el ID token con las claves públicas de Google: firma, que sea
    para esta app (`aud`), que lo haya emitido Google (`iss`) y que no esté
    vencido. Si las claves no se pueden traer, pregunta a `tokeninfo`."""

    def __init__(
        self,
        settings: Settings,
        *,
        jwks: PyJWKClient | None = None,
        fallback: GoogleTokenVerifier | None = None,
    ) -> None:
        self._settings = settings
        self._jwks = jwks or _jwks
        self._fallback = fallback or GoogleTokenInfoVerifier(settings)

    async def verify(self, id_token: str) -> GoogleIdentity:
        if not self._settings.google_client_id:
            raise GoogleAuthNotConfiguredError()
        try:
            # Traer las claves es una llamada bloqueante (sólo cuando no
            # están en memoria): va en un hilo para no frenar al resto.
            key = await asyncio.to_thread(self._jwks.get_signing_key_from_jwt, id_token)
        except PyJWKClientConnectionError as exc:
            logger.warning("Google: no se pudieron traer las claves (%s); se usa tokeninfo", exc)
            return await self._fallback.verify(id_token)
        except jwt.PyJWTError as exc:
            # Token malformado o firmado con una clave que Google no publica.
            raise GoogleTokenInvalidError() from exc
        try:
            claims = jwt.decode(
                id_token,
                key.key,
                algorithms=["RS256"],
                audience=self._settings.google_client_id,
                issuer=_GOOGLE_ISSUERS,
                options={"require": ["exp", "iat", "aud", "iss"]},
                leeway=10,
            )
        except jwt.PyJWTError as exc:
            raise GoogleTokenInvalidError() from exc
        return _identity_from_claims(claims)
