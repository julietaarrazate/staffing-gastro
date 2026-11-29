"""Escribe los vectores del isotipo de Oído (desde el 2026-11-29).

El isotipo es la palabra «oído» geométrica que eligió Julieta sobre su lámina:
la «o», la «í» y la «d» compartiendo una U, la panza de la «d» abierta (el hueco
contra la «í» es lo que hace que se lea «í»), la última «o» apoyada en el palo
de la «d» y una cinta ámbar que pasa por debajo de la «d» y por encima de la
última «o» (el encuentro entre el local y la persona). Con los colores de la
app: el cielo de fondo, la letra en el crema del «oído» con borde y relieve en
azul hondo (como `.marca-crema`) y la tilde y la cinta en el ámbar del botón.

Es sólo geometría (trazos redondos y una cinta), sin fuentes ni filtros, así que
corre con el Python del sistema:

    python3 scripts/build-isotipo-oido.py && node scripts/build-icons.mjs

Escribe en `public/` los cinco SVG que usa la app (y una copia en
`docs/design-system/marca/`):
- `logo-mark.svg`: el ícono grande (app en el celular, 192/512, Apple, mails);
- `logo-maskable.svg`: el mismo a sangre, chico para entrar en la zona segura
  de Android (círculo central del 80 %), sobre el celeste liso que también es el
  `background_color` del manifiesto;
- `logo-mark-chico.svg`: de 48 px para abajo (favicon, `LogoMark`): la «o» sola
  con su cinta, porque la palabra no se lee;
- `logo-figure.svg`: la silueta de un color (con los bordes calados) para los
  estados vacíos y los avisos (`LogoGlyph`, de 24 px para arriba);
- `logo-o.svg`: la «o» con su cinta en silueta, por debajo de 24 px y para el
  badge de las notificaciones de Android (que usa sólo el alfa).

Y en `docs/design-system/marca/isotipo-oido-simbolo.svg` la palabra en color sin
fondo, recortada a ella: de ahí `build-icons.mjs` saca el PNG de la imagen al
compartir un link (`assets/og/isotipo-oido.png`, `lib/og-brand.tsx`).

Las coordenadas del dibujo están medidas sobre la lámina (el recorte de 750 px
de ancho); `lienzo()` las lleva al cuadro de 512.
"""
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PUBLIC = RAIZ / "public"
MARCA = RAIZ.parent / "docs" / "design-system" / "marca"

# --- El dibujo, en las coordenadas de la lámina ----------------------------
W = 55            # grosor del trazo
W_ARCO = 44       # la panza de la «d», un poco más fina
W_TILDE = 46
B, REL = 7, 10    # borde y corrimiento del relieve (azul hondo)
EXT = (25, 24, 723, 365)  # caja del dibujo (x0, y0, x1, y1)

O_FINAL = '<circle cx="606" cy="222" r="89"/>'
LETRAS = (
    '<circle cx="141" cy="221" r="89"/>'
    # La «í» y la «d» comparten una U: el palo de la «í» baja, la curva hace el
    # piso y sube como el palo de la «d», que sigue hasta arriba.
    '<path d="M281 141 V214 A97 97 0 0 0 475 214 V51"/>'
)
# La panza de la «d»: sale del palo, pasa por arriba y baja adentro de la U sin
# tocar la «í».
ARCO = '<path d="M475 153 A80 80 0 0 0 353.2 254.4"/>'
TILDE = '<path d="M274 84 L316 44"/>'
CINTA = ('<path d="M288 306 C318 345 380 372 440 358 C480 348 505 318 535 302 '
         'C560 290 590 284 615 284 C590 276 565 262 530 260 '
         'C500 259 482 275 462 292 C430 318 360 330 288 306 Z"/>')

# La «o» sola con su cinta (para los tamaños chicos), en el cuadro de 512.
O_CHICA = '<circle cx="256" cy="246" r="116"/>'
CINTA_CHICA = '<path d="M140 350 C200 420 320 440 410 350 C350 392 240 402 140 350 Z"/>'
W_CHICA, B_CHICA, REL_CHICA = 74, 11, 14

# --- Colores (los de la app) -------------------------------------------------
CIELO_0, CIELO_1 = "#5BA8E0", "#84C0EC"   # --app-cielo-0 y -1
BORDE, RELIEVE = "#14456A", "#0F3A5B"      # el borde y el relieve de .marca-crema
DEFS = (
    f'<linearGradient id="cielo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{CIELO_0}"/>'
    f'<stop offset="1" stop-color="{CIELO_1}"/></linearGradient>'
    '<radialGradient id="luz" cx="0.85" cy="0.08" r="0.6"><stop offset="0" stop-color="#fff" stop-opacity="0.28"/>'
    '<stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>'
)
CREMA = ('<linearGradient id="crema" gradientUnits="userSpaceOnUse" x1="0" y1="{y0}" x2="0" y2="{y1}">'
         '<stop offset="0.3" stop-color="#FFF9DC"/><stop offset="1" stop-color="#F2DC9A"/></linearGradient>')
AMBAR = ('<linearGradient id="ambar" gradientUnits="userSpaceOnUse" x1="{x0}" y1="0" x2="{x1}" y2="0">'
         '<stop offset="0" stop-color="#F6A92A"/><stop offset="1" stop-color="#E58E0F"/></linearGradient>')
CABEZA = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="Oído"><title>Oído</title>'


def lienzo(ancho):
    x0, y0, x1, y1 = EXT
    s = ancho / (x1 - x0)
    return f'translate(256 256) scale({s:.4f}) translate({-(x0 + x1) / 2} {-(y0 + y1) / 2})'


def trazo(color, ancho, cosas, cap="round"):
    return (f'<g fill="none" stroke="{color}" stroke-width="{ancho}" stroke-linecap="{cap}" '
            f'stroke-linejoin="round">{cosas}</g>')


def palabra():
    """La palabra en color, con el borde y el relieve (coordenadas de la lámina)."""
    relieve = (
        f'<g transform="translate({REL} {REL})">'
        + trazo(RELIEVE, W + 2 * B, LETRAS + O_FINAL) + trazo(RELIEVE, W_ARCO + 2 * B, ARCO, "butt")
        + f'<g fill="{RELIEVE}" stroke="{RELIEVE}" stroke-width="{2 * B}" stroke-linejoin="round">{CINTA}</g>'
        + trazo(RELIEVE, W_TILDE + 2 * B, TILDE) + '</g>'
    )
    return (
        relieve
        # La última «o» va debajo de la cinta; la U, la primera «o» y la panza, encima.
        + trazo(BORDE, W + 2 * B, O_FINAL) + trazo("url(#crema)", W, O_FINAL)
        + f'<g fill="url(#ambar)" stroke="{BORDE}" stroke-width="{2 * B}" stroke-linejoin="round" paint-order="stroke">{CINTA}</g>'
        + trazo(BORDE, W + 2 * B, LETRAS) + trazo(BORDE, W_ARCO + 2 * B, ARCO, "butt")
        + trazo("url(#crema)", W, LETRAS) + trazo("url(#crema)", W_ARCO, ARCO, "butt")
        + trazo(BORDE, W_TILDE + 2 * B, TILDE) + trazo("url(#ambar)", W_TILDE, TILDE)
    )


def icono(ancho, redondo=True, luz=True, fondo_liso=False):
    rx = 112 if redondo else 0
    fondo = CIELO_0 if fondo_liso else "url(#cielo)"
    capa_luz = '<rect width="512" height="512" fill="url(#luz)"/>' if luz else ""
    defs = DEFS + CREMA.format(y0=24, y1=340) + AMBAR.format(x0=250, x1=660)
    return (f'{CABEZA}<defs>{defs}<clipPath id="tile"><rect width="512" height="512" rx="{rx}"/></clipPath></defs>'
            f'<g clip-path="url(#tile)"><rect width="512" height="512" fill="{fondo}"/>{capa_luz}'
            f'<g transform="{lienzo(ancho)}">{palabra()}</g></g></svg>\n')


def simbolo():
    """La palabra en color, sin fondo y con el cuadro recortado a ella (con el
    borde y el relieve adentro)."""
    defs = CREMA.format(y0=24, y1=340) + AMBAR.format(x0=250, x1=660)
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="14 13 730 373" width="730" height="373" '
            f'role="img" aria-label="Oído"><title>Oído</title><defs>{defs}</defs>{palabra()}</svg>\n')


def chico():
    defs = DEFS + CREMA.format(y0=130, y1=362) + AMBAR.format(x0=140, x1=410)
    relieve = (f'<g transform="translate({REL_CHICA} {REL_CHICA})">'
               + trazo(RELIEVE, W_CHICA + 2 * B_CHICA, O_CHICA)
               + f'<g fill="{RELIEVE}" stroke="{RELIEVE}" stroke-width="{2 * B_CHICA}">{CINTA_CHICA}</g></g>')
    return (f'{CABEZA}<defs>{defs}</defs><rect width="512" height="512" rx="112" fill="url(#cielo)"/>'
            + relieve + trazo(BORDE, W_CHICA + 2 * B_CHICA, O_CHICA) + trazo("url(#crema)", W_CHICA, O_CHICA)
            + f'<g fill="url(#ambar)" stroke="{BORDE}" stroke-width="{2 * B_CHICA}" stroke-linejoin="round" '
              f'paint-order="stroke">{CINTA_CHICA}</g></svg>\n')


def silueta_palabra(ancho=480):
    """La palabra de un solo color (blanco; la app la tiñe con una máscara). Los
    bordes van calados para que la cinta y la U se despeguen de la «o»."""
    capas = (
        trazo("#fff", W, O_FINAL)
        + f'<g stroke="#000" stroke-width="{2 * B}" stroke-linejoin="round" fill="#000">{CINTA}</g>'
        + f'<g fill="#fff">{CINTA}</g>'
        + trazo("#000", W + 2 * B, LETRAS) + trazo("#000", W_ARCO + 2 * B, ARCO, "butt")
        + trazo("#fff", W, LETRAS) + trazo("#fff", W_ARCO, ARCO, "butt")
        + trazo("#000", W_TILDE + 2 * B, TILDE) + trazo("#fff", W_TILDE, TILDE)
    )
    # El cuadro va recortado a la palabra (no cuadrado): una máscara CSS con
    # `contain` la ajustaría al alto y quedaría chiquita.
    cabeza = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="8 126 496 260" width="496" height="260" '
              'role="img" aria-label="Oído"><title>Oído</title>')
    return (f'{cabeza}<defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512">'
            f'<g transform="{lienzo(ancho)}">{capas}</g></mask></defs>'
            '<rect width="512" height="512" fill="#fff" mask="url(#m)"/></svg>\n')


def silueta_o():
    capas = (trazo("#fff", W_CHICA, O_CHICA)
             + f'<g fill="#000" stroke="#000" stroke-width="{2 * B_CHICA}" stroke-linejoin="round">{CINTA_CHICA}</g>'
             + f'<g fill="#fff">{CINTA_CHICA}</g>')
    return (f'{CABEZA}<defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512">'
            f'<g transform="translate(0 -20) translate(256 256) scale(1.12) translate(-256 -256)">{capas}</g></mask></defs>'
            '<rect width="512" height="512" fill="#fff" mask="url(#m)"/></svg>\n')


def main():
    salidas = {
        ("logo-mark.svg", "isotipo-oido.svg"): icono(432),
        ("logo-maskable.svg", "isotipo-oido-maskable.svg"): icono(380, redondo=False, luz=False, fondo_liso=True),
        ("logo-mark-chico.svg", "isotipo-oido-chico.svg"): chico(),
        ("logo-figure.svg", "isotipo-oido-silueta.svg"): silueta_palabra(),
        ("logo-o.svg", "isotipo-oido-o-silueta.svg"): silueta_o(),
    }
    for (publico, marca), svg in salidas.items():
        (PUBLIC / publico).write_text(svg, encoding="utf-8")
        (MARCA / marca).write_text(svg, encoding="utf-8")
    (MARCA / "isotipo-oido-simbolo.svg").write_text(simbolo(), encoding="utf-8")
    print("vectores escritos:", ", ".join(n for par in salidas for n in par), "e isotipo-oido-simbolo.svg")


if __name__ == "__main__":
    main()
