"""Arma los íconos de la app instalada con el isotipo nuevo (2026-12-13).

El isotipo es «oído» escrito a mano, en crema, sobre azul tinta, con un pin
tomate en lugar del punto de la «í» (lo armó Julieta; el original está en
`docs/design-system/marca/isotipo-tinta-tomate.png`). Julieta: "quiero que la
miniatura de la app se lea oído en el medio". Por eso acá se recorta la
palabra (con el pin) a su caja, se centra y se agranda hasta llenar el ícono,
sobre el mismo azul del original.

Sólo cambia el ícono de la app (pantalla de inicio, Apple, Android y la
pestaña del navegador). Los SVG de `scripts/build-isotipo-oido.py` siguen
siendo los que usa la app por dentro.

Necesita Pillow:

    python3 scripts/build-icono-app.py

Escribe en `public/`: `icon-192.png`, `icon-512.png`, `apple-icon.png`,
`icon-maskable-512.png` (la palabra entera dentro del círculo central del
80 %, que es lo que Android garantiza que no recorta) y `favicon.ico`
(16, 32 y 48 px).
"""
import math
from pathlib import Path

from PIL import Image, ImageChops

RAIZ = Path(__file__).resolve().parent.parent
PUBLIC = RAIZ / "public"
ORIGINAL = RAIZ.parent / "docs" / "design-system" / "marca" / "isotipo-tinta-tomate.png"

# El azul del original, medido en su fondo. Es también el `background_color`
# del manifiesto (`app/manifest.ts`).
TINTA = (20, 38, 138)


def palabra() -> tuple[Image.Image, Image.Image]:
    """La palabra recortada a su caja, y su máscara (lo que no es fondo)."""
    im = Image.open(ORIGINAL).convert("RGB")
    fondo = Image.new("RGB", im.size, TINTA)
    dif = ImageChops.difference(im, fondo).convert("L").point(lambda v: 255 if v > 30 else 0)
    caja = dif.getbbox()
    return im.crop(caja), dif.crop(caja)


def radio_relativo(mascara: Image.Image) -> float:
    """El punto de la palabra más lejos del centro de su caja, en unidades del
    ancho de la caja (para saber cuánto cabe dentro de un círculo)."""
    chica = mascara.resize((400, round(400 * mascara.height / mascara.width)))
    cx, cy = chica.width / 2, chica.height / 2
    datos = chica.load()
    lejos = 0.0
    for y in range(chica.height):
        for x in range(chica.width):
            if datos[x, y] > 128:
                lejos = max(lejos, math.hypot(x + 0.5 - cx, y + 0.5 - cy))
    return lejos / chica.width


def icono(lado: int, ancho_palabra: float, recorte: Image.Image) -> Image.Image:
    """Un cuadrado de `lado` con la palabra centrada, de `ancho_palabra` del lado."""
    w = round(lado * ancho_palabra)
    h = round(w * recorte.height / recorte.width)
    lienzo = Image.new("RGB", (lado, lado), TINTA)
    lienzo.paste(recorte.resize((w, h), Image.LANCZOS), ((lado - w) // 2, (lado - h) // 2))
    return lienzo


def main() -> None:
    recorte, mascara = palabra()
    # Llena el ícono como el anterior: la palabra ocupa el 84 % del ancho.
    lleno = 0.84
    icono(192, lleno, recorte).save(PUBLIC / "icon-192.png", optimize=True)
    icono(512, lleno, recorte).save(PUBLIC / "icon-512.png", optimize=True)
    icono(180, lleno, recorte).save(PUBLIC / "apple-icon.png", optimize=True)
    # Android recorta el maskable con la forma del teléfono; lo garantizado es
    # el círculo central de radio 40 %. Ahí la palabra quedaba chica (66 % del
    # ancho), así que se estira hasta un radio de 41,5 %: sólo las puntas de la
    # «d» y de la primera «o» rozan ese borde, y en las formas cuadradas
    # redondeadas (Samsung, iPhone) entra entera con aire.
    seguro = 0.415 / radio_relativo(mascara)
    icono(512, min(lleno, seguro), recorte).save(PUBLIC / "icon-maskable-512.png", optimize=True)
    # Pestaña del navegador: cada tamaño desde el original, la palabra casi a sangre.
    chicos = [icono(n, 0.92, recorte) for n in (48, 32, 16)]
    chicos[0].save(
        PUBLIC / "favicon.ico", format="ICO", sizes=[(48, 48), (32, 32), (16, 16)], append_images=chicos[1:]
    )
    print(f"maskable: la palabra al {min(lleno, seguro):.0%} del ancho")


if __name__ == "__main__":
    main()
