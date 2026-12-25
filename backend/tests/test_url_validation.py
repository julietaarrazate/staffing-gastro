"""URLs que carga el usuario: sólo `https://` (auditoría 2026-10-14)."""

from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.modules.company.api.schemas import CompanyProfileInput
from app.modules.worker.api.schemas import WorkerProfileInput

PELIGROSAS = [
    "javascript:alert(1)",
    " JavaScript:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "http://ejemplo.com/cv.pdf",
    "//ejemplo.com/cv.pdf",
    "https://",
    "cv.pdf",
]
VALIDA = "https://res.cloudinary.com/demo/raw/upload/v1/cv.pdf"


@pytest.mark.parametrize("url", PELIGROSAS)
def test_rechaza_urls_que_no_son_https(url):
    with pytest.raises(ValidationError):
        WorkerProfileInput(cv_url=url)
    with pytest.raises(ValidationError):
        WorkerProfileInput(photo_url=url)
    with pytest.raises(ValidationError):
        CompanyProfileInput(name="Bar", logo_url=url)
    with pytest.raises(ValidationError):
        CompanyProfileInput(name="Bar", cover_photo_url=url)


def test_acepta_https_y_vacio():
    assert WorkerProfileInput(cv_url=VALIDA, photo_url=None).cv_url == VALIDA
    assert CompanyProfileInput(name="Bar", logo_url=VALIDA).logo_url == VALIDA


def test_respeta_el_largo_de_la_columna():
    with pytest.raises(ValidationError):
        WorkerProfileInput(cv_url="https://x.com/" + "a" * 600)


# --- Foto, logo y portada: sólo archivos que subió la app a nuestra cuenta ---

NUBE = "staffya-test"
BASE = f"https://res.cloudinary.com/{NUBE}/image/upload"
IMAGENES_VALIDAS = [
    f"{BASE}/v1765432100/oido/perfiles/abc123_DEF-9.jpg",
    f"{BASE}/oido/portadas/portada1.png",
    f"{BASE}/v1/oido/perfiles/x.webp",
    f"{BASE}/v22/oido/perfiles/x.jpeg",
    f"{BASE}/v22/oido/portadas/x.heic",
    f"{BASE}/v22/oido/portadas/x.heif",
]
IMAGENES_AJENAS = [
    "https://ejemplo.com/foto.jpg",
    f"https://res.cloudinary.com.evil.com/{NUBE}/image/upload/v1/oido/perfiles/f.jpg",
    f"https://evil.com/res.cloudinary.com/{NUBE}/image/upload/v1/oido/perfiles/f.jpg",
    f"https://res.cloudinary.com@evil.com/{NUBE}/image/upload/v1/oido/perfiles/f.jpg",
    f"https://res.cloudinary.com:8443/{NUBE}/image/upload/v1/oido/perfiles/f.jpg",
    f"https://res.cloudinary.com./{NUBE}/image/upload/v1/oido/perfiles/f.jpg",
    f"https://user:pass@res.cloudinary.com/{NUBE}/image/upload/v1/oido/perfiles/f.jpg",
    f"https://RES.cloudinary.com/{NUBE}/image/upload/v1/oido/perfiles/f.jpg",
    f"https://res.cloudinary.com/otra-nube/image/upload/v1/oido/perfiles/f.jpg",
    f"https://res.cloudinary.com/{NUBE}-otra/image/upload/v1/oido/perfiles/f.jpg",
    f"https://res.cloudinary.com/{NUBE.upper()}/image/upload/v1/oido/perfiles/f.jpg",
    "https://res.cloudinary.com/",
    "https://res.cloudinary.com",
    f"https://res.cloudinary.com/{NUBE}",
    f"https://res.cloudinary.com/{NUBE}/",
    # Traer contenido de otro sitio, o transformar.
    f"https://res.cloudinary.com/{NUBE}/image/fetch/https://evil.com/x.png",
    f"{BASE}/l_fetch:aHR0cHM6Ly9ldmlsLmNvbS94LnBuZw==/oido/perfiles/f.jpg",
    f"{BASE}/u_fetch:abc/oido/perfiles/f.jpg",
    f"{BASE}/l_fetch:aHR0cHM6Ly9ldmlsLmNvbS94LnBuZw==/x.png",
    f"{BASE}/c_fill,w_400/v1/oido/perfiles/f.jpg",
    f"{BASE}/v1/c_fill,w_400/oido/perfiles/f.jpg",
    # Recorridos de carpeta y codificaciones.
    f"https://res.cloudinary.com/{NUBE}/../otra/image/upload/v1/oido/perfiles/f.jpg",
    f"{BASE}/v1/oido/perfiles/../../otra/f.jpg",
    f"{BASE}/v1/oido/perfiles/%2e%2e/f.jpg",
    f"{BASE}/v1/oido/perfiles/f%2ejpg",
    f"{BASE}/v1/oido//perfiles/f.jpg",
    f"{BASE}//v1/oido/perfiles/f.jpg",
    # Otro tipo de recurso, de entrega o de carpeta.
    f"https://res.cloudinary.com/{NUBE}/raw/upload/v1/oido/perfiles/f.svg",
    f"https://res.cloudinary.com/{NUBE}/video/upload/v1/oido/perfiles/f.mp4",
    f"https://res.cloudinary.com/{NUBE}/image/authenticated/v1/oido/perfiles/f.jpg",
    f"https://res.cloudinary.com/{NUBE}/image/private/v1/oido/perfiles/f.jpg",
    f"{BASE}/v1/oido/identidad/f.jpg",
    f"{BASE}/v1/oido/cv/f.jpg",
    f"{BASE}/v1/otra/carpeta/f.jpg",
    f"{BASE}/v1/f.jpg",
    # Extensiones que no son de imagen, o ninguna.
    f"{BASE}/v1/oido/perfiles/f.svg",
    f"{BASE}/v1/oido/perfiles/f.gif",
    f"{BASE}/v1/oido/perfiles/f.html",
    f"{BASE}/v1/oido/perfiles/f.jpg.html",
    f"{BASE}/v1/oido/perfiles/f",
    f"{BASE}/v1/oido/perfiles/",
    # Texto de más.
    f"{BASE}/v1/oido/perfiles/f.jpg?x=1",
    f"{BASE}/v1/oido/perfiles/f.jpg?",
    f"{BASE}/v1/oido/perfiles/f.jpg#frag",
    f"{BASE}/v1/oido/perfiles/f.jpg\\x",
    f"{BASE}/v1/oido/perfiles/f .jpg",
    f"{BASE}/v1/oido/perfiles/f.jpg\n",
    f"{BASE}/v1/oido/perfiles/f.jpg\x00",
    f"{BASE}/v1/oido/perfiles/f.jpg/",
    f"{BASE}/vabc/oido/perfiles/f.jpg",
]


@pytest.fixture
def nube(monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "cloudinary_cloud_name", NUBE)


@pytest.mark.parametrize("url", IMAGENES_AJENAS)
def test_una_imagen_nueva_que_no_es_de_nuestra_nube_se_rechaza(nube, url):
    from app.core.url import es_imagen_de_nuestra_cuenta

    assert es_imagen_de_nuestra_cuenta(url) is False


@pytest.mark.parametrize("url", IMAGENES_VALIDAS)
def test_las_imagenes_reales_de_cloudinary_se_aceptan(nube, url):
    from app.core.url import es_imagen_de_nuestra_cuenta

    assert es_imagen_de_nuestra_cuenta(url) is True


def test_valor_guardado_o_nulo_pasan_sin_mirar(nube):
    from app.core.url import imagen_cambiada_es_aceptable

    vieja, quien = "https://i.pravatar.cc/300?img=5", uuid4()
    assert imagen_cambiada_es_aceptable(vieja, vieja, quien) is True
    assert imagen_cambiada_es_aceptable(None, vieja, quien) is True
    assert imagen_cambiada_es_aceptable(vieja, None, quien) is False
    assert imagen_cambiada_es_aceptable(vieja, "https://otro.com/x.jpg", quien) is False
    # De nuestra nube pero sin la marca de quien guarda: tampoco (la propia,
    # en `test_imagenes_de_cada_cuenta.py`).
    assert imagen_cambiada_es_aceptable(IMAGENES_VALIDAS[0], vieja, quien) is False


def test_el_schema_valida_solo_https_la_regla_fuerte_va_al_cambiar(nube):
    # El schema no conoce el valor guardado: sólo pide https.
    assert WorkerProfileInput(photo_url="https://ejemplo.com/f.jpg").photo_url
    with pytest.raises(ValidationError):
        WorkerProfileInput(photo_url="http://ejemplo.com/f.jpg")


def test_el_link_del_cv_pegado_a_mano_no_exige_cloudinary(nube):
    link = "https://drive.google.com/file/d/abc/view"
    assert WorkerProfileInput(cv_url=link).cv_url == link


def test_sin_nube_configurada_rige_solo_https(monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "cloudinary_cloud_name", "")
    assert WorkerProfileInput(photo_url="https://ejemplo.com/f.jpg").photo_url


def test_sin_nube_en_produccion_se_rechaza(monkeypatch):
    """Falla cerrado: sin `CLOUDINARY_CLOUD_NAME` en producción no hay subida
    posible, así que ninguna imagen nueva es «de nuestra cuenta»."""
    from app.core.config import settings
    from app.core.url import es_imagen_de_nuestra_cuenta

    monkeypatch.setattr(settings, "cloudinary_cloud_name", "")
    monkeypatch.setattr(settings, "environment", "production")
    assert not es_imagen_de_nuestra_cuenta("https://example.com/foto.jpg")
