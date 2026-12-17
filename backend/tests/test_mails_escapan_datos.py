"""Ningún dato de una persona entra sin escapar al HTML de un mail.

El test descubre solo todas las funciones públicas `render_*` de
`email_templates`: una plantilla nueva queda cubierta sin tocar este archivo.
A cada parámetro de texto le pasa una carga con etiquetas y comillas (con una
marca propia, para saber cuál se escapó mal) y exige que no salga cruda."""

import inspect
import itertools
import types
import typing
from html import escape

import pytest

from app.modules.notification.domain import email_templates

_FUNCIONES = {
    nombre: fn
    for nombre, fn in inspect.getmembers(email_templates, inspect.isfunction)
    if nombre.startswith("render_") and fn.__module__ == email_templates.__name__
}


def _es_texto(anotacion) -> bool:
    if anotacion is str:
        return True
    if typing.get_origin(anotacion) in (typing.Union, types.UnionType):
        return str in typing.get_args(anotacion)
    return False


def _carga(indice: int, parametro: str) -> str:
    base = f'<b>x{indice}</b><a href="https://otro.example/{indice}">y</a>"\'<script>'
    # Los enlaces van dentro de un href: la carga intenta cerrar el atributo.
    if "link" in parametro:
        return f'https://www.oido.com.ar/a?x=1&y="{base}'
    return base


def _argumentos(fn, **fijos):
    argumentos, cargas = {}, {}
    for i, (nombre, p) in enumerate(inspect.signature(fn).parameters.items()):
        if nombre in fijos:
            argumentos[nombre] = fijos[nombre]
        elif _es_texto(p.annotation):
            cargas[nombre] = argumentos[nombre] = _carga(i, nombre)
        elif p.annotation is int:
            argumentos[nombre] = 2
        elif p.annotation is bool:
            argumentos[nombre] = p.default if p.default is not inspect.Parameter.empty else False
        else:  # pragma: no cover: una firma nueva obliga a decidir acá
            pytest.fail(f"{fn.__name__}: no sé armar el parámetro {nombre}: {p.annotation!r}")
    return argumentos, cargas


def _combinaciones_de_bool(fn):
    nombres = [n for n, p in inspect.signature(fn).parameters.items() if p.annotation is bool]
    for valores in itertools.product([False, True], repeat=len(nombres)):
        yield dict(zip(nombres, valores, strict=True))


def _como_html(resultado) -> str:
    return "\n".join(resultado) if isinstance(resultado, tuple) else resultado


def test_se_descubren_las_plantillas():
    assert len(_FUNCIONES) >= 8


@pytest.mark.parametrize("nombre", sorted(_FUNCIONES))
def test_la_plantilla_escapa_todo_texto_que_recibe(nombre):
    fn = _FUNCIONES[nombre]
    for fijos in _combinaciones_de_bool(fn):
        argumentos, cargas = _argumentos(fn, **fijos)
        html = _como_html(fn(**argumentos))
        for parametro, carga in cargas.items():
            assert carga not in html, f"{nombre}: «{parametro}» sale sin escapar ({fijos})"
        assert "<b>x" not in html, f"{nombre}: etiqueta de una carga sin escapar ({fijos})"
        assert '<a href="https://otro.example' not in html, f"{nombre}: enlace inyectado ({fijos})"
        assert "<script>" not in html, f"{nombre}: etiqueta <script> sin escapar ({fijos})"


def test_un_enlace_con_ampersand_sigue_siendo_valido():
    url = "https://www.oido.com.ar/reset?token=abc&next=%2Fhome"
    html = email_templates.render_confirm_email_html("Ana", url)
    # `&` va como `&amp;` dentro del atributo: es lo que el navegador entiende como `&`.
    assert f'href="{escape(url)}"' in html
    assert 'href="https://www.oido.com.ar/reset?token=abc&amp;next=%2Fhome"' in html


def test_la_inicial_del_nombre_tambien_se_escapa():
    html = email_templates.render_identity_verification_email_html(
        "<b>", "https://www.oido.com.ar/x"
    )
    assert ">&lt;</span>" in html
    assert "><</span>" not in html


def test_el_asunto_sale_en_una_sola_linea_sin_caracteres_de_control():
    from app.modules.notification.infrastructure.resend_email_sender import limpiar_asunto

    sucio = "Turno confirmado: Mozo en Bar\r\nBcc: otro@example.com\x00\x1b\tY\u2028Z"
    limpio = limpiar_asunto(sucio)
    assert limpio == "Turno confirmado: Mozo en Bar Bcc: otro@example.com Y Z"
    assert limpiar_asunto("Confirmá tu email en Oído") == "Confirmá tu email en Oído"
