"""Qué se puede escribir en el chat de un turno.

El chat sirve para coordinar UN turno entre el comercio y la persona elegida.
Esta política es una función pura (sin frameworks, sin base): el caso de uso la
aplica antes de guardar, así vale igual para cualquier entrada.

Criterio, en una línea: **precisión antes que cobertura**. No intenta atrapar
todo lo malo (para eso están «Reportar» y la admin); intenta no frenar nunca un
mensaje normal de trabajo («Llego 19.30», «Son $25.000», «Av. Corrientes 1234»).
Las listas son chicas y se amplían sumando una línea a las constantes de abajo.

Reglas, en este orden:
1. Largo máximo (`MAX_MESSAGE_LENGTH`).
2. Links: siempre prohibidos.
3. Contenido que no va: siempre prohibido (`_CONTENIDO_PROHIBIDO`).
4. Teléfonos y usuarios de redes: sólo cuando la persona ya confirmó
   (`contacto_permitido`); antes, no. Un mail tiene forma de dominio: da
   `link` siempre, antes y después de confirmar.
"""

import re
import unicodedata

from app.modules.chat.domain.exceptions import MessageNotAllowedError

MAX_MESSAGE_LENGTH = 500

MOTIVO_LARGO = "largo"
MOTIVO_LINK = "link"
MOTIVO_CONTACTO = "contacto_antes_de_asignar"
MOTIVO_CONTENIDO = "contenido"

# TLD que cuentan como «forma de dominio». Lista corta a propósito: «a las
# 20.30» no tiene letras, y «sr.gomez» o «Hola.Como va» no terminan en uno de
# estos. Se dejan afuera `me` y `to` (son palabras: «Dale.Me aviso»); los
# acortadores que los usan van en `_ACORTADORES`.
_TLD = (
    "com|ar|net|org|io|ly|app|link|xyz|info|co|gl|tk|ru|cn|"
    "gg|cc|ws|top|site|online|shop|club|vip|biz|br|cl|uy|dev|page|bio|pe|mx|es|tv|ai|store"
)
# Subconjunto para «ejemplo punto com» (escrito con palabras).
_TLD_PUNTO = "com|ar|net|org|io|ly|app|link|xyz|info"

_ACORTADORES = re.compile(
    r"\b(?:wa\.me|t\.me|wa\.link|bit\.ly|tinyurl|goo\.gl|ow\.ly|is\.gd|cutt\.ly|"
    r"rb\.gy|linktr\.ee|discord\.gg|youtu\.be|fb\.me|ig\.me|m\.me)\b"
)
_ESQUEMA = re.compile(r"\bh(?:tt|xx)ps?\s*:\s*/\s*/|\bwww\s*\.")
_DOMINIO = re.compile(
    rf"(?<![a-z0-9])[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:{_TLD})(?![a-z0-9])"
)

# --- Contenido que no va (siempre) -----------------------------------------
# Cada entrada es una regex sobre el texto ya normalizado (minúsculas, sin
# acentos) con límites de palabra; una tupla exige que se cumplan TODAS.
# Para ampliar: sumar una entrada. Para no frenar de más: preferir frases a
# palabras sueltas y no sumar palabras con doble letra («forro» ≠ «foro»).
_CONTENIDO_PROHIBIDO: tuple = (
    # Insultos graves y amenazas explícitas.
    r"\bhij[oa]s? de (?:re ?)?put[oa]s?\b",
    r"\bla (?:re)?concha de (?:tu|su|la) ",
    r"\bmal ?parid[oa]s?\b",
    r"\bte (?:voy a )?(?:matar|mato|reventar|reviento)\b"
    r"(?! (?:con|de|a) (?:el |la |los |las )?(?:trabajo|laburo|pedido|turno|cansancio|calor|risa|preguntas))",
    r"\bte (?:voy a )?(?:romper|rompo) (?:la cara|toda|todo|los dientes)\b",
    r"\bse donde (?:vivis|vives|trabajas)\b",
    # Sexual explícito y pedidos de fotos íntimas.
    r"\bnudes?\b",
    r"\bsexting\b",
    r"\bfotos? (?:intimas?|hot|desnud[oa]s?|sin ropa)\b",
    r"\b(?:tetas|pijas?|vergas?)\b",
    r"\b(?:mand|pas|envi)(?:a|ame|ar|ale)\b.{0,25}\b(?:fotos?|videos?)\b.{0,25}\b(?:desnud|intim|sin ropa|hot)",
    # Plata por adelantado, datos bancarios, códigos y claves.
    r"\b(?:transferime|depositame|pagame (?:antes|ya|por adelantado))\b",
    r"\b(?:mand(?:a|ame)|pas(?:a|ame)) (?:me )?(?:plata|guita|lucas|dinero)\b",
    r"\bsena (?:por )?adelantad[oa]\b",
    r"\b(?:adelanto|pago) (?:de|por) (?:plata|dinero|sena|adelantado)\b",
    r"\b(?:cbu|cvu|cvv)\b",
    r"\b(?:tu|su) alias\b",
    r"\b(?:pas(?:a|ame)|mand(?:a|ame)|dame|deci(?:me)?) (?:el )?alias\b(?! del? )",
    r"\b(?:numero|datos) de (?:la |tu |su )?tarjeta\b",
    r"\bcodigo de (?:verificacion|seguridad)\b",
    # Sólo códigos de verificación y claves de la cuenta; «la clave del wifi» o
    # «el código postal» no.
    r"\b(?:pas(?:a|ame)|dame|mand(?:a|ame)|deci(?:me)?)\b.{0,15}\b(?:codigo|clave|contrasena|token|pin)\b"
    r".{0,15}\b(?:de (?:verificacion|seguridad|acceso|ingreso)|de (?:tu|mi|su) (?:cuenta|usuario|celular|telefono|banco|tarjeta|mail|correo|whatsapp)|"
    r"que te (?:llego|mandaron|enviaron|mando|envio))\b",
    r"\b(?:pas(?:a|ame)|dame|mand(?:a|ame)|deci(?:me)?)\b.{0,12}\b(?:tu|la|el) (?:contrasena|clave|token)\b(?! del? (?:wifi|alarma|local|bar|salon|deposito|cocina|puerta|caja))",
    r"\bcodigo que te (?:llego|mandaron|enviaron|mando|envio)\b",
    (
        r"\bmercado ?pago\b",
        r"\b(?:pas(?:a|ame)|mand(?:a|ame)|transfer(?:i|ime|ir)|deposit(?:a|ame|ar)|pagame)\b",
    ),
)
_CONTENIDO_RE = tuple(
    tuple(re.compile(p) for p in regla) if isinstance(regla, tuple) else (re.compile(regla),)
    for regla in _CONTENIDO_PROHIBIDO
)

# --- Contactos (sólo después de confirmado) -------------------------------
_EMAIL = re.compile(
    r"[a-z0-9._%+-]+\s*(?:@|\barroba\b)\s*[a-z0-9-]+\s*(?:\.|\bpunto\b)\s*[a-z]{2,}"
)
_USUARIO_ARROBA = re.compile(r"(?<![\w@])@[a-z0-9_.]{3,}")
_RED_SOCIAL = re.compile(
    r"\b(?:instagram|insta|telegram|tiktok|facebook|snapchat|"
    r"whatsapp|whats ?app|wasap|wsp|wpp)\b"
    r"|\b(?:mi|tu|su) ig\b|\big ?[:@]"
)
# Lo que se saca antes de contar dígitos: montos, fechas y números con puntos
# de miles. Un número solo de corto nunca es teléfono.
_NO_TELEFONO = re.compile(
    r"\$\s*[\d.,]+"
    r"|\b[\d.,]+\s*(?:pesos|mil|lucas|k)\b"
    r"|\b\d{1,3}(?:\.\d{3})+(?:,\d+)?\b"
    r"|\b\d{1,2}/\d{1,2}(?:/\d{2,4})?\b"
    r"|\b\d{4}-\d{2}-\d{2}\b"
    r"|\b\d{1,2}[.:]\d{2}\b"
    r"|\b(?:dni|cuit|cuil|lu|legajo)\s*:?\s*[\d.\-]+"
)
_CORRIDA_DIGITOS = re.compile(r"\+?\d(?:[\s\-./_x()]{0,2}\d)+")
_MIN_DIGITOS_TELEFONO = 8
# Un teléfono se escribe pegado o con pocos grupos: una lista de números cortos
# («mesas 10 11 12 13 14») no lo es.
_MIN_DIGITOS_PEGADOS = 10


def _parece_telefono(corrida: str) -> bool:
    """8 o más dígitos pegados, o 10 o más en grupos con forma de teléfono
    (varios grupos de 3 o más dígitos, o dígitos de a uno). Rangos de horas
    ya se sacaron; «1234-5678» (una dirección) y «10 11 12 13 14» no."""
    grupos = re.findall(r"\d+", corrida)
    digitos = sum(len(g) for g in grupos)
    if max(len(g) for g in grupos) >= _MIN_DIGITOS_TELEFONO:
        return True
    if digitos < _MIN_DIGITOS_PEGADOS:
        return False
    if all(len(g) == 1 for g in grupos):
        return True
    return sum(1 for g in grupos if len(g) >= 3) >= 2


def normalizar(texto: str) -> str:
    """Minúsculas, sin acentos ni caracteres invisibles, y con las
    maneras comunes de escribir un punto o un @ para esquivar el filtro
    («bit . ly», «bit[.]ly», «bit(punto)ly», «ejemplo punto com»)."""
    t = unicodedata.normalize("NFKD", texto)
    t = "".join(
        c for c in t if not unicodedata.combining(c) and unicodedata.category(c) != "Cf"
    ).lower()
    t = re.sub(r"\s*[(\[{]\s*(?:\.|punto|dot)\s*[)\]}]\s*", ".", t)
    t = re.sub(r"\s*[(\[{]\s*(?:@|arroba|at)\s*[)\]}]\s*", "@", t)
    t = re.sub(rf"(?<=\w)\s+(?:punto|dot)\s+(?=(?:{_TLD_PUNTO})\b)", ".", t)
    # «bit . ly»: espacio ANTES del punto; «Dale. Me» (espacio sólo después) es
    # una oración normal y no se toca.
    t = re.sub(r"(?<=\w)\s+\.\s*(?=\w)", ".", t)
    return t


def _tiene_link(normal: str) -> bool:
    return bool(
        _ESQUEMA.search(normal)
        or _ACORTADORES.search(normal)
        or _DOMINIO.search(normal)
    )


def _contenido_prohibido(normal: str) -> bool:
    """Se mira el texto tal cual y con las letras repetidas colapsadas
    («puuuta», «matooo»), con los espacios unificados."""
    base = re.sub(r"\s+", " ", normal)
    variantes = (base, re.sub(r"([a-z])\1{2,}", r"\1", base), re.sub(r"([a-z])\1+", r"\1", base))
    return any(
        all(p.search(v) for p in regla) for v in variantes for regla in _CONTENIDO_RE
    )


def _tiene_telefono(normal: str) -> bool:
    # Un teléfono largo seguido de unidad o con «$» no es un monto: se mira
    # primero tal cual, antes de sacar montos.
    if re.search(r"\d{10,}", normal):
        return True
    sin_montos = _NO_TELEFONO.sub(" ", normal)
    return any(_parece_telefono(c.group()) for c in _CORRIDA_DIGITOS.finditer(sin_montos))


def _tiene_contacto(normal: str) -> bool:
    return bool(
        _EMAIL.search(normal)
        or _USUARIO_ARROBA.search(normal)
        or _RED_SOCIAL.search(normal)
        or _tiene_telefono(normal)
    )


def verificar_mensaje(texto: str, *, contacto_permitido: bool) -> None:
    """Levanta `MessageNotAllowedError(motivo)` si el mensaje no puede
    enviarse. `contacto_permitido`: la persona del hilo ya confirmó el turno."""
    if len(texto) > MAX_MESSAGE_LENGTH:
        raise MessageNotAllowedError(MOTIVO_LARGO)
    normal = normalizar(texto)
    if _tiene_link(normal):
        raise MessageNotAllowedError(MOTIVO_LINK)
    if _contenido_prohibido(normal):
        raise MessageNotAllowedError(MOTIVO_CONTENIDO)
    if not contacto_permitido and _tiene_contacto(normal):
        raise MessageNotAllowedError(MOTIVO_CONTACTO)
