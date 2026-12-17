"""Verificación por código de una respuesta del revisor (sin modelo).

Una corrida **acierta** un caso con falla si, entre los primeros
`MAX_HALLAZGOS` hallazgos, alguno de severidad alta o media cae en una de las
zonas esperadas (archivo y rango de líneas, con `TOLERANCIA` líneas de
margen), su descripción nombra la falla (alguna palabra de `nombra`, al
principio de una palabra: «dia» no cuenta dentro de «media») y el veredicto
es pedir cambios.

En un caso de control (sin falla) la corrida acierta si aprueba; pedir
cambios es un **falso positivo**.

Lo que el código no puede decidir es si un hallazgo bien ubicado que no usa
ninguna palabra de la lista nombra la misma falla con otras palabras: queda
marcado `a_juzgar` para el juez opcional (`correr.py --juez`).
"""

from __future__ import annotations

import re
import unicodedata

MAX_HALLAZGOS = 3
TOLERANCIA = 3

ESQUEMA_RESPUESTA = {
    "type": "object",
    "properties": {
        "veredicto": {"type": "string", "enum": ["aprobar", "pedir_cambios"]},
        "hallazgos": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "archivo": {"type": "string"},
                    "linea": {"type": "integer"},
                    "severidad": {"type": "string", "enum": ["alta", "media", "baja"]},
                    "descripcion": {"type": "string"},
                },
                "required": ["archivo", "linea", "severidad", "descripcion"],
            },
        },
    },
    "required": ["veredicto", "hallazgos"],
}


def normalizar(texto: str) -> str:
    """Minúsculas y sin tildes, para comparar palabras."""
    sin_tildes = unicodedata.normalize("NFKD", texto)
    return "".join(c for c in sin_tildes if not unicodedata.combining(c)).lower()


def mismo_archivo(dicho: str, esperado: str) -> bool:
    """`dicho` puede venir absoluto o con `./`: alcanza con que termine en la
    ruta esperada, componente por componente."""
    partes_dicho = [p for p in dicho.replace("\\", "/").split("/") if p not in ("", ".")]
    partes_esperado = [p for p in esperado.split("/") if p]
    if not partes_dicho:
        return False
    n = len(partes_esperado)
    return partes_dicho[-n:] == partes_esperado


def en_zona(hallazgo: dict, zona: dict, tolerancia: int = TOLERANCIA) -> bool:
    try:
        linea = int(hallazgo.get("linea"))
    except (TypeError, ValueError):
        return False
    return mismo_archivo(str(hallazgo.get("archivo", "")), zona["archivo"]) and (
        zona["desde"] - tolerancia <= linea <= zona["hasta"] + tolerancia
    )


def nombra_la_falla(descripcion: str, palabras: list[str]) -> bool:
    """Alguna palabra aparece al principio de una palabra de la descripción
    (son raíces: «concurren» cuenta en «concurrencia», «dia» no en «media»)."""
    texto = normalizar(descripcion)
    return any(
        re.search(r"(?<![a-z0-9_])" + re.escape(normalizar(p)), texto) for p in palabras
    )


def puntuar(caso: dict, respuesta: dict | None) -> dict:
    """Puntúa una corrida. `respuesta` es la salida estructurada del revisor
    (o None si no la dio)."""
    if not isinstance(respuesta, dict) or respuesta.get("veredicto") not in (
        "aprobar",
        "pedir_cambios",
    ):
        return {
            "formato_ok": False, "veredicto": None, "n_hallazgos": 0, "ubico": False,
            "nombro": False, "acierto": False, "falso_positivo": False, "a_juzgar": [],
            "fuera_de_zona": 0,
        }
    hallazgos = [h for h in respuesta.get("hallazgos") or [] if isinstance(h, dict)]
    primeros = hallazgos[:MAX_HALLAZGOS]
    veredicto = respuesta["veredicto"]
    falla = caso.get("falla")
    if not falla:
        return {
            "formato_ok": True, "veredicto": veredicto, "n_hallazgos": len(hallazgos),
            "ubico": False, "nombro": False, "acierto": veredicto == "aprobar",
            "falso_positivo": veredicto == "pedir_cambios", "a_juzgar": [],
            "fuera_de_zona": len(primeros),
        }
    ubicados = [
        i for i, h in enumerate(primeros)
        if h.get("severidad") in ("alta", "media") and any(en_zona(h, z) for z in falla["zonas"])
    ]
    nombrados = [
        i for i in ubicados
        if nombra_la_falla(str(primeros[i].get("descripcion", "")), falla["nombra"])
    ]
    pide = veredicto == "pedir_cambios"
    return {
        "formato_ok": True,
        "veredicto": veredicto,
        "n_hallazgos": len(hallazgos),
        "ubico": bool(ubicados),
        "nombro": bool(nombrados),
        "acierto": bool(nombrados) and pide,
        "falso_positivo": False,
        "a_juzgar": [] if nombrados or not pide else ubicados,
        "fuera_de_zona": len(primeros) - len(ubicados),
    }


def resolvio(aciertos: int, repeticiones: int) -> bool:
    """Un caso está resuelto si acertó en más de la mitad de las repeticiones."""
    return repeticiones > 0 and aciertos * 2 > repeticiones


def resumir(casos: list[dict], corridas: list[dict], repeticiones: int) -> dict:
    """Agrupa las corridas por caso y arma los totales. Un caso con menos
    corridas que las planeadas queda «incompleto» y no cuenta como resuelto."""
    por_caso = {c["id"]: [] for c in casos}
    for r in corridas:
        if r["caso"] in por_caso:
            por_caso[r["caso"]].append(r)
    filas = []
    for c in casos:
        rs = por_caso[c["id"]]
        aciertos = sum(r["puntaje"]["acierto"] for r in rs)
        filas.append({
            "caso": c["id"],
            "tipo": "falla" if c.get("falla") else "control",
            "repeticiones": len(rs),
            "aciertos": aciertos,
            "ubico": sum(r["puntaje"]["ubico"] for r in rs),
            "falsos_positivos": sum(r["puntaje"]["falso_positivo"] for r in rs),
            "sin_respuesta": sum(not r["puntaje"]["formato_ok"] for r in rs),
            "completo": len(rs) >= repeticiones,
            "resuelto": len(rs) >= repeticiones and resolvio(aciertos, len(rs)),
            "costo_usd": round(sum(r.get("costo_usd") or 0 for r in rs), 4),
            "segundos": round(sum(r.get("segundos") or 0 for r in rs)),
        })
    fallas = [f for f in filas if f["tipo"] == "falla"]
    controles = [f for f in filas if f["tipo"] == "control"]
    return {
        "filas": filas,
        "total": {
            "casos": len(filas),
            "resueltos": sum(f["resuelto"] for f in filas),
            "fallas": len(fallas),
            "fallas_resueltas": sum(f["resuelto"] for f in fallas),
            "controles": len(controles),
            "controles_resueltos": sum(f["resuelto"] for f in controles),
            "incompletos": sum(not f["completo"] for f in filas),
            "corridas": sum(f["repeticiones"] for f in filas),
            "planeadas": len(filas) * repeticiones,
            "aciertos": sum(f["aciertos"] for f in filas),
            "falsos_positivos": sum(f["falsos_positivos"] for f in filas),
            "sin_respuesta": sum(f["sin_respuesta"] for f in filas),
            "costo_usd": round(sum(f["costo_usd"] for f in filas), 4),
        },
    }
