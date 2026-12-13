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

# Cuánto se baja la palabra desde ahí, en fracción del lado del ícono: el palo
# de la «d» y el pin pesan arriba, y con el cuerpo justo en el medio la palabra
# se veía alta. Julieta eligió esta altura entre cuatro (2026-12-13: "como la
# D es alta, se puede bajar un poquito para que dé más simetría").
BAJA = 0.04


def palabra() -> tuple[Image.Image, Image.Image]:
    """La palabra recortada a su caja, y su máscara (lo que no es fondo)."""
    im = Image.open(ORIGINAL).convert("RGB")
    fondo = Image.new("RGB", im.size, TINTA)
    dif = ImageChops.difference(im, fondo).convert("L").point(lambda v: 255 if v > 30 else 0)
    caja = dif.getbbox()
    return im.crop(caja), dif.crop(caja)


def centro_del_cuerpo(mascara: Image.Image) -> float:
    """Dónde está el cuerpo de las letras (la franja de la «o», la «i» y la
    panza de la «d», sin el palo de la «d» ni el pin), como fracción del alto
    de la palabra. Se centra eso y no la caja: centrando la caja, el palo y el
    pin tiran para arriba y la palabra se ve caída (Julieta: "no quiero que
    quede abajo, centrado como el anterior")."""
    chica = mascara.resize((400, round(400 * mascara.height / mascara.width)))
    datos = chica.load()
    filas = [sum(1 for x in range(chica.width) if datos[x, y] > 128) for y in range(chica.height)]
    tope = max(filas)
    banda = [y for y, n in enumerate(filas) if n > 0.35 * tope]
    return (banda[0] + banda[-1] + 1) / 2 / chica.height


def radio_relativo(mascara: Image.Image, cy: float, ancho_palabra: float) -> float:
    """El punto de la palabra más lejos del centro del ícono, en unidades del
    ancho de la palabra, con el cuerpo centrado (`cy`: fracción del alto) y
    bajado `BAJA`."""
    chica = mascara.resize((400, round(400 * mascara.height / mascara.width)))
    cx, cy = chica.width / 2, chica.height * cy - BAJA / ancho_palabra * chica.width
    datos = chica.load()
    lejos = 0.0
    for y in range(chica.height):
        for x in range(chica.width):
            if datos[x, y] > 128:
                lejos = max(lejos, math.hypot(x + 0.5 - cx, y + 0.5 - cy))
    return lejos / chica.width


def icono(lado: int, ancho_palabra: float, recorte: Image.Image, cy: float) -> Image.Image:
    """Un cuadrado de `lado` con la palabra de `ancho_palabra` del lado, centrada
    a lo ancho y con el cuerpo de las letras en el medio a lo alto, bajado
    `BAJA`."""
    w = round(lado * ancho_palabra)
    h = round(w * recorte.height / recorte.width)
    lienzo = Image.new("RGB", (lado, lado), TINTA)
    lienzo.paste(recorte.resize((w, h), Image.LANCZOS), ((lado - w) // 2, round(lado / 2 - h * cy + lado * BAJA)))
    return lienzo


def main() -> None:
    recorte, mascara = palabra()
    cy = centro_del_cuerpo(mascara)
    alto = recorte.height / recorte.width
    # Llena el ícono como el anterior: la palabra al 84 % del ancho, salvo que
    # el palo de la «d» quede a menos del 6 % del borde de arriba.
    lleno = min(0.84, 0.44 / (alto * cy))
    icono(192, lleno, recorte, cy).save(PUBLIC / "icon-192.png", optimize=True)
    icono(512, lleno, recorte, cy).save(PUBLIC / "icon-512.png", optimize=True)
    icono(180, lleno, recorte, cy).save(PUBLIC / "apple-icon.png", optimize=True)
    # Android recorta el maskable con la forma del teléfono; lo garantizado es
    # el círculo central de radio 40 %. Se estira hasta un radio de 41,5 %:
    # sólo las puntas rozan ese borde, y en las formas cuadradas redondeadas
    # (Samsung, iPhone) entra entera con aire.
    seguro = lleno
    for _ in range(3):  # el desplazamiento depende del tamaño: se ajusta
        seguro = min(lleno, 0.415 / radio_relativo(mascara, cy, seguro))
    icono(512, min(lleno, seguro), recorte, cy).save(PUBLIC / "icon-maskable-512.png", optimize=True)
    # Pestaña del navegador: cada tamaño desde el original, la palabra casi a sangre.
    chico = min(0.92, 0.47 / (alto * cy))
    chicos = [icono(n, chico, recorte, cy) for n in (48, 32, 16)]
    chicos[0].save(
        PUBLIC / "favicon.ico", format="ICO", sizes=[(48, 48), (32, 32), (16, 16)], append_images=chicos[1:]
    )
    print(f"cuerpo al {cy:.0%} del alto; grande {lleno:.0%}, maskable {min(lleno, seguro):.0%}, favicon {chico:.0%}")


if __name__ == "__main__":
    main()
