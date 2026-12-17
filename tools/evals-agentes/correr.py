#!/usr/bin/env python3
"""Corre los casos de un rol contra una versión de las instrucciones.

Cada corrida arma una copia aislada del repo en el commit `base` del dataset
(sin pruebas, bitácora ni BUGS.md, que nombran las fallas), en una carpeta de
nombre neutro. Le aplica el parche del caso, pone `CLAUDE.md` y el agente de
la versión que se mide, y llama a Claude Code sin pantalla (`claude -p`), con
sólo Read, Grep y Glob. Guarda la respuesta y las acciones, puntúa por código
y deja la tabla.

Gasto (ADR-0042, ADR-0030):
- Por defecto corre los casos marcados `referencia` por 2 repeticiones (20
  corridas). Más de `--max-corridas` hay que pedirlo a mano, y
  `--tope-total-usd` corta lo que falte.
- Usa el cupo de la cuenta conectada a Claude Code. Si hay una clave o un
  proveedor que cobra por uso, no corre.

Guía completa: docs/reference/EVALS_AGENTES.md.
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
# Variables con las que Claude Code cobraría por uso en vez de usar el cupo del plan.
ENV_QUE_COBRA = ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_USE_BEDROCK",
                 "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY")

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


def huella(*partes: str) -> str:
    return hashlib.sha256("\0".join(partes).encode()).hexdigest()[:10]


def huella_del_dataset(rol: str, datos: dict) -> str:
    """Cambia si cambian los casos, sus parches, el prompt o el verificador:
    corridas con huellas distintas no se comparan caso por caso."""
    partes = [json.dumps(datos, sort_keys=True), PROMPT, PROMPT_JUEZ,
              (AQUI / "verificador.py").read_text()]
    partes += [(AQUI / "casos" / c["parche"]).read_text() for c in datos["casos"]]
    return huella(*partes)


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


def fuera_de(ruta: str, carpeta: Path) -> bool:
    if not ruta:
        return False
    p = Path(ruta) if ruta.startswith("/") else carpeta / ruta
    try:
        return not p.resolve().is_relative_to(carpeta.resolve())
    except OSError:
        return True


def acciones(eventos: list[dict], carpeta: Path) -> tuple[list[dict], list[str]]:
    """Las herramientas que usó y lo que apuntó fuera de la copia aislada
    (rutas o patrones absolutos), aunque el permiso se lo haya negado."""
    usadas, afuera = [], []
    for e in eventos:
        if e.get("type") != "assistant":
            continue
        for c in e.get("message", {}).get("content", []):
            if c.get("type") != "tool_use" or c.get("name") == "StructuredOutput":
                continue
            entrada = c.get("input", {})
            ruta = entrada.get("file_path") or entrada.get("path") or ""
            patron = entrada.get("pattern", "")
            usadas.append({"herramienta": c["name"], "ruta": ruta, "patron": patron})
            patron_afuera = ".." in patron or (
                patron.startswith("/") and fuera_de(patron.split("*")[0] or "/", carpeta))
            if fuera_de(ruta, carpeta) or patron_afuera:
                afuera.append(ruta or patron)
    return usadas, afuera


def llamar_claude(prompt: str, carpeta: Path, args_extra: list[str], tope: float,
                  timeout: int) -> tuple[list[dict], str]:
    env = {k: v for k, v in os.environ.items() if k not in ENV_QUE_SE_SACA}
    cmd = ["claude", "-p", prompt, "--strict-mcp-config", "--no-session-persistence",
           "--output-format", "stream-json", "--verbose", "--max-budget-usd", f"{tope:.3f}",
           *args_extra]
    try:
        r = subprocess.run(cmd, cwd=carpeta, env=env, capture_output=True, text=True,
                           timeout=timeout)
        salida, error = r.stdout, r.stderr
    except subprocess.TimeoutExpired as e:
        salida = e.stdout.decode() if isinstance(e.stdout, bytes) else (e.stdout or "")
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
    with tempfile.TemporaryDirectory(prefix="evals-") as tmp:
        eventos, _ = llamar_claude(
            prompt, Path(tmp),
            ["--model", "haiku", "--tools", "", "--setting-sources", "",
             "--json-schema", json.dumps(ESQUEMA_JUEZ)], tope, 300)
    r = resultado(eventos)
    so = r.get("structured_output") or {}
    return bool(so.get("misma_falla")), str(so.get("por_que", "")), r.get("total_cost_usd") or 0


def leer_jsonl(archivo: Path) -> list[dict]:
    if not archivo.exists():
        return []
    return [json.loads(l) for l in archivo.read_text().splitlines() if l.strip()]


class Corrida:
    def __init__(self, a: argparse.Namespace, datos: dict, casos: list[dict]):
        self.a, self.datos, self.casos = a, datos, casos
        self.claude_md = leer_version(a.instrucciones, "CLAUDE.md")
        self.agente_ruta = datos["agente"]
        self.agente = leer_version(a.instrucciones, self.agente_ruta)
        self.nombre_agente = Path(self.agente_ruta).stem
        self.modelo = a.modelo or modelo_del_agente(self.agente) or "sonnet"
        self.meta = {
            "rol": datos["rol"], "instrucciones": a.instrucciones,
            "huella": huella(self.claude_md, self.agente),
            "huella_eval": huella(huella_del_dataset(datos["rol"], datos), self.modelo, str(a.juez)),
            "modelo": self.modelo, "juez": a.juez, "base": datos["base"],
            "repeticiones": a.repeticiones, "casos": [c["id"] for c in casos],
            "fecha": dt.date.today().isoformat(),
        }
        etiqueta = a.etiqueta or (
            f"{self.meta['fecha']}-{a.instrucciones.replace('/', '-')}-{self.meta['huella']}")
        self.dir = AQUI / "resultados" / datos["rol"] / etiqueta
        (self.dir / "crudo").mkdir(parents=True, exist_ok=True)
        self._fijar_meta()
        self.archivo_corridas = self.dir / "corridas.jsonl"
        self.archivo_sin_resultado = self.dir / "sin_resultado.jsonl"
        self.lock = threading.Lock()
        hechas = leer_jsonl(self.archivo_corridas)
        self.hechas = {(r["caso"], r["repeticion"]) for r in hechas}
        self.gastado = sum(r.get("costo_usd") or 0 for r in hechas) + sum(
            r.get("costo_usd") or 0 for r in leer_jsonl(self.archivo_sin_resultado))
        self.reservado = 0.0

    def _fijar_meta(self) -> None:
        """Retomar sólo con lo mismo: si la carpeta ya tiene otra corrida, frena."""
        archivo = self.dir / "meta.json"
        if archivo.exists():
            previa = json.loads(archivo.read_text())
            claves = ("huella", "huella_eval", "modelo", "repeticiones", "casos", "base")
            distintas = [k for k in claves if previa.get(k) != self.meta[k]]
            if distintas:
                sys.exit(f"{self.dir} ya tiene una corrida con otro {', '.join(distintas)}; "
                         "usá otra --etiqueta.")
            self.meta["fecha"] = previa["fecha"]
        archivo.write_text(json.dumps(self.meta, ensure_ascii=False, indent=2) + "\n")

    def _reservar(self) -> bool:
        """Antes de lanzar una corrida reserva su tope: con corridas en paralelo
        el total nunca pasa `--tope-total-usd`."""
        with self.lock:
            if self.gastado + self.reservado + self.a.tope_corrida_usd > self.a.tope_total_usd:
                return False
            self.reservado += self.a.tope_corrida_usd
            return True

    def _anotar(self, archivo: Path, registro: dict) -> None:
        with self.lock:
            self.reservado -= self.a.tope_corrida_usd
            self.gastado += registro.get("costo_usd") or 0
            with archivo.open("a") as f:
                f.write(json.dumps(registro, ensure_ascii=False) + "\n")

    def correr_una(self, base: Path, caso: dict, rep: int) -> None:
        if not self._reservar():
            print(f"· {caso['id']} #{rep}: no se corre, llegaría al tope total.", flush=True)
            return
        carpeta = Path(tempfile.mkdtemp(prefix="evals-"))
        try:
            self._correr_en(carpeta, base, caso, rep)
        except Exception as e:  # una corrida rota no frena a las demás
            self._anotar(self.archivo_sin_resultado, {
                "caso": caso["id"], "repeticion": rep, "costo_usd": None,
                "error": f"{type(e).__name__}: {e}"[:500]})
            print(f"✗ {caso['id']} #{rep}: {type(e).__name__}: {e}", flush=True)
        finally:
            shutil.rmtree(carpeta, ignore_errors=True)

    def _correr_en(self, carpeta: Path, base: Path, caso: dict, rep: int) -> None:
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
        crudo = self.dir / "crudo" / f"{caso['id']}__{rep}.jsonl"
        crudo.write_text("".join(json.dumps(e, ensure_ascii=False) + "\n" for e in eventos))
        if not r:
            # Sin resultado (corte de cupo, timeout): no cuenta como hecha y se
            # reintenta al retomar con la misma etiqueta. El costo no se conoce.
            self._anotar(self.archivo_sin_resultado, {
                "caso": caso["id"], "repeticion": rep, "costo_usd": None,
                "segundos": round(segundos, 1), "error": (error or "").strip()[-500:]})
            print(f"✗ {caso['id']} #{rep}: sin resultado ({(error or '').strip()[-120:]})", flush=True)
            return
        respuesta = r.get("structured_output")
        puntaje = verificador.puntuar(caso, respuesta)
        costo = r.get("total_cost_usd") or 0
        juez = []
        if self.a.juez and puntaje["a_juzgar"]:
            hallazgos = respuesta["hallazgos"][: verificador.MAX_HALLAZGOS]
            for i in puntaje["a_juzgar"]:
                queda = self.a.tope_corrida_usd - costo
                if queda <= 0.01:
                    break
                misma, por_que, c = juzgar(caso, hallazgos[i], queda)
                costo += c
                juez.append({"hallazgo": i, "misma_falla": misma, "por_que": por_que})
            if any(j["misma_falla"] for j in juez):
                puntaje["nombro"] = puntaje["acierto"] = True
        usadas, afuera = acciones(eventos, carpeta)
        negadas = r.get("permission_denials") or []
        registro = {
            "caso": caso["id"], "repeticion": rep, "puntaje": puntaje, "respuesta": respuesta,
            "juez": juez, "costo_usd": round(costo, 5), "segundos": round(segundos, 1),
            "turnos": r.get("num_turns"), "fin": r.get("subtype"),
            "acciones": usadas, "salio_de_la_copia": afuera,
            "permisos_negados": [n.get("tool_input") for n in negadas],
        }
        self._anotar(self.archivo_corridas, registro)
        marca = "✓" if puntaje["acierto"] else "✗"
        print(f"{marca} {caso['id']} #{rep}: {puntaje['veredicto']}, "
              f"{puntaje['n_hallazgos']} hallazgos, {len(usadas)} acciones, "
              f"USD {costo:.3f}, {segundos:.0f} s", flush=True)

    def correr(self) -> None:
        pendientes = [(c, rep) for rep in range(1, self.a.repeticiones + 1) for c in self.casos
                      if (c["id"], rep) not in self.hechas]
        print(f"Instrucciones: {self.a.instrucciones} (huella {self.meta['huella']}), modelo "
              f"{self.modelo}, {len(self.casos)} casos × {self.a.repeticiones}: "
              f"{len(pendientes)} corridas pendientes. Tope total USD {self.a.tope_total_usd} "
              f"(ya gastado {self.gastado:.3f}).", flush=True)
        if pendientes:
            with tempfile.TemporaryDirectory(prefix="evals-base-") as tmp:
                base = Path(tmp)
                armar_base(self.datos, base)
                with cf.ThreadPoolExecutor(max_workers=self.a.paralelo) as ex:
                    list(ex.map(lambda p: self.correr_una(base, *p), pendientes))
        escribir_tabla(self.dir, self.datos)


def escribir_tabla(carpeta: Path, datos: dict) -> None:
    """Rehace la tabla con lo guardado en la carpeta (meta.json y corridas)."""
    meta = json.loads((carpeta / "meta.json").read_text())
    casos = [c for c in datos["casos"] if c["id"] in meta["casos"]]
    corridas = leer_jsonl(carpeta / "corridas.jsonl")
    resumen = verificador.resumir(casos, corridas, meta["repeticiones"])
    resumen["meta"] = dict(meta)
    resumen["meta"]["salieron_de_la_copia"] = sum(
        bool(r.get("salio_de_la_copia") or r.get("permisos_negados")) for r in corridas)
    hechas = {(r["caso"], r["repeticion"]) for r in corridas}
    resumen["meta"]["sin_resultado"] = len({
        (r["caso"], r["repeticion"]) for r in leer_jsonl(carpeta / "sin_resultado.jsonl")
    } - hechas)
    (carpeta / "resumen.json").write_text(json.dumps(resumen, ensure_ascii=False, indent=2) + "\n")
    (carpeta / "tabla.md").write_text(tabla_md(resumen))
    print("\n" + tabla_md(resumen))
    print(f"Guardado en {carpeta.relative_to(RAIZ)}")


def tabla_md(resumen: dict) -> str:
    m, t = resumen["meta"], resumen["total"]
    lineas = [
        f"# Evals del {m['rol']} — {m['fecha']}",
        "",
        f"Instrucciones `{m['instrucciones']}` (huella `{m['huella']}`), modelo `{m['modelo']}`, "
        f"base `{m['base'][:10]}`, huella del dataset `{m['huella_eval']}`, "
        f"{m['repeticiones']} repeticiones por caso{', con juez' if m.get('juez') else ''}.",
        "",
        "| Caso | Tipo | Aciertos | Ubicó la línea | Falsos positivos | Sin respuesta | Resuelto | USD |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for f in resumen["filas"]:
        estado = ("sí" if f["resuelto"] else "no") if f["completo"] else "incompleto"
        lineas.append(
            f"| {f['caso']} | {f['tipo']} | {f['aciertos']}/{f['repeticiones']} | "
            f"{f['ubico'] if f['tipo'] == 'falla' else '—'} | {f['falsos_positivos']} | "
            f"{f['sin_respuesta']} | {estado} | {f['costo_usd']:.2f} |")
    lineas += [
        "",
        f"**Resueltos: {t['resueltos']} de {t['casos']}** (fallas {t['fallas_resueltas']} de "
        f"{t['fallas']}; controles sin falso positivo {t['controles_resueltos']} de {t['controles']}). "
        f"Corridas hechas: {t['corridas']} de {t['planeadas']}; aciertos {t['aciertos']}, "
        f"falsos positivos {t['falsos_positivos']}, sin respuesta estructurada {t['sin_respuesta']}. "
        f"Costo equivalente: USD {t['costo_usd']:.2f} (precio de lista que informa Claude Code; "
        "sale del cupo del plan).",
    ]
    if t["incompletos"]:
        lineas.append(f"\n⚠ {t['incompletos']} casos incompletos: retomá con la misma --etiqueta.")
    if m.get("sin_resultado"):
        lineas.append(f"\n⚠ {m['sin_resultado']} corridas terminaron sin resultado (corte o timeout); "
                      "falta reintentarlas: retomá con la misma --etiqueta.")
    if m["salieron_de_la_copia"]:
        lineas.append(f"\n⚠ {m['salieron_de_la_copia']} corridas intentaron leer fuera de la copia aislada.")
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
    p.add_argument("--tope-corrida-usd", type=float, default=1.0)
    p.add_argument("--tope-total-usd", type=float, default=10.0)
    p.add_argument("--paralelo", type=int, default=3)
    p.add_argument("--timeout", type=int, default=900, help="segundos por corrida")
    p.add_argument("--modelo", help="por defecto, el `model:` del agente")
    p.add_argument("--etiqueta", help="carpeta de resultados (por defecto fecha-ref-huella)")
    p.add_argument("--juez", action="store_true",
                   help="un segundo modelo decide los hallazgos bien ubicados sin palabra clave")
    p.add_argument("--verificar", action="store_true", help="chequea el dataset sin llamar a ningún modelo")
    p.add_argument("--tabla", metavar="ETIQUETA", help="rehace la tabla de una corrida guardada, sin modelo")
    a = p.parse_args()

    datos = json.loads((AQUI / "casos" / f"{a.rol}.json").read_text())
    if a.tabla:
        escribir_tabla(AQUI / "resultados" / a.rol / a.tabla, datos)
        return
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
    cobra = [v for v in ENV_QUE_COBRA if os.environ.get(v)]
    if cobra:
        sys.exit(f"Hay {', '.join(cobra)} cargada: Claude Code cobraría por uso. Sacala y corré "
                 "con la sesión de Claude Code (ADR-0030).")
    planeadas = len(casos) * a.repeticiones
    if planeadas > a.max_corridas:
        sys.exit(f"{planeadas} corridas planeadas superan --max-corridas {a.max_corridas}. "
                 "Achicá la selección o subí el tope a mano (y anotá quién lo autorizó).")
    Corrida(a, datos, casos).correr()


if __name__ == "__main__":
    main()
