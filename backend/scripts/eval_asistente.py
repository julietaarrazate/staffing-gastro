"""Mide cuánto entiende el asistente con pedidos reales, mal expresados.

Corre los casos de `scripts/eval_asistente_casos.json` contra **Gemini REAL**
(con la `GEMINI_API_KEY` del entorno) y dice, caso por caso, qué campos
acertó. Sirve para comparar antes y después de tocar un prompt, la
temperatura o el modelo.

**Gasta cupo.** Cada caso es una llamada de las 500 por día del nivel gratis
(ADR-0030), las mismas que usa la app. Por eso:

- NO corre en pytest ni en CI (no es un test: lo corre una persona, a mano).
- Corre pocos casos por vez (`--max`, 12 por defecto) con una pausa entre
  llamadas (`--pausa`, 7 segundos por defecto).
- Para seguir donde quedó: `--desde 12`. Para un solo tipo: `--tipo turno`.

Uso, desde `backend/`:

    GEMINI_API_KEY=... python -m scripts.eval_asistente --max 12
    python -m scripts.eval_asistente --listar     # sin llamar a nadie

La hora de cada caso es fija (`ahora` en el archivo), así "a las 6" o "el
viernes" dan siempre lo mismo. Se evalúa lo que devuelve el servidor DESPUÉS
de su red de seguridad en código, que es lo que ve la persona. `repetir_turno`
se mide hasta la referencia que saca el modelo: elegir el turno es código y
tiene sus pruebas (`tests/test_asistente_interprete.py`).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import unicodedata
from dataclasses import asdict, fields
from datetime import datetime
from pathlib import Path
from typing import Any

import app.core.gemini as gemini
from app.core.config import settings
from app.core.gemini import (
    AssistantEventRole,
    AssistantQueryResult,
    GeminiRequestError,
    ParsedShiftDraft,
    WorkerQueryResult,
)

CASOS_PATH = Path(__file__).with_name("eval_asistente_casos.json")

# Tope duro de casos por corrida, aunque se pida más: una corrida no puede
# comerse el cupo del día de la app.
MAX_CASOS_POR_CORRIDA = 40
MIN_PAUSA_SEGUNDOS = 4.0

_RESULTADO_POR_TIPO = {
    "turno": ParsedShiftDraft,
    "comercio": AssistantQueryResult,
    "trabajador": WorkerQueryResult,
}
CAMPOS_POR_TIPO = {
    tipo: {f.name for f in fields(clase)} for tipo, clase in _RESULTADO_POR_TIPO.items()
}
_CAMPOS_DE_ROL = {f.name for f in fields(AssistantEventRole)}
_CAMPOS_DE_HORARIO = {"start_at", "end_at"}
_CAMPOS_DE_NOMBRE = {"zone_name", "verification_name"}


def cargar_casos(path: Path = CASOS_PATH) -> tuple[str, list[dict]]:
    """(hora fija por defecto, casos)."""
    data = json.loads(path.read_text(encoding="utf-8"))
    return data["ahora"], data["casos"]


def validar_casos(ahora: object, casos: object) -> list[str]:
    """Problemas de forma del archivo de casos (lista vacía = está bien). Lo
    usa la prueba unitaria: un caso mal escrito no puede medir nada."""
    problemas: list[str] = []

    def hora_valida(valor: object) -> bool:
        try:
            return isinstance(valor, str) and datetime.fromisoformat(valor).tzinfo is not None
        except ValueError:
            return False

    if not hora_valida(ahora):
        problemas.append("'ahora' tiene que ser una fecha y hora ISO con offset")
    if not isinstance(casos, list):
        return [*problemas, "'casos' tiene que ser una lista"]
    vistos: set[str] = set()
    for n, caso in enumerate(casos):
        donde = f"caso {n}"
        if not isinstance(caso, dict):
            problemas.append(f"{donde}: no es un objeto")
            continue
        ident = caso.get("id")
        if not isinstance(ident, str) or not ident:
            problemas.append(f"{donde}: falta 'id'")
        else:
            donde = ident
            if ident in vistos:
                problemas.append(f"{donde}: 'id' repetido")
            vistos.add(ident)
        sobran = set(caso) - {"id", "tipo", "texto", "ahora", "contexto", "esperado"}
        if sobran:
            problemas.append(f"{donde}: claves desconocidas {sorted(sobran)}")
        tipo = caso.get("tipo")
        if tipo not in CAMPOS_POR_TIPO:
            problemas.append(f"{donde}: 'tipo' tiene que ser uno de {sorted(CAMPOS_POR_TIPO)}")
            continue
        texto = caso.get("texto")
        if not isinstance(texto, str) or not 3 <= len(texto) <= 500:
            problemas.append(f"{donde}: 'texto' tiene que tener entre 3 y 500 caracteres")
        if "ahora" in caso and not hora_valida(caso["ahora"]):
            problemas.append(f"{donde}: 'ahora' tiene que ser una fecha y hora ISO con offset")
        if "contexto" in caso and (tipo != "comercio" or not isinstance(caso["contexto"], str)):
            problemas.append(f"{donde}: 'contexto' es un texto y sólo vale en tipo comercio")
        esperado = caso.get("esperado")
        if not isinstance(esperado, dict) or not esperado:
            problemas.append(f"{donde}: 'esperado' tiene que nombrar al menos un campo")
            continue
        for campo, valor in esperado.items():
            if campo not in CAMPOS_POR_TIPO[tipo]:
                problemas.append(f"{donde}: '{campo}' no es un campo del resultado de {tipo}")
            elif campo in _CAMPOS_DE_HORARIO and valor is not None and not hora_valida(valor):
                problemas.append(f"{donde}: '{campo}' tiene que ser ISO con offset o null")
            elif campo == "event_positions":
                bien = isinstance(valor, list) and all(
                    isinstance(rol, dict) and {"position", "quantity"} <= set(rol) <= _CAMPOS_DE_ROL
                    for rol in valor
                )
                if not bien:
                    problemas.append(f"{donde}: 'event_positions' es una lista de roles")
            elif isinstance(valor, dict) and not (
                set(valor) == {"uno_de"} and isinstance(valor["uno_de"], list) and valor["uno_de"]
            ):
                problemas.append(f"{donde}: '{campo}': un objeto sólo puede ser {{'uno_de': [...]}}")
    return problemas


def _sin_acentos(texto: str) -> str:
    plano = unicodedata.normalize("NFD", texto.lower())
    return "".join(c for c in plano if unicodedata.category(c) != "Mn").strip()


def _instante(valor: Any) -> Any:
    try:
        return datetime.fromisoformat(valor) if isinstance(valor, str) else valor
    except ValueError:
        return valor


def coincide(campo: str, esperado: Any, obtenido: Any) -> bool:
    if isinstance(esperado, dict) and "uno_de" in esperado:
        return any(coincide(campo, opcion, obtenido) for opcion in esperado["uno_de"])
    if campo in _CAMPOS_DE_HORARIO:
        return _instante(esperado) == _instante(obtenido)
    if campo in _CAMPOS_DE_NOMBRE and isinstance(esperado, str) and isinstance(obtenido, str):
        return _sin_acentos(esperado) == _sin_acentos(obtenido)
    if campo == "positions":
        return set(esperado or []) == set(obtenido or [])
    if campo == "event_positions":
        roles = {rol["position"]: rol for rol in (obtenido or [])}
        return len(roles) == len(esperado) and all(
            rol["position"] in roles
            and all(roles[rol["position"]].get(clave) == valor for clave, valor in rol.items())
            for rol in esperado
        )
    return esperado == obtenido


async def _interpretar(caso: dict) -> dict:
    if caso["tipo"] == "turno":
        return asdict(await gemini.parse_shift_text(caso["texto"]))
    if caso["tipo"] == "comercio":
        return asdict(await gemini.interpret_assistant_query(caso["texto"], caso.get("contexto")))
    return asdict(await gemini.interpret_worker_shift_query(caso["texto"]))


async def correr(casos: list[dict], ahora_por_defecto: str, pausa: float) -> int:
    reloj_real = gemini.now_art
    aciertos = campos = casos_enteros = 0
    try:
        for n, caso in enumerate(casos):
            if n:
                await asyncio.sleep(pausa)
            ahora = datetime.fromisoformat(caso.get("ahora", ahora_por_defecto))
            gemini.now_art = lambda ahora=ahora: ahora
            try:
                obtenido = await _interpretar(caso)
            except GeminiRequestError as exc:
                print(f"ERROR  {caso['id']}: {type(exc).__name__} {exc}")
                campos += len(caso["esperado"])
                continue
            fallas = [
                f"{campo}: esperaba {esperado!r}, vino {obtenido.get(campo)!r}"
                for campo, esperado in caso["esperado"].items()
                if not coincide(campo, esperado, obtenido.get(campo))
            ]
            total = len(caso["esperado"])
            campos += total
            aciertos += total - len(fallas)
            casos_enteros += not fallas
            print(f"{'OK    ' if not fallas else 'FALLA '} {caso['id']} ({total - len(fallas)}/{total})")
            for falla in fallas:
                print(f"         {falla}")
    finally:
        gemini.now_art = reloj_real
    print(
        f"\nTotal: {casos_enteros}/{len(casos)} casos enteros, {aciertos}/{campos} campos "
        f"(modelo {settings.gemini_model}, {len(casos)} llamadas)."
    )
    return 0 if casos_enteros == len(casos) else 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
    parser.add_argument("--max", type=int, default=12, help="casos por corrida (tope 40)")
    parser.add_argument("--desde", type=int, default=0, help="saltear los primeros N casos")
    parser.add_argument("--tipo", choices=sorted(CAMPOS_POR_TIPO), help="sólo los de este tipo")
    parser.add_argument("--pausa", type=float, default=7.0, help="segundos entre llamadas")
    parser.add_argument("--listar", action="store_true", help="mostrar los casos sin llamar")
    args = parser.parse_args(argv)

    ahora, casos = cargar_casos()
    problemas = validar_casos(ahora, casos)
    if problemas:
        print("El archivo de casos está mal formado:\n- " + "\n- ".join(problemas))
        return 2
    if args.tipo:
        casos = [c for c in casos if c["tipo"] == args.tipo]
    casos = casos[max(args.desde, 0) :][: max(1, min(args.max, MAX_CASOS_POR_CORRIDA))]

    if args.listar:
        for caso in casos:
            print(f"{caso['tipo']:<11}{caso['id']}: {caso['texto']}")
        return 0
    con_claude = settings.ai_provider == "claude"
    if not gemini.ia_configurada():
        clave = "ANTHROPIC_API_KEY" if con_claude else "GEMINI_API_KEY"
        print(f"Falta {clave} en el entorno: esto llama al proveedor real.")
        return 2
    pausa = max(args.pausa, MIN_PAUSA_SEGUNDOS)
    quien = f"Claude real ({settings.anthropic_model})" if con_claude else f"Gemini real ({settings.gemini_model})"
    print(f"{len(casos)} llamadas a {quien}, una cada {pausa:g} s.\n")
    return asyncio.run(correr(casos, ahora, pausa))


if __name__ == "__main__":
    sys.exit(main())
