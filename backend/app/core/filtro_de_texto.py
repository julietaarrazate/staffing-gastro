"""Qué se reconoce en un texto que escribe una persona y va a leer otra.

Funciones puras (sin frameworks, sin base). Acá sólo se reconoce; qué se frena
y cuándo lo decide cada módulo: el chat en `chat/domain/content_policy.py` y
las reseñas en `review/domain/comment_policy.py`.

Criterio, en una línea: **precisión antes que cobertura**. No intenta atrapar
todo lo malo (para eso están «Reportar» y la admin); intenta no frenar nunca un
texto normal de trabajo («Llego 19.30», «Son $25.000», «Av. Corrientes 1234»).
Las listas son chicas y se amplían sumando una línea a las constantes de abajo.
"""

import re
import unicodedata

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

# --- Contenido que no va ---------------------------------------------------
# Cada entrada es una regex sobre el texto ya normalizado (minúsculas, sin
# acentos) con límites de palabra; una tupla exige que se cumplan TODAS.
# Para ampliar: sumar una entrada. Para no frenar de más: preferir frases a
# palabras sueltas y no sumar palabras con doble letra («forro» ≠ «foro»).
_AGRESIONES: tuple = (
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
)

_PLATA_O_CLAVES: tuple = (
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


def compilar_reglas(reglas: tuple) -> tuple:
    """Para `cumple_alguna`: cada regla es una regex, o una tupla que exige que
    se cumplan todas."""
    return tuple(
        tuple(re.compile(p) for p in regla) if isinstance(regla, tuple) else (re.compile(regla),)
        for regla in reglas
    )


_AGRESIONES_RE = compilar_reglas(_AGRESIONES)
_PLATA_O_CLAVES_RE = compilar_reglas(_PLATA_O_CLAVES)

# --- Contactos -------------------------------------------------------------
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
    r"|\b(?:19|20)\d{2}-\d{2}-\d{2}\b"
    # Rangos de años pegados, como en un CV: «2012-2014 2016-2019». Con un
    # número adelante no: «11 2015-2019» es un teléfono con forma de años.
    r"|(?<!\d)(?<!\d[\s\-./])(?<!\d[\s\-./]{2})"
    r"(?:\b(?:19|20)\d{2}\s?[-/]\s?(?:19|20)\d{2}\b[\s,;]*)+"
    r"|\b\d{1,2}[.:]\d{2}\b"
    r"|\b(?:dni|cuit|cuil|lu|legajo)\s*:?\s*[\d.\-]+"
)
_CORRIDA_DIGITOS = re.compile(r"\+?\d(?:[\s\-./_x()]{0,2}\d)+")
_MIN_DIGITOS_TELEFONO = 8
# Un teléfono se escribe pegado o con pocos grupos: una lista de números cortos
# («mesas 10 11 12 13 14») no lo es.
_MIN_DIGITOS_PEGADOS = 10
# Cómo arranca un teléfono de acá dictado en pedacitos («11 5555 12 34»).
_PREFIJOS_DE_CELULAR = ("11", "15", "911")
# «Las mesas 101 102 103 104»: tres o más números cortos, después de «mesa(s)»
# y sin otro número pegado atrás. Sólo se saca si además van de menor a mayor y
# cerca uno del otro: «mesa 11 234 567 890» no es una lista de mesas.
_LISTA_DE_MESAS = re.compile(
    r"\bmesas?:? (\d{1,3}(?:(?: ?[,\-] ?| )\d{1,3}(?!\d)){2,})(?![ \-./_x()]{0,2}\d)"
)


def _van_en_orden(grupos: list[str]) -> bool:
    return all(int(a) < int(b) for a, b in zip(grupos, grupos[1:]))


_SALTO_MAXIMO_ENTRE_MESAS = 20


def _sin_lista_de_mesas(lista: re.Match) -> str:
    mesas = [int(n) for n in re.findall(r"\d+", lista.group(1))]
    seguidas = all(0 < b - a <= _SALTO_MAXIMO_ENTRE_MESAS for a, b in zip(mesas, mesas[1:]))
    return " " if seguidas else lista.group()


def _dictado_en_pedacitos(grupos: list[str]) -> bool:
    """«11 55 55 44 44», «11 5555 12 34»: una corrida en pedacitos que arranca
    como un celular. Talles, fechas o medidas («38 40 42 44 40») no, y tampoco
    una numeración de menor a mayor. Sabido: «11-15 19-23 11-15», que arranca
    en 11, se frena igual."""
    while grupos and grupos[0] in ("54", "9", "0"):
        grupos = grupos[1:]
    if not grupos or any(len(g) < 2 for g in grupos) or _van_en_orden(grupos):
        return False
    return grupos[0] in _PREFIJOS_DE_CELULAR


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
    if all(len(g) == 1 for g in grupos) or _dictado_en_pedacitos(grupos):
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


def tiene_link(normal: str) -> bool:
    return bool(
        _ESQUEMA.search(normal)
        or _ACORTADORES.search(normal)
        or _DOMINIO.search(normal)
    )


def cumple_alguna(normal: str, reglas: tuple) -> bool:
    """Se mira el texto tal cual y con las letras repetidas colapsadas
    («puuuta», «matooo»), con los espacios unificados."""
    base = re.sub(r"\s+", " ", normal)
    variantes = (base, re.sub(r"([a-z])\1{2,}", r"\1", base), re.sub(r"([a-z])\1+", r"\1", base))
    return any(
        all(p.search(v) for p in regla) for v in variantes for regla in reglas
    )


def tiene_agresion(normal: str) -> bool:
    """Insultos graves, amenazas o contenido sexual."""
    return cumple_alguna(normal, _AGRESIONES_RE)


def pide_plata_o_claves(normal: str) -> bool:
    return cumple_alguna(normal, _PLATA_O_CLAVES_RE)


def tiene_telefono(normal: str) -> bool:
    # Un teléfono largo seguido de unidad o con «$» no es un monto: se mira
    # primero tal cual, antes de sacar montos.
    if re.search(r"\d{10,}", normal):
        return True
    # «11   5555 - 1234» es el mismo número que «11 5555-1234». Va antes de
    # sacar montos: lo que se saca tiene que seguir separando lo de sus lados.
    parejo = re.sub(r" ?- ?", "-", re.sub(r"\s+", " ", normal))
    sin_montos = _LISTA_DE_MESAS.sub(_sin_lista_de_mesas, _NO_TELEFONO.sub(" ", parejo))
    return any(_parece_telefono(c.group()) for c in _CORRIDA_DIGITOS.finditer(sin_montos))


def tiene_mail(normal: str) -> bool:
    return bool(_EMAIL.search(normal))


def tiene_mail_o_usuario(normal: str) -> bool:
    return bool(_EMAIL.search(normal) or _USUARIO_ARROBA.search(normal))


def nombra_una_red(normal: str) -> bool:
    return bool(_RED_SOCIAL.search(normal))


# «Mi insta es juanperez», sin arroba. WhatsApp no va: su dato es un teléfono, y
# «no contestó mi WhatsApp: me dejó esperando» se puede contar.
_MI_USUARIO = re.compile(
    r"\bmi (?:insta(?:gram)?|ig|facebook|face|tiktok|telegram)(?:,? es\b| ?:)"
    r"|\b(?:insta|ig) ?: ?\w"
)


def da_su_usuario(normal: str) -> bool:
    """«Mi insta es juanperez», «ig: juanperez»: pasa el usuario sin arroba.
    Nombrar la red («manejé el Instagram del bar») no es esto."""
    return bool(_MI_USUARIO.search(normal))


# «Muy bueno.es puntual», «Negro total.Es obligatorio»: falta el espacio, no es
# una página de España.
_ORACION_PEGADA = re.compile(r"\.es(?=\s+\w)")


def sin_oracion_pegada(normal: str) -> str:
    """Le devuelve el espacio a «total.es obligatorio» antes de buscar un
    enlace, para no leer un dominio donde hay dos oraciones."""
    return _ORACION_PEGADA.sub(". es", normal)


def lleva_contacto_o_enlace(texto: str, *, nombrar_una_red_cuenta: bool = True) -> bool:
    """¿El texto, tal como se escribió, trae un enlace, un mail, un usuario de
    redes o un teléfono? Es la regla de los textos que ve gente con la que
    todavía no hay trato: la vestimenta de un turno, la presentación de un
    perfil. Con `nombrar_una_red_cuenta=False` no alcanza con nombrar una red
    («Insta Café» es un nombre posible)."""
    normal = normalizar(texto)
    if tiene_mail_o_usuario(normal) or tiene_telefono(normal):
        return True
    if tiene_link(sin_oracion_pegada(normal)):
        return True
    return nombrar_una_red_cuenta and nombra_una_red(normal)
