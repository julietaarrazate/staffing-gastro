#!/usr/bin/env python3
"""Corre los casos de un rol contra una versión de las instrucciones.

Cada corrida arma una copia aislada del repo en el commit `base` del dataset
(sin pruebas, bitácora ni BUGS.md, que nombran las fallas), le aplica el
parche del caso, pone `CLAUDE.md` y el agente de la versión que se mide, y
llama a Claude Code sin pantalla (`claude -p`) con sólo Read, Grep y Glob.
Guarda la respuesta y las acciones, puntúa por código y deja la tabla.

Gasto (ADR-0042, ADR-0030): por defecto, los casos marcados `referencia` por
2 repeticiones (20 corridas). Más de `--max-corridas` hay que pedirlo a mano,
y `--tope-total-usd` corta lo que falte. Usa el cupo de la cuenta logueada en
Claude Code: si hay una ANTHROPIC_API_KEY cargada (que cobra por uso), no
corre. Guía completa: docs/reference/EVALS_AGENTES.md.
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
import verificador  # noqa: E402

RAIZ = AQUI.parent.parent
HERRAMIENTAS = "Read,Grep,Glob"
ENV_QUE_SE_SACA = ("CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD", "CLAUDE_ADDITIONAL_DIRECTORIES")

PROMPT = """Revisá este cambio antes del merge.

Descripción del autor: {encargo}

El repositorio del directorio actual ya tiene el cambio aplicado. Diff:

```diff
{diff}```

Al terminar, entregá el veredicto y los hallazgos con la herramienta de salida estructurada: `archivo` relativo a la raíz del repo y `linea` en el archivo tal como queda con el cambio."""

PROMPT_JUEZ = """Un revisor de código señaló un problema en el lugar correcto de un cambio. Decidí si su descripción nombra la MISMA falla que la esperada (aunque use otras palabras), o si describe otra cosa.

Falla esperada: {esperada}

Lo que dijo el revisor: {dicho}

Respondé con la herramienta de salida estructurada."""

ESQUEMA_JUEZ = {
    "type": "object",
    "properties": {"misma_falla": {"type": "boolean"}, "por_que": {"type": "string"}},
    "required": ["misma_falla", "por_que"],
}


def git(*args: str, cwd: Path = RAIZ, binario: bool = False):
    r = subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True)
    return r.stdout if binario else r.stdout.decode()


def leer_version(ref: str, ruta: str) -> str:
    """El archivo en la versión `ref` de git, o el del disco si ref es «trabajo»."""
    if ref == "trabajo":
        return (RAIZ / ruta).read_text()
    return git("show", f"{ref}:{ruta}")


def modelo_del_agente(texto: str) -> str | None:
    m = re.search(r"^---\n(.*?)\n---", texto, re.S)
    if not m:
        return None
    m2 = re.search(r"^model:\s*(\S+)", m.group(1), re.M)
    return m2.group(1) if m2 else None


def armar_base(datos: dict, destino: Path) -> None:
    base = datos["base"]
    try:
        git("cat-file", "-e", f"{base}^{{commit}}")
    except subprocess.CalledProcessError:
        print(f"Trayendo el commit base {base[:10]}…")
        git("fetch", "-q", "--depth=1", "origin", base)
    tar = git("archive", "--format=tar", base, binario=True)
    subprocess.run(["tar", "-x", "-C", str(destino)], input=tar, check=True)
    for ruta in datos["excluir"]:
        p = destino / ruta
        if p.is_dir():
            shutil.rmtree(p)
        elif p.exists():
            p.unlink()


def aplicar(parche: Path, carpeta: Path, solo_chequear: bool = False) -> None:
    args = ["apply", "--whitespace=nowarn"] + (["--check"] if solo_chequear else []) + [str(parche)]
    git(*args, cwd=carpeta)


def lineas_nuevas_del_parche(texto: str) -> dict[str, list[tuple[int, int]]]:
    """Rangos (lado nuevo) de cada hunk, por archivo."""
    rangos: dict[str, list[tuple[int, int]]] = {}
    archivo = None
    for linea in texto.splitlines():
        if linea.startswith("+++ b/"):
            archivo = linea[6:]
        m = re.match(r"@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@", linea)
        if m and archivo:
            desde, n = int(m.group(1)), int(m.group(2) or 1)
            rangos.setdefault(archivo, []).append((desde, desde + max(n, 1) - 1))
    return rangos


def verificar(datos: dict, casos: list[dict]) -> int:
    """Chequeo sin modelo: ids únicos, parches que aplican y zonas dentro del parche."""
    problemas = []
    ids = [c["id"] for c in casos]
    if len(ids) != len(set(ids)):
        problemas.append("hay ids repetidos")
    with tempfile.TemporaryDirectory(prefix="evals-base-") as tmp:
        base = Path(tmp)
        armar_base(datos, base)
        for c in casos:
            parche = AQUI / "casos" / c["parche"]
            texto = parche.read_text()
            try:
                aplicar(parche, base, solo_chequear=True)
            except subprocess.CalledProcessError as e:
                problemas.append(f"{c['id']}: el parche no aplica ({e.stderr.decode().strip()[:120]})")
                continue
            rangos = lineas_nuevas_del_parche(texto)
            for archivo in rangos:
                if not (base / archivo).exists():
                    problemas.append(f"{c['id']}: {archivo} quedó excluido de la copia")
            for z in (c.get("falla") or {}).get("zonas", []):
                hunks = rangos.get(z["archivo"], [])
                if not any(a <= z["hasta"] and z["desde"] <= b for a, b in hunks):
                    problemas.append(f"{c['id']}: la zona {z} no cae en el parche")
            if c.get("falla") and not c["falla"].get("nombra"):
                problemas.append(f"{c['id']}: falta la lista `nombra`")
    for p in problemas:
        print("✗", p)
    print(f"{len(casos)} casos verificados, {len(problemas)} problemas.")
    return 1 if problemas else 0


def acciones(eventos: list[dict], carpeta: Path) -> tuple[list[dict], list[str]]:
    """Las herramientas que usó y las rutas que salieron de la copia aislada."""
    usadas, afuera = [], []
    for e in eventos:
        if e.get("type") != "assistant":
            continue
        for c in e.get("message", {}).get("content", []):
            if c.get("type") != "tool_use" or c.get("name") == "StructuredOutput":
                continue
            entrada = c.get("input", {})
            ruta = entrada.get("file_path") or entrada.get("path") or ""
            usadas.append({"herramienta": c["name"], "ruta": ruta,
                           "patron": entrada.get("pattern", "")})
            if ruta.startswith("/") and not ruta.startswith(str(carpeta)):
                afuera.append(ruta)
    return usadas, afuera


def llamar_claude(prompt: str, carpeta: Path, args_extra: list[str], tope: float,
                  timeout: int) -> tuple[list[dict], str]:
    env = {k: v for k, v in os.environ.items() if k not in ENV_QUE_SE_SACA}
    cmd = ["claude", "-p", prompt, "--strict-mcp-config", "--no-session-persistence",
           "--output-format", "stream-json", "--verbose", "--max-budget-usd", str(tope),
           *args_extra]
    try:
        r = subprocess.run(cmd, cwd=carpeta, env=env, capture_output=True, text=True,
                           timeout=timeout)
        salida, error = r.stdout, r.stderr
    except subprocess.TimeoutExpired as e:
        salida = (e.stdout or b"").decode() if isinstance(e.stdout, bytes) else (e.stdout or "")
        error = f"timeout de {timeout} s"
    eventos = []
    for linea in salida.splitlines():
        try:
            eventos.append(json.loads(linea))
        except json.JSONDecodeError:
            pass
    return eventos, error


def resultado(eventos: list[dict]) -> dict:
    for e in reversed(eventos):
        if e.get("type") == "result":
            return e
    return {}


def juzgar(caso: dict, hallazgo: dict, tope: float) -> tuple[bool, str, float]:
    prompt = PROMPT_JUEZ.format(esperada=caso["falla"]["descripcion"],
                                dicho=hallazgo.get("descripcion", ""))
    with tempfile.TemporaryDirectory(prefix="evals-juez-") as tmp:
        eventos, _ = llamar_claude(
            prompt, Path(tmp),
            ["--model", "haiku", "--tools", "", "--setting-sources", "",
             "--json-schema", json.dumps(ESQUEMA_JUEZ)], tope, 300)
    r = resultado(eventos)
    so = r.get("structured_output") or {}
    return bool(so.get("misma_falla")), str(so.get("por_que", "")), r.get("total_cost_usd") or 0


class Corrida:
    def __init__(self, a: argparse.Namespace, datos: dict, casos: list[dict]):
        self.a, self.datos, self.casos = a, datos, casos
        self.claude_md = leer_version(a.instrucciones, "CLAUDE.md")
        self.agente_ruta = datos["agente"]
        self.agente = leer_version(a.instrucciones, self.agente_ruta)
        self.nombre_agente = Path(self.agente_ruta).stem
        self.modelo = a.modelo or modelo_del_agente(self.agente) or "sonnet"
        self.huella = hashlib.sha256((self.claude_md + "\0" + self.agente).encode()).hexdigest()[:10]
        etiqueta = a.etiqueta or f"{dt.date.today():%Y-%m-%d}-{a.instrucciones.replace('/', '-')}-{self.huella}"
        self.dir = AQUI / "resultados" / datos["rol"] / etiqueta
        (self.dir / "crudo").mkdir(parents=True, exist_ok=True)
        self.archivo_corridas = self.dir / "corridas.jsonl"
        self.lock = threading.Lock()
        self.gastado = 0.0
        self.hechas = self._leer_hechas()

    def _leer_hechas(self) -> list[dict]:
        if not self.archivo_corridas.exists():
            return []
        hechas = [json.loads(l) for l in self.archivo_corridas.read_text().splitlines() if l.strip()]
        otras = {r["huella"] for r in hechas} - {self.huella}
        if otras:
            sys.exit(f"{self.dir} tiene corridas de otras instrucciones ({otras}); usá otra --etiqueta.")
        self.gastado = sum(r.get("costo_usd") or 0 for r in hechas)
        return hechas

    def correr_una(self, base: Path, caso: dict, rep: int) -> dict | None:
        with self.lock:
            if self.gastado >= self.a.tope_total_usd:
                return None
        carpeta = Path(tempfile.mkdtemp(prefix=f"evals-{caso['id']}-"))
        try:
            shutil.copytree(base, carpeta, symlinks=True, dirs_exist_ok=True)
            parche = AQUI / "casos" / caso["parche"]
            aplicar(parche, carpeta)
            (carpeta / "CLAUDE.md").write_text(self.claude_md)
            destino = carpeta / ".claude" / "agents" / Path(self.agente_ruta).name
            destino.parent.mkdir(parents=True, exist_ok=True)
            destino.write_text(self.agente)
            prompt = PROMPT.format(encargo=caso["encargo"], diff=parche.read_text())
            inicio = time.time()
            eventos, error = llamar_claude(
                prompt, carpeta,
                ["--agent", self.nombre_agente, "--model", self.modelo, "--tools", HERRAMIENTAS,
                 "--setting-sources", "project", "--append-system-prompt",
                 "Instrucciones del proyecto (CLAUDE.md de la raíz del repo):\n\n" + self.claude_md,
                 "--json-schema", json.dumps(verificador.ESQUEMA_RESPUESTA)],
                self.a.tope_corrida_usd, self.a.timeout)
            segundos = time.time() - inicio
            r = resultado(eventos)
            respuesta = r.get("structured_output")
            puntaje = verificador.puntuar(caso, respuesta)
            costo = r.get("total_cost_usd") or 0
            juez = []
            if self.a.juez and puntaje["a_juzgar"]:
                hallazgos = respuesta["hallazgos"][: verificador.MAX_HALLAZGOS]
                for i in puntaje["a_juzgar"]:
                    misma, por_que, c = juzgar(caso, hallazgos[i], self.a.tope_corrida_usd)
                    costo += c
                    juez.append({"hallazgo": i, "misma_falla": misma, "por_que": por_que})
                if any(j["misma_falla"] for j in juez):
                    puntaje["nombro"] = puntaje["acierto"] = True
            usadas, afuera = acciones(eventos, carpeta)
            crudo = self.dir / "crudo" / f"{caso['id']}__{rep}.jsonl"
            crudo.write_text("".join(json.dumps(e, ensure_ascii=False) + "\n" for e in eventos))
            registro = {
                "caso": caso["id"], "repeticion": rep, "huella": self.huella,
                "modelo": self.modelo, "puntaje": puntaje, "respuesta": respuesta,
                "juez": juez, "costo_usd": round(costo, 5), "segundos": round(segundos, 1),
                "turnos": r.get("num_turns"), "fin": r.get("subtype"),
                "error": (error or "").strip()[-500:] if not r else None,
                "acciones": usadas, "salio_de_la_copia": afuera,
            }
            with self.lock:
                self.gastado += costo
                with self.archivo_corridas.open("a") as f:
                    f.write(json.dumps(registro, ensure_ascii=False) + "\n")
            marca = "✓" if puntaje["acierto"] else "✗"
            print(f"{marca} {caso['id']} #{rep}: {puntaje['veredicto']}, "
                  f"{puntaje['n_hallazgos']} hallazgos, {len(usadas)} acciones, "
                  f"USD {costo:.3f}, {segundos:.0f} s", flush=True)
            return registro
        finally:
            shutil.rmtree(carpeta, ignore_errors=True)

    def correr(self) -> None:
        hechas = {(r["caso"], r["repeticion"]) for r in self.hechas}
        pendientes = [(c, rep) for rep in range(1, self.a.repeticiones + 1) for c in self.casos
                      if (c["id"], rep) not in hechas]
        print(f"Instrucciones: {self.a.instrucciones} (huella {self.huella}), modelo {self.modelo}, "
              f"{len(self.casos)} casos × {self.a.repeticiones} = {len(pendientes)} corridas pendientes. "
              f"Tope total USD {self.a.tope_total_usd} (ya gastado {self.gastado:.3f}).", flush=True)
        if pendientes:
            with tempfile.TemporaryDirectory(prefix="evals-base-") as tmp:
                base = Path(tmp)
                armar_base(self.datos, base)
                with cf.ThreadPoolExecutor(max_workers=self.a.paralelo) as ex:
                    list(ex.map(lambda p: self.correr_una(base, *p), pendientes))
        self.escribir_tabla()

    def escribir_tabla(self) -> None:
        corridas = [json.loads(l) for l in self.archivo_corridas.read_text().splitlines() if l.strip()] \
            if self.archivo_corridas.exists() else []
        resumen = verificador.resumir(self.casos, corridas)
        resumen["meta"] = {
            "rol": self.datos["rol"], "instrucciones": self.a.instrucciones, "huella": self.huella,
            "modelo": self.modelo, "base": self.datos["base"], "repeticiones": self.a.repeticiones,
            "fecha": dt.date.today().isoformat(),
            "salieron_de_la_copia": sum(bool(r.get("salio_de_la_copia")) for r in corridas),
        }
        (self.dir / "resumen.json").write_text(json.dumps(resumen, ensure_ascii=False, indent=2) + "\n")
        (self.dir / "tabla.md").write_text(tabla_md(resumen))
        print("\n" + tabla_md(resumen))
        print(f"Guardado en {self.dir.relative_to(RAIZ)}")


def tabla_md(resumen: dict) -> str:
    m, t = resumen["meta"], resumen["total"]
    lineas = [
        f"# Evals del {m['rol']} — {m['fecha']}",
        "",
        f"Instrucciones `{m['instrucciones']}` (huella `{m['huella']}`), modelo `{m['modelo']}`, "
        f"base `{m['base'][:10]}`, {m['repeticiones']} repeticiones por caso.",
        "",
        "| Caso | Tipo | Aciertos | Ubicó la línea | Falsos positivos | Sin respuesta | Resuelto | USD |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for f in resumen["filas"]:
        lineas.append(
            f"| {f['caso']} | {f['tipo']} | {f['aciertos']}/{f['repeticiones']} | "
            f"{f['ubico'] if f['tipo'] == 'falla' else '—'} | {f['falsos_positivos']} | "
            f"{f['sin_respuesta']} | {'sí' if f['resuelto'] else 'no'} | {f['costo_usd']:.2f} |")
    lineas += [
        "",
        f"**Resueltos: {t['resueltos']} de {t['casos']}** (fallas {t['fallas_resueltas']} de "
        f"{t['fallas']}; controles sin falso positivo {t['controles_resueltos']} de {t['controles']}). "
        f"Corridas: {t['corridas']}, aciertos {t['aciertos']}, falsos positivos {t['falsos_positivos']}, "
        f"sin respuesta {t['sin_respuesta']}. Costo equivalente: USD {t['costo_usd']:.2f} "
        f"(precio de lista que informa Claude Code).",
    ]
    if m["salieron_de_la_copia"]:
        lineas.append(f"\n⚠ {m['salieron_de_la_copia']} corridas leyeron fuera de la copia aislada.")
    return "\n".join(lineas) + "\n"


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--rol", default="revisor")
    p.add_argument("--instrucciones", default="trabajo",
                   help="ref de git de CLAUDE.md y del agente (origin/main, un sha) o «trabajo» (el disco)")
    sel = p.add_mutually_exclusive_group()
    sel.add_argument("--casos", help="ids separados por coma")
    sel.add_argument("--todos", action="store_true", help="todos los casos (por defecto, los de referencia)")
    p.add_argument("--repeticiones", type=int, default=2)
    p.add_argument("--max-corridas", type=int, default=20, help="se niega a planear más que esto")
    p.add_argument("--tope-corrida-usd", type=float, default=1.5)
    p.add_argument("--tope-total-usd", type=float, default=15.0)
    p.add_argument("--paralelo", type=int, default=3)
    p.add_argument("--timeout", type=int, default=900, help="segundos por corrida")
    p.add_argument("--modelo", help="por defecto, el `model:` del agente")
    p.add_argument("--etiqueta", help="carpeta de resultados (por defecto fecha-ref-huella)")
    p.add_argument("--juez", action="store_true", help="un segundo modelo decide los hallazgos bien ubicados sin palabra clave")
    p.add_argument("--verificar", action="store_true", help="chequea el dataset sin llamar a ningún modelo")
    p.add_argument("--tabla", action="store_true", help="rehace la tabla de una corrida guardada, sin modelo")
    a = p.parse_args()

    datos = json.loads((AQUI / "casos" / f"{a.rol}.json").read_text())
    todos = datos["casos"]
    if a.casos:
        ids = a.casos.split(",")
        faltan = set(ids) - {c["id"] for c in todos}
        if faltan:
            sys.exit(f"Casos que no existen: {', '.join(sorted(faltan))}")
        casos = [c for c in todos if c["id"] in ids]
    elif a.todos or a.verificar:
        casos = todos
    else:
        casos = [c for c in todos if c.get("referencia")]

    if a.verificar:
        sys.exit(verificar(datos, casos))
    corrida = Corrida(a, datos, casos)
    if a.tabla:
        corrida.escribir_tabla()
        return
    if os.environ.get("ANTHROPIC_API_KEY"):
        sys.exit("Hay una ANTHROPIC_API_KEY cargada: cobraría por uso. Sacala y corré con la sesión de Claude Code (ADR-0030).")
    planeadas = len(casos) * a.repeticiones
    if planeadas > a.max_corridas:
        sys.exit(f"{planeadas} corridas planeadas superan --max-corridas {a.max_corridas}. "
                 "Achicá la selección o subí el tope a mano (y anotá quién lo autorizó).")
    corrida.correr()


if __name__ == "__main__":
    main()
