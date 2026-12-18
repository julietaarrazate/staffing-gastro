"""Los orígenes que el backend de producción acepta (`CORS_ORIGINS` en
`render.yaml`) son sólo los dominios propios: nada de publicaciones de prueba,
comodines ni `localhost`. Cada origen de más es un origen de más en la lista de
confianza de la sesión y de los WebSocket."""

from pathlib import Path
from urllib.parse import urlparse

RENDER_YAML = Path(__file__).resolve().parents[2] / "render.yaml"
DOMINIOS_PROPIOS = {"oido.com.ar", "www.oido.com.ar"}


def _cors_origins_de_produccion() -> list[str]:
    lineas = RENDER_YAML.read_text(encoding="utf-8").splitlines()
    for i, linea in enumerate(lineas):
        if linea.strip() == "- key: CORS_ORIGINS":
            valor = lineas[i + 1].strip()
            assert valor.startswith("value:"), valor
            return [o.strip() for o in valor.removeprefix("value:").split(",") if o.strip()]
    raise AssertionError("render.yaml no define CORS_ORIGINS")


def test_cors_de_produccion_solo_dominios_propios_con_https():
    origenes = _cors_origins_de_produccion()
    assert origenes, "CORS_ORIGINS no puede quedar vacío"
    for origen in origenes:
        partes = urlparse(origen)
        assert partes.scheme == "https", origen
        assert "*" not in origen, origen
        assert partes.hostname in DOMINIOS_PROPIOS, origen
