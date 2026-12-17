#!/usr/bin/env python3
"""Compara dos corridas guardadas de `correr.py` (antes y después de un cambio
en las instrucciones). Sin modelo.

    python3 tools/evals-agentes/comparar.py revisor/referencia-2026-12-17 revisor/<otra>

Cada argumento es una carpeta de `resultados/` (o su ruta). Compara sólo los
casos que están en las dos y dice cuántos de N resolvía y cuántos resuelve.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

RESULTADOS = Path(__file__).resolve().parent / "resultados"


def cargar(arg: str) -> dict:
    carpeta = Path(arg) if Path(arg).is_dir() else RESULTADOS / arg
    archivo = carpeta / "resumen.json"
    if not archivo.exists():
        sys.exit(f"No encuentro {archivo}")
    return json.loads(archivo.read_text())


def comparar(antes: dict, despues: dict) -> str:
    fa = {f["caso"]: f for f in antes["filas"]}
    fd = {f["caso"]: f for f in despues["filas"]}
    comunes = [c for c in fa if c in fd]
    ma, md = antes["meta"], despues["meta"]
    lineas = [
        f"Antes: `{ma['instrucciones']}` (huella `{ma['huella']}`, {ma['modelo']}, {ma['fecha']})",
        f"Después: `{md['instrucciones']}` (huella `{md['huella']}`, {md['modelo']}, {md['fecha']})",
    ]
    if ma["base"] != md["base"]:
        lineas.append("⚠ Las dos corridas usaron casos sobre bases distintas: no son comparables.")
    if ma["modelo"] != md["modelo"]:
        lineas.append("⚠ Cambió el modelo además de las instrucciones.")
    lineas += [
        "",
        "| Caso | Tipo | Antes | Después | Cambio |",
        "|---|---|---|---|---|",
    ]
    for c in comunes:
        a, d = fa[c], fd[c]
        cambio = ""
        if a["resuelto"] != d["resuelto"]:
            cambio = "**mejoró**" if d["resuelto"] else "**empeoró**"
        lineas.append(
            f"| {c} | {a['tipo']} | {a['aciertos']}/{a['repeticiones']} | "
            f"{d['aciertos']}/{d['repeticiones']} | {cambio} |")
    ra = sum(fa[c]["resuelto"] for c in comunes)
    rd = sum(fd[c]["resuelto"] for c in comunes)
    fpa = sum(fa[c]["falsos_positivos"] for c in comunes)
    fpd = sum(fd[c]["falsos_positivos"] for c in comunes)
    lineas += [
        "",
        f"**Resolvía {ra} de {len(comunes)}; resuelve {rd} de {len(comunes)}.** "
        f"Falsos positivos: {fpa} → {fpd}.",
    ]
    solo = sorted(set(fa) ^ set(fd))
    if solo:
        lineas.append(f"Casos que están en una sola de las dos (no se comparan): {', '.join(solo)}.")
    return "\n".join(lineas) + "\n"


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    print(comparar(cargar(sys.argv[1]), cargar(sys.argv[2])))


if __name__ == "__main__":
    main()
