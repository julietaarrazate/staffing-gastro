# Fotos de la landing: qué va en cada lugar

> Lista para reemplazar las fotos de banco de `frontend/public/landing/` por
> fotos de locales porteños (STATUS, ítem 4). Escrita el 2026-11-17. Cuando
> Julieta pase las fotos, se exportan como dice abajo y se reemplazan los
> archivos **con el mismo nombre**: el código no cambia.

## Dónde aparecen hoy

| Lugar | Archivos | Cuántas | Cómo se ven |
|---|---|---|---|
| Rueda del inicio (`HeroRueda.tsx`) | `mozo1-3`, `bar1-3`, `barista1-2`, `cocina1-3`, `cocinera` | 12 | Fichas verticales que giran en círculo alrededor del título. Ancho en pantalla: 104 px (celular), 140 px (tablet), 170 px (escritorio); alto ×1,3. La parte de abajo se funde con el cielo (máscara del 62 % al 92 % del alto) |
| «Turnos cerca tuyo» (`ParaTrabajar.tsx`, desde el 2026-12-13) | `barista1`, `bar3`, `cocinera` | 3 | Tres caras en abanico, verticales 3:4: 112 px de ancho en celular, 148 px en escritorio (`object-cover`, la cara en el centro). Hasta el 2026-12-13 era una sola tarjeta con `bar3` en franja |
| Tarjetas de los dos lados (`pase/Pasada.tsx`, desde el 2026-12-22) | `pase/turnos/`: `comandas`, `brindis`, `parrilla`, `pizza`, `tres-platos`, `mozo-platos`; y `vasos`, `coctelera`, `capuchino`, `corte`, `bacha`, `botellas`, `hielo` | 13 | 480x298. Las seis primeras, de fotos que generó Julieta para esto; el resto, recortes de las del inicio (`pase/oficios/`), con las oscuras apenas aclaradas. La base se apaga y encima van el puesto y el pago: el blanco da 5 o más sobre lo que hay debajo (4,5 en `comandas`, con letra grande). Las caras: `cara-lucia` y `cara-julian` son nuevas; `cara-diego` es el mozo del inicio. Desde el 2026-12-23 pasan siete turnos y no catorce: quedaron **sin usar** `cara-abril` y, de `turnos/`, `bacha`, `comandas`, `brindis`, `parrilla`, `tres-platos`, `mozo-platos` y `hielo` |
| Cierre (`pase/Cierre.tsx`, desde el 2026-12-22) | `pase/cierre/`: `mozo`, `bartender`, `barista`, `bachero`, `cocinero`, `lucia-moza`, `comandas`, `brindis`, `parrilla`, `pizza` y cuatro `dibujo-*` | 14 | Cuadradas, 480x480. Los dibujos son de tiza, transparentes. Al cambiar una foto, dejar lo importante en el centro: en el rastro miden 160 px |
| Ingresar, Crear cuenta y las otras de acceso (`.acceso-pase-foto` en `globals.css`, desde el 2026-12-22) | `pase/acceso-comandas` | 1 | Cuadrada, 1024x1024, de Julieta (la misma de `turnos/comandas` y `cierre/comandas`, entera). Los papeles son blancos como el título: detrás de las letras se apagan. En el celular va agarrada del borde derecho; en la compu cambia según el alto de la tarjeta. Reemplaza a `riel-1`, que queda porque la usan las imágenes de `marca/redes-2026-12/` |
| El mensaje de «¿Y ahora a quién llamás?» (`pase/Problema.tsx`, desde el 2026-12-23) | `pase/`: `delantal-alta` (832×1248) y `delantal-ancha` (1344×756) | 2 | El delantal de Martín colgado, generadas por Julieta con IA para Oído. La alta en pantallas verticales, la ancha en las horizontales. La frase va en blanco: la alta tiene que tener la parte de arriba oscura; la ancha, el delantal en el tercio derecho (la izquierda la oscurece `--funde`, en `.pase-mosaico-foto` de `globals.css`) |
| El mosaico de «¿Y ahora a quién llamás?» (`pase/Problema.tsx`, desde el 2026-12-23) | las de `pase/cierre/`, `pase/cara-julian` y `pase/turnos/`: `vasos` y `coctelera` | 0 nuevas | Las mismas del cierre y de las tarjetas. Quién va en cada lugar, en `LUGARES`; las tres personas que se pueden tocar y que después están en el mapa y vienen caminando en `MapaEnVivo`, en `LIBRES` (`datos.ts`). Van en un cuadrado con la cara entera: si cambia una foto, que la cara quede en el medio |
| Mapa de «va en camino» (`MapaCamino.tsx`) | `mapa-palermo.webp` | — | No es foto: queda como está |
| Quienes se postulan en el mapa (`MapaCamino.tsx`, desde el 2026-11-18) | `barista1` (la que va, y la de la ficha), `bar3`, `cocinera` | 3 | Caras en un círculo de 40 px y, la que va, en la ficha de 46 px. Cada una dice dónde está la cara y cuánto acercarla (`cara` y `zoom` en `POSTULANTES`): al cambiar una foto, ajustar esos dos valores mirándola |

La miniatura para compartir (`assets/og/filete-oido.png`) no usa fotos.

**Apertura de la landing «Pase»** (`pase/Apertura.tsx`, desde el 2026-12-22):
`public/landing/pase/apertura/`, cuatro WebP de 420x560 (18 a 26 KB):
`cocinero`, `barista`, `bartender` y `bachero`, recortadas de su `-alta`
alrededor de la cara. La quinta, la del mozo, es la foto del fondo misma. Si
cambia una foto del inicio, hay que rehacer su recorte.

**Fondo del inicio de la landing «Pase»** (`pase/Fondo.tsx`, desde el
2026-12-21; fotos propias desde el 2026-12-22): seis oficios (`mozo`,
`bartender`, `bachero`, `barista`, `cocinero`, `moza`) y dos fotos de cada uno en
`public/landing/pase/oficios/`, WebP calidad 80: `<oficio>-alta.webp` (2:3,
832×1248) para el celular y `<oficio>-ancha.webp` (16:9, 1344×756) desde 640 px.
Cambian con el oficio del título.

- **De dónde salen:** las generó Julieta con IA (no son personas reales), con un
  mismo pedido para que parezcan de un solo fotógrafo: flash directo, película de
  35 mm con grano, negros apenas lavados, lugar usado, gente de veintipico con
  estilo y sin pose, sin logos ni letras, sin luz dorada.
- **Encuadre:** en la vertical, la cara apenas por debajo del medio y la mitad de
  arriba oscura y simple (ahí va el título). En la horizontal, la cara al medio, en
  el tercio de arriba, y los costados más oscuros.
- **Al cambiar una**, medir dónde quedó la cara (fracciones de ancho y alto) y
  ponerlo en `FOTOS_DE_OFICIO` (`pase/datos.ts`): con eso `.pase-fondo img` la deja
  libre del título en cada pantalla, y lo controla `e2e/landing.spec.ts`.
- **Al sumar una**, agregar también su renglón en `.pase-fondo[data-oficio=…]`
  (`globals.css`): sin él, ese puesto sale con el fondo negro. Lo controla
  `pase/fotos.test.ts`.

## La rueda: 12 fotos verticales

**Formato.** Vertical 4:5. Original de al menos 960 × 1200 px; se exporta a
**480 × 600 px, WebP calidad 80** (cada una pesa entre 10 y 30 KB).

**Encuadre.**

- Plano medio: de la cintura o el pecho para arriba, con las manos en el
  trabajo (sirviendo, batiendo, emplatando, cobrando).
- La persona **centrada**: la ficha gira y se recorta parejo de los dos lados.
- Lo importante **en los dos tercios de arriba**: el tercio de abajo se funde
  con el cielo y casi no se ve.
- Luz cálida de salón o de barra, sin ventanas a contraluz. Nada de flash.
- Sin marcas ni logos legibles (botellas, delantales, carteles).
- Sin clientes reconocibles al fondo.

**Qué va en cada archivo** (para que la rueda tenga de todo y acompañe la
palabra que cambia: mozo, bartender, bachero, barista, cocinero, runner,
cajera, moza):

| Archivo | Qué mostrar |
|---|---|
| `mozo1.webp` | Moza o mozo en el salón con la bandeja, mirando a cámara o casi |
| `mozo2.webp` | Mozo o moza llevando platos a una mesa |
| `mozo3.webp` | Mozo o moza tomando el pedido con la comanda en la mano |
| `bar1.webp` | Bartender sirviendo un trago, la botella en el aire |
| `bar2.webp` | Manos con la coctelera o el mezclador, de cerca |
| `bar3.webp` | La barra con una o dos personas trabajando, más abierta |
| `barista1.webp` | Barista texturizando la leche o sirviendo un café |
| `barista2.webp` | Barista en la máquina, de perfil |
| `cocinera.webp` | Cocinera o cocinero en la línea, con fuego o plancha |
| `cocina1.webp` | Cocina con dos o tres personas (ayudante incluido) |
| `cocina2.webp` | Bachero o bachera en la bacha, con vapor si hay |
| `cocina3.webp` | Manos emplatando, de cerca |

Que haya mujeres y varones, edades distintas, y que se note Buenos Aires
cuando se pueda (un bodegón, una barra de Palermo, una cafetería de barrio).

## «Turnos cerca tuyo»: las tres caras

Desde el 2026-12-13 son tres fotos verticales (3:4) en abanico, recortadas
al medio con `object-cover`: la cara tiene que estar **en el centro**, no
arriba. Para cambiar una, se reemplaza el nombre en `CARAS`
(`ParaTrabajar.tsx`). Antes era una tarjeta con `bar3` en franja y el chip
«A 300 m».

## Permisos

Por cada foto: autorización por escrito de **cada persona que se reconoce**
(cesión de uso de imagen para la web y redes de Oído) y del **local** donde
se sacó. Guardar las autorizaciones fuera de este repo, que es público.
Los créditos de las fotos de banco quedan en
`docs/historial/2026-10-18-landing-cielo.md` como registro de lo que se usó
antes.

## Cuando lleguen

1. Exportar como dice arriba (mismo nombre de archivo).
2. Reemplazar en `frontend/public/landing/`.
3. Mirar la rueda en celular y escritorio, y la tarjeta de «Turnos cerca
   tuyo»: que ninguna cara quede cortada ni en la parte que se funde.
4. Sacar de `HeroRueda.tsx` el comentario de «fotos de prueba».
5. Cerrar el ítem 4 de `docs/STATUS.md` (o dejar sólo lo de la cita real).
