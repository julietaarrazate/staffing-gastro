"""URLs que carga el usuario: sólo `https://` (auditoría 2026-10-14)."""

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


# --- Foto, logo y portada: sólo la cuenta propia de Cloudinary (2026-12-18) ---

NUBE = "staffya-test"
IMAGEN_OK = f"https://res.cloudinary.com/{NUBE}/image/upload/v1/perfil.jpg"
IMAGENES_AJENAS = [
    "https://ejemplo.com/foto.jpg",
    f"https://res.cloudinary.com.evil.com/{NUBE}/image/upload/foto.jpg",
    f"https://evil.com/res.cloudinary.com/{NUBE}/foto.jpg",
    f"https://res.cloudinary.com@evil.com/{NUBE}/foto.jpg",
    f"https://res.cloudinary.com:8443/{NUBE}/image/upload/foto.jpg",
    f"https://res.cloudinary.com./{NUBE}/image/upload/foto.jpg",
    f"https://user:pass@res.cloudinary.com/{NUBE}/image/upload/foto.jpg",
    f"https://res.cloudinary.com\\@evil.com/{NUBE}/foto.jpg",
    f"https://res.cloudinary.com/otra-nube/image/upload/foto.jpg",
    f"https://res.cloudinary.com/{NUBE}-otra/image/upload/foto.jpg",
    f"https://res.cloudinary.com/{NUBE.upper()}/image/upload/foto.jpg",
    "https://res.cloudinary.com/",
    "https://res.cloudinary.com",
    f"https://res.cloudinary.com/{NUBE}/foto.jpg\n.evil",
]


@pytest.fixture
def nube(monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "cloudinary_cloud_name", NUBE)


@pytest.mark.parametrize("url", IMAGENES_AJENAS)
def test_foto_logo_y_portada_rechazan_lo_que_no_es_de_nuestra_nube(nube, url):
    with pytest.raises(ValidationError):
        WorkerProfileInput(photo_url=url)
    with pytest.raises(ValidationError):
        CompanyProfileInput(name="Bar", logo_url=url)
    with pytest.raises(ValidationError):
        CompanyProfileInput(name="Bar", cover_photo_url=url)


def test_foto_logo_y_portada_aceptan_la_nube_propia(nube):
    assert WorkerProfileInput(photo_url=IMAGEN_OK).photo_url == IMAGEN_OK
    assert CompanyProfileInput(name="Bar", logo_url=IMAGEN_OK).logo_url == IMAGEN_OK
    assert CompanyProfileInput(name="Bar", cover_photo_url=IMAGEN_OK).cover_photo_url == IMAGEN_OK


def test_el_link_del_cv_pegado_a_mano_no_exige_cloudinary(nube):
    link = "https://drive.google.com/file/d/abc/view"
    assert WorkerProfileInput(cv_url=link).cv_url == link


def test_sin_nube_configurada_rige_solo_https(monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "cloudinary_cloud_name", "")
    assert WorkerProfileInput(photo_url="https://ejemplo.com/f.jpg").photo_url
