"""Plantillas de los emails transaccionales.

Estas plantillas no tenían **ningún** test, y eso costó caro dos veces:

1. El rebrand al ámbar (#315–#325) las salteó por completo: los mails
   siguieron saliendo con el naranja viejo `#f97316` durante semanas. Un mail
   no está en pantalla cuando uno mira la app, así que nadie lo vio.
2. La tanda de "prolijizá los mails" (2026-08-26) dejó afuera el de recuperar
   contraseña, que siguió siendo un `<p>` pelado hasta que Julieta pidió un
   reset real el 2026-09-09 y le llegó justamente ése.

Los dos son el mismo tipo de error: algo que sólo se ve en una bandeja de
entrada. Por eso lo que se fija acá no es el diseño (que va a cambiar) sino
los invariantes que hacen que un mail sea de Oído y no de cualquiera.
"""

import re
from datetime import timedelta
from pathlib import Path

import pytest

from app.modules.identity.application.services import PASSWORD_RESET_TOKEN_TTL
from app.modules.notification.domain.email_templates import (
    _MARCA_URL,
    _NEGRO,
    _TOMATE,
    render_admin_alert_email_html,
    render_confirm_email_html,
    render_identity_verification_email_html,
    render_password_reset_email_html,
    render_google_claimed_account_email_html,
    render_shift_accepted_email_html,
    render_subscription_email_html,
    render_verification_decision_email_html,
    render_welcome_employer_email_html,
    render_welcome_worker_email_html,
)

_LINK = "https://oido.com.ar/restablecer?token=abc123"

# Naranja pre-rebrand y sus derivados. Ninguno existe ya en `globals.css`:
# si alguno reaparece en un mail, es que se copió de una plantilla vieja.
_COLORES_MUERTOS = ("#f97316", "#ffb27a", "#b23c08")


# Se parametriza por NOMBRE y se renderiza adentro del test, no por el HTML
# ya renderizado: pytest arma el id del caso con el valor del parámetro, así
# que pasar el HTML volcaba los 13 KB de cada mail en el id y una falla
# escupía 65 KB ilegibles.
_PLANTILLAS = {
    "bienvenida_trabajador": lambda: render_welcome_worker_email_html("Ana", _LINK),
    "bienvenida_comercio": lambda: render_welcome_employer_email_html("Bar Pepe", _LINK),
    "confirmar_email": lambda: render_confirm_email_html("Ana", _LINK),
    "verificar_identidad": lambda: render_identity_verification_email_html("Ana", _LINK),
    "recuperar_contraseña": lambda: render_password_reset_email_html("Ana", _LINK, 1),
    "turno_aceptado": lambda: render_shift_accepted_email_html(
        "Ana", "Mozo/a", "Bar Pepe", "sábado 26/09, de 20:00 a 02:00", _LINK
    ),
    "verificacion_aprobada": lambda: render_verification_decision_email_html(
        "Ana", approved=True, what="identidad", reason=None, link=_LINK
    ),
    "verificacion_rechazada": lambda: render_verification_decision_email_html(
        "Ana", approved=False, what="identidad", reason="DNI borroso", link=_LINK
    ),
    "entraron_con_google": lambda: render_google_claimed_account_email_html("Ana", _LINK),
    "aviso_del_plan": lambda: render_subscription_email_html(
        "Bar Pepe", title="Tu plan vence en 3 días", text="Renovalo para seguir publicando.", cta_label="Renovar", link=_LINK
    ),
    "aviso_a_la_administracion": lambda: render_admin_alert_email_html(
        title="Nueva consulta de soporte", message="Tema: Pagos. Abrila para contestar.", link=_LINK
    ),
}

todas = pytest.mark.parametrize("nombre", sorted(_PLANTILLAS))


@todas
def test_ningun_mail_usa_el_naranja_pre_rebrand(nombre: str):
    """El test que habría avisado en #315. El naranja viejo sólo puede llegar
    acá por copiar y pegar de una plantilla anterior."""
    html = _PLANTILLAS[nombre]()
    for muerto in _COLORES_MUERTOS:
        assert muerto not in html, f"{nombre} todavía usa el color pre-rebrand {muerto}"


@todas
def test_todo_mail_lleva_la_marca_y_el_link_pedido(nombre: str):
    """Lo que separa un mail de Oído de un `<p>` suelto: el botón tomate, el
    pie con la marca (una imagen: desde el 2026-12-14, el isotipo escrito a
    mano) y el link que el emisor pidió mandar."""
    html = _PLANTILLAS[nombre]()
    assert _TOMATE in html, f"{nombre} no lleva el tomate de marca en ningún lado"
    assert f'<img src="{_MARCA_URL}/logotipo-tinta.png"' in html, f"{nombre} no lleva el pie de marca (el logotipo)"
    assert _LINK in html, f"{nombre} perdió el link que le pasaron"


@todas
def test_todo_mail_es_un_documento_html_completo(nombre: str):
    """Un fragmento sin `<!doctype>` lo renderiza cada cliente como quiere —
    que es exactamente cómo se veía el de recuperar contraseña."""
    html = _PLANTILLAS[nombre]()
    assert html.lstrip().startswith("<!doctype html>"), f"{nombre} no es un documento"
    assert 'lang="es"' in html, f"{nombre} no declara idioma"


def test_el_vencimiento_del_mail_es_el_del_token_de_verdad():
    """El `<p>` anterior decía "vence en 1 hora" escrito a mano, sin ninguna
    relación con la constante que vence el token. Si mañana el TTL baja a 30
    minutos, el mail tiene que seguirlo — o le miente a la persona sobre
    cuánto tiempo tiene."""
    horas = int(PASSWORD_RESET_TOKEN_TTL.total_seconds() // 3600)
    html = render_password_reset_email_html("Ana", _LINK, horas)

    assert f"vence en {horas} hora" in html
    # Y la pluralización tiene que acompañar, no quedar clavada en singular.
    assert "vence en 3 horas" in render_password_reset_email_html("Ana", _LINK, 3)


def test_el_mail_de_reset_dice_que_hacer_si_no_fuiste_vos():
    """No alcanza con "ignoralo": quien recibe un reset que no pidió necesita
    saber si su cuenta quedó comprometida. La respuesta real es que no cambia
    nada hasta que alguien abra el enlace."""
    html = render_password_reset_email_html("Ana", _LINK, 1)

    assert "¿No pediste esto?" in html
    assert "sigue funcionando" in html


def test_la_verificacion_de_identidad_no_promete_una_revision_automatica():
    """Hoy `VerificationMethod.ADMIN_MANUAL` es el único método implementado
    (docs/TRUST_SYSTEM.md F5). Prometer verificación instantánea o respaldo de
    RENAPER sería mentirle al trabajador sobre su propia cuenta."""
    html = render_identity_verification_email_html("Ana", _LINK)

    assert "nuestro equipo" in html
    for promesa in ("RENAPER", "instantáne", "automátic"):
        assert promesa.lower() not in html.lower(), f"el mail promete '{promesa}'"


def test_el_recordatorio_de_verificar_no_dice_que_es_opcional_si_la_regla_esta_activa():
    """Con la verificación obligatoria, «¿Es obligatoria? No» es falso: un
    comercio no puede elegir a quien no está verificado."""
    obligatoria = render_identity_verification_email_html("Ana", _LINK, verificacion_obligatoria=True)
    assert "Sí, para que te elijan" in obligatoria
    assert "podés seguir usando Oído sin verificarte" not in obligatoria
    assert "Un comercio puede elegirte: sin verificar, no" in obligatoria

    opcional = render_identity_verification_email_html("Ana", _LINK)
    assert "podés seguir usando Oído sin verificarte" in opcional
    assert "Sí, para que te elijan" not in opcional


def test_la_bienvenida_del_trabajador_presenta_la_verificacion_segun_la_regla():
    obligatoria = render_welcome_worker_email_html("Ana", _LINK, verificacion_obligatoria=True)
    assert "sin la identidad verificada no te pueden elegir" in obligatoria
    assert "ve el sello de perfil verificado" not in obligatoria

    opcional = render_welcome_worker_email_html("Ana", _LINK)
    assert "ve el sello de perfil verificado" in opcional
    assert "no te pueden elegir" not in opcional


def test_el_ttl_de_reset_sigue_siendo_de_horas_enteras():
    """La conversión del emisor (`total_seconds() // 3600`) asume horas
    enteras. Si el TTL pasara a 30 minutos, el mail diría "vence en 0 horas"
    sin que nada más falle: este test es el que avisa que hay que cambiar el
    copy a minutos, no una comprobación decorativa del valor actual."""
    assert PASSWORD_RESET_TOKEN_TTL >= timedelta(hours=1)
    assert PASSWORD_RESET_TOKEN_TTL.total_seconds() % 3600 == 0


def test_lo_que_escribe_otra_persona_no_se_inyecta_en_el_mail():
    """El nombre del comercio lo escribe el comercio y el motivo de rechazo el
    admin: los dos llegan a la bandeja de otra persona."""
    html = render_shift_accepted_email_html(
        "Ana", "Mozo/a", '<a href="https://x">Bar</a>', "hoy", _LINK
    )
    assert '<a href="https://x">' not in html
    assert "&lt;a href=" in html
    rechazo = render_verification_decision_email_html(
        "Ana", approved=False, what="identidad", reason="<script>x</script>", link=_LINK
    )
    assert "<script>" not in rechazo


def test_el_rechazo_dice_el_motivo():
    html = render_verification_decision_email_html(
        "Ana", approved=False, what="identidad", reason="DNI borroso", link=_LINK
    )
    assert "DNI borroso" in html


@pytest.mark.parametrize("nombre", ["bienvenida_trabajador", "bienvenida_comercio"])
def test_la_bienvenida_no_pide_lo_que_ya_se_cargo_en_el_onboarding(nombre: str):
    """El registro lleva directo a `/bienvenida` (zona y oficio, o nombre y
    ubicación del local). La bienvenida llega después, al activarse la
    cuenta: hasta el 2026-09-26 volvía a pedir esos mismos pasos."""
    html = _PLANTILLAS[nombre]()
    for ya_hecho in ("Tu zona", "Tu oficio", "Nombre de tu local", "Completar mi perfil"):
        assert ya_hecho not in html
    # "cadete" no es un rubro de la app (ver WorkerSkill).
    assert "cadete" not in html


@pytest.mark.parametrize("nombre", sorted(_PLANTILLAS))
def test_ningun_titulo_termina_en_punto(nombre: str):
    """Mismo criterio que la landing (Julieta, 2026-10-12): los títulos van
    sin punto final."""
    html = _PLANTILLAS[nombre]()
    titulo = re.search(r"<h1[^>]*>(.*?)</h1>", html, re.S).group(1)
    for renglon in titulo.split("<br>"):
        assert not renglon.strip().endswith("."), renglon


@pytest.mark.parametrize("nombre", ["bienvenida_trabajador", "bienvenida_comercio"])
def test_la_bienvenida_explica_como_bajar_la_app(nombre: str):
    """En iPhone los avisos sólo llegan con Oído en la pantalla de inicio:
    la bienvenida dice cómo hacerlo desde el navegador de cada celular."""
    html = _PLANTILLAS[nombre]()
    assert "Chrome" in html and "Instalar app" in html
    assert "Safari" in html and "Agregar a inicio" in html


def _luminancia(color: str) -> float:
    canales = [int(color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    lineal = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in canales]
    return 0.2126 * lineal[0] + 0.7152 * lineal[1] + 0.0722 * lineal[2]


def _contraste(a: str, b: str) -> float:
    clara, oscura = sorted((_luminancia(a), _luminancia(b)), reverse=True)
    return (clara + 0.05) / (oscura + 0.05)


@todas
def test_el_boton_tomate_lleva_letra_blanca_y_se_lee(nombre: str):
    """Blanco sobre el tomate `#b8321c` da 5,98: pasa AA. (El botón ámbar
    anterior llevaba tinta porque el blanco sobre el ámbar daba 3,19.)"""
    html = _PLANTILLAS[nombre]()
    boton = re.search(r'<a href="' + re.escape(_LINK) + r'" style="(display:inline-block[^"]*)"', html).group(1)
    letra = re.search(r"(?<![-\w])color:(#[0-9a-f]{6})", boton).group(1)
    assert letra == "#ffffff"
    assert _contraste(letra, _TOMATE) >= 4.5


# Las paletas anteriores: la crema (manteca, tinta cálida), que los mails
# dejaron el 2026-10-12, y la celeste v6 con el botón ámbar, que dejaron el
# 2026-12-14 con la estética «Pase» (negro, papel y un solo tomate).
_PALETA_VIEJA = ("#fff8f0", "#f1e7a0", "#fbf3c9", "#fbf2e6", "#1f1f1c", "#8a8378", "#ebe2d4", "#b45309")
_PALETA_CELESTE = ("#d97706", "#1c5478", "#f8fbfc", "#deecf0", "#c4e3ed", "#e5eef1", "196,227,237")


@pytest.mark.parametrize("nombre", sorted(_PLANTILLAS))
def test_ningun_mail_usa_las_paletas_anteriores(nombre: str):
    html = _PLANTILLAS[nombre]().lower()
    for color in _PALETA_VIEJA + _PALETA_CELESTE:
        assert color not in html, color


# El petróleo de la verificación (Julieta, 2026-10-13: "veo un verde que ya
# no tiene que ver con la app") sigue afuera. El encabezado, que desde ese día
# era claro, vuelve a ser oscuro a propósito el 2026-12-14: el negro de lo de
# arriba de la app, con el título y la palabra «oído» en blanco.
_VERDES_PETROLEO = ("#1e4a47", "#bfe0da", "#e8f1f0")


@pytest.mark.parametrize("nombre", sorted(_PLANTILLAS))
def test_el_encabezado_es_el_negro_de_la_app_con_el_titulo_en_blanco(nombre: str):
    html = _PLANTILLAS[nombre]().lower()
    for verde in _VERDES_PETROLEO:
        assert verde not in html, f"{nombre} todavía usa el petróleo {verde}"
    # La celda del encabezado es la que tiene las esquinas de arriba redondas.
    encabezado = re.search(r'<td style="([^"]*border-radius:16px 16px 0 0[^"]*)"', html).group(1)
    assert f"background-color:{_NEGRO}" in encabezado, f"{nombre}: el encabezado no es negro"
    titulo = re.search(r"<h1 style=\"([^\"]*)\"", html).group(1)
    assert "color:#ffffff" in titulo
    assert _contraste("#ffffff", _NEGRO) >= 7


@pytest.mark.parametrize("nombre", sorted(_PLANTILLAS))
def test_todo_fondo_con_degrade_tiene_color_de_respaldo(nombre: str):
    """Outlook desktop y algunos webmails ignoran `background-image`: sin
    `background-color` al lado, el fondo queda transparente."""
    html = _PLANTILLAS[nombre]()
    for estilo in re.findall(r'style="([^"]*background-image[^"]*)"', html):
        assert "background-color:" in estilo, estilo


# ── La marca vigente (2026-11-28, Julieta: "los mail tienen identidad vieja") ──
# El mail seguía con el ícono que la app dejó el 2026-11-18 (las manos y la
# oreja sobre ámbar), un brillo ámbar que se veía beige y dos letras que la
# app ya no usa. Nadie lo veía por lo mismo que con el naranja de #315: un
# mail no está en pantalla cuando uno mira la app.
_RAIZ = Path(__file__).resolve().parents[2]
_MAIL_PUBLICO = _RAIZ / "frontend" / "public" / "mail"


@todas
def test_la_marca_va_como_imagen_y_no_como_svg(nombre: str):
    """Gmail no muestra SVG: el isotipo (la palabra «oído» escrita a mano, la
    de la landing) va como PNG del sitio público, en blanco en el encabezado
    negro y en tinta en el pie, con `alt` para cuando el cliente bloquea las
    imágenes. Hasta el 2026-12-14 el encabezado llevaba el ícono de la app
    (`pinche.png`) y el pie, la palabra plana anterior (`oido.png`)."""
    html = _PLANTILLAS[nombre]()
    assert "<svg" not in html, f"{nombre} lleva un SVG en línea: Gmail no lo muestra"
    arriba = re.search(r'<img src="([^"]+/logotipo-blanco\.png)"[^>]*>', html)
    assert arriba, f"{nombre} no lleva la palabra «oído» en el encabezado"
    assert 'alt="oído"' in arriba.group(0)
    pie = re.search(r'<img src="([^"]+/logotipo-tinta\.png)"[^>]*>', html)
    assert pie, f"{nombre} no lleva la palabra «oído» en el pie"
    assert 'alt="oído"' in pie.group(0)
    for src in (arriba.group(1), pie.group(1)):
        assert src.startswith(f"{_MARCA_URL}/"), src
    # La de arriba va antes del título y la del pie, después del cuerpo.
    assert html.index("logotipo-blanco.png") < html.index("<h1") < html.index("logotipo-tinta.png")
    # La palabra de antes no vuelve a los mails nuevos.
    assert "/oido.png" not in html and "pinche.png" not in html and "isotipo-" not in html


def test_las_imagenes_que_pide_el_mail_existen_en_el_sitio():
    """Si alguien borra o renombra el PNG, el mail queda sin logo y nada más
    avisa. Los escribe `frontend/scripts/build-icono-app.py`. `pinche.png` y
    `oido.png` ya no los pide ningún mail nuevo, pero tienen que seguir
    publicados: los piden los que ya se mandaron."""
    html = _PLANTILLAS["bienvenida_trabajador"]()
    pedidas = set(re.findall(re.escape(_MARCA_URL) + r'/([^"]+)"', html))
    assert pedidas == {"logotipo-blanco.png", "logotipo-tinta.png"}
    for archivo in pedidas | {"pinche.png", "oido.png", "isotipo-blanco.png", "isotipo-tinta.png"}:
        assert (_MAIL_PUBLICO / archivo).is_file(), f"falta frontend/public/mail/{archivo}"


@todas
def test_el_tomate_queda_solo_en_el_boton(nombre: str):
    """Un solo acento por pantalla: la acción. (Con el ámbar pasaba lo mismo;
    antes estuvo además en el logo, en el número de cada paso y en brillos
    de fondo.)"""
    html = _PLANTILLAS[nombre]()
    usos = [m.start() for m in re.finditer(re.escape(_TOMATE), html)]
    botones = len(re.findall(r'<td style="border-radius:12px;background-color:' + re.escape(_TOMATE), html))
    assert botones >= 1 and len(usos) == botones, f"{nombre}: {len(usos)} tomate, {botones} botones"
    assert "184,50,28" not in html, f"{nombre} lleva un brillo tomate de fondo"


@todas
def test_ningun_mail_usa_las_letras_que_la_app_dejo(nombre: str):
    html = _PLANTILLAS[nombre]()
    for letra in ("Bricolage", "Fraunces", "Inter"):
        assert letra not in html, f"{nombre} todavía pide {letra}"
    # La letra de hoy es Archivo, con Arial donde el cliente no la carga.
    assert "font-family:Archivo,Arial,sans-serif" in html
