"""Arma los íconos de la app instalada con el isotipo nuevo (2026-12-13).

El isotipo es «oído» escrito a mano con un pin en lugar del punto de la «í»
(lo armó Julieta; el original, crema sobre azul tinta con el pin tomate, está
en `docs/design-system/marca/isotipo-tinta-tomate.png`). Julieta: "quiero que
la miniatura de la app se lea oído en el medio". Por eso acá se recorta la
palabra (con el pin) a su caja, se centra y se agranda hasta llenar el ícono.

Desde la tarde del mismo 2026-12-13 va **en blanco sobre tomate** (Julieta:
"fondo tomate, el más oscuro, y la letra blanca"): el tomate de los botones
de la landing, `#b8321c`, que con el blanco da 5,98:1. Es el único de los
probados cuyo cuadrado se distingue en la pantalla de inicio tanto en modo
claro como en oscuro (el azul tinta se perdía en oscuro). El pin también va
blanco: tomate sobre tomate no se ve. La forma sale de la transparencia de
`assets/og/isotipo-tinta.png`, que es la misma palabra ya separada del fondo.

Sólo cambia el ícono de la app (pantalla de inicio, Apple, Android y la
pestaña del navegador). Los SVG de `scripts/build-isotipo-oido.py` siguen
siendo los que usa la app por dentro.

Necesita Pillow:

    python3 scripts/build-icono-app.py

Escribe en `public/`: `icon-192.png`, `icon-512.png`, `apple-icon.png`,
`icon-maskable-512.png` (la palabra entera dentro del círculo central del
80 %, que es lo que Android garantiza que no recorta) y `favicon.ico`
(16, 32 y 48 px). Y en `assets/og/`, `isotipo-blanco.png`: la misma palabra
en blanco, sin fondo, para la miniatura al compartir (`lib/og-brand.tsx`).

Desde el 2026-12-14 escribe además las dos imágenes de los mails con la
estética «Pase», en `public/mail/`: `isotipo-blanco.png` (la palabra en
blanco, para el encabezado negro) e `isotipo-tinta.png` (en negro, para el
pie), recortadas a su caja y al triple de lo que se muestran. `oido.png` y
`pinche.png`, que escribe `build-icons.mjs`, quedan como estaban: los piden
los mails que ya se mandaron.
"""
import math
from pathlib import Path

from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent
PUBLIC = RAIZ / "public"
OG = RAIZ / "assets" / "og"
# La palabra con el pin ya separada del fondo (1200 × 795, con transparencia).
ISOTIPO = OG / "isotipo-tinta.png"
# El logotipo del diseñador (Juani Obregón, 2026-12-15): «oido» en letra
# geométrica con el pin sobre la «i». Es el dibujo de
# `docs/design-system/marca/logotipo-2026-12/SVG/positivo.svg` pasado a PNG con
# transparencia y sin el recorte de abajo que trae su caja. Desde el 2026-12-15
# (pedido de Abril) es el que va en los íconos de la app, en blanco sobre el
# mismo tomate, y también en la miniatura al compartir y en los mails nuevos.
LOGOTIPO = OG / "logotipo-2026-12.png"

# El fondo: el tomate de los botones de la landing, `#b8321c`. Es también el
# `background_color` del manifiesto (`app/manifest.ts`) y el fondo de la
# miniatura al compartir (`LIENZO` en `lib/og-brand.tsx`).
TOMATE = (184, 50, 28)
BLANCO = (255, 255, 255)
# La tinta de los mails y de la app: `#0a0a0a`.
TINTA = (10, 10, 10)
# Alto, en px, al que se guardan las dos palabras de los mails: el triple de
# lo más grande que se muestran (52 px en el encabezado).
ALTO_MAIL = 156

# Cuánto se baja la palabra desde ahí, en fracción del lado del ícono: el palo
# de la «d» y el pin pesan arriba, y con el cuerpo justo en el medio la palabra
# se veía alta. Julieta eligió esta altura entre cuatro (2026-12-13: "como la
# D es alta, se puede bajar un poquito para que dé más simetría").
BAJA = 0.04


def palabra(fuente: Path = ISOTIPO) -> tuple[Image.Image, Image.Image]:
    """La forma de la palabra (su transparencia, con los bordes suaves)
    recortada a su caja, y su máscara dura (lo que no es fondo)."""
    alfa = Image.open(fuente).convert("RGBA").getchannel("A")
    dura = alfa.point(lambda v: 255 if v > 30 else 0)
    caja = dura.getbbox()
    return alfa.crop(caja), dura.crop(caja)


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
    lienzo = Image.new("RGB", (lado, lado), TOMATE)
    forma = recorte.resize((w, h), Image.LANCZOS)
    lienzo.paste(Image.new("RGB", (w, h), BLANCO), ((lado - w) // 2, round(lado / 2 - h * cy + lado * BAJA)), forma)
    return lienzo


def main() -> None:
    recorte, mascara = palabra(LOGOTIPO)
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
    # La miniatura al compartir: la palabra entera en blanco, del mismo tamaño
    # y con la misma transparencia que `isotipo-tinta.png`.
    entera = Image.open(ISOTIPO).convert("RGBA")
    blanca = Image.new("RGBA", entera.size, BLANCO + (0,))
    blanca.putalpha(entera.getchannel("A"))
    blanca.save(OG / "isotipo-blanco.png", optimize=True)
    # Los mails: la palabra recortada, en blanco y en tinta. Desde el
    # 2026-12-15 los mails nuevos piden el logotipo (`logotipo-*.png`); la
    # manuscrita (`isotipo-*.png`) se sigue escribiendo porque la piden los
    # mails ya enviados.
    for prefijo, fuente in (("isotipo", ISOTIPO), ("logotipo", LOGOTIPO)):
        forma, _ = palabra(fuente)
        forma = forma.resize((round(ALTO_MAIL * forma.width / forma.height), ALTO_MAIL), Image.LANCZOS)
        for sufijo, color in (("blanco", BLANCO), ("tinta", TINTA)):
            imagen = Image.new("RGBA", forma.size, color + (0,))
            imagen.putalpha(forma)
            imagen.save(PUBLIC / "mail" / f"{prefijo}-{sufijo}.png", optimize=True)
        if prefijo == "logotipo":
            print(f"logotipo de los mails: {forma.width} × {forma.height}")
    # La miniatura al compartir, desde el 2026-12-15: el logotipo en blanco,
    # recortado a su caja y a 1200 px de ancho (`lib/og-brand.tsx`).
    forma, _ = palabra(LOGOTIPO)
    forma = forma.resize((1200, round(1200 * forma.height / forma.width)), Image.LANCZOS)
    imagen = Image.new("RGBA", forma.size, BLANCO + (0,))
    imagen.putalpha(forma)
    imagen.save(OG / "logotipo-blanco.png", optimize=True)
    print(f"logotipo de la miniatura: {forma.width} × {forma.height}")
    print(f"cuerpo al {cy:.0%} del alto; grande {lleno:.0%}, maskable {min(lleno, seguro):.0%}, favicon {chico:.0%}")


if __name__ == "__main__":
    main()
