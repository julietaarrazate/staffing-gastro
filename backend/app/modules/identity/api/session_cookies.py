"""Las cookies de la sesión (TECH_DEBT.md S1, ADR-0035).

Ninguno de los dos tokens toca el JavaScript de la página: el backend los
emite como cookies `HttpOnly` y el navegador las adjunta solo (el frontend
pide con `credentials: "include"`). Un script inyectado en la página no puede
leerlos ni llevárselos.

- `staffya_refresh` (30 días): sólo viaja a `/api/v1/auth` (renovar y salir).
- `staffya_access` (15 minutos): viaja a toda la API. Sola no autentica: el
  pedido tiene que traer además la marca de la app (`app/core/origin.py`).

`SameSite=Lax`: la app (`www.oido.com.ar`) y la API (`api.oido.com.ar`) son
el mismo sitio, así que el navegador las manda entre ellas y no las manda en
pedidos armados desde otro sitio. Hasta el ADR-0035 la de renovación iba con
`SameSite=None`, de cuando el frontend y el backend vivían en sitios
distintos. Una copia de la app servida desde otro dominio (una vista previa)
no puede ingresar contra esta API: es a propósito.
"""

from fastapi import Response

from app.core.config import settings

REFRESH_COOKIE_NAME = "staffya_refresh"
# Acotada al propio router de auth: el navegador no la manda en el resto de
# la API, sólo en /auth/refresh y /auth/logout.
REFRESH_COOKIE_PATH = "/api/v1/auth"
ACCESS_COOKIE_NAME = "staffya_access"
ACCESS_COOKIE_PATH = "/api/v1"
_SAMESITE = "lax"


def set_session_cookies(response: Response, *, access_token: str, refresh_token: str) -> None:
    """Deja en el navegador la sesión recién emitida (ingreso o renovación)."""
    # `Secure` sólo puede faltar fuera de producción, donde no hay HTTPS.
    secure = settings.is_production
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        max_age=settings.refresh_token_expire_days * 24 * 60 * 60,
        httponly=True,
        secure=secure,
        samesite=_SAMESITE,
        path=REFRESH_COOKIE_PATH,
    )
    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=access_token,
        # Dura lo que el token: vencida, el pedido sale sin ella, recibe 401 y
        # la app renueva.
        max_age=settings.access_token_expire_minutes * 60,
        httponly=True,
        secure=secure,
        samesite=_SAMESITE,
        path=ACCESS_COOKIE_PATH,
    )


def clear_session_cookies(response: Response) -> None:
    for name, path in (
        (REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH),
        (ACCESS_COOKIE_NAME, ACCESS_COOKIE_PATH),
    ):
        response.delete_cookie(
            key=name,
            path=path,
            secure=settings.is_production,
            httponly=True,
            samesite=_SAMESITE,
        )
