# ADR-0036 — La landing pasa a la paleta «tinta»

**Estado:** aceptado (Julieta, 2026-12-13) · **Fecha:** 2026-12-13 ·
**Reemplaza, sólo en la landing,** el «celeste y blanco con un solo ámbar»
de [`marca-hoy.md`](../design-system/marca-hoy.md). La app no cambia.

> **Reemplazada en «/» el mismo día** por la landing «Pase»
> ([ADR-0037](./ADR-0037-landing-pase.md)). La azul queda entera en el
> código y se vuelve a ella desde `components/landing/vigente.ts`.

## Contexto

- El ícono de la app pasó el mismo día al isotipo escrito a mano: «oído» en
  crema sobre azul tinta, con un pin tomate (PR #843). La landing celeste,
  con las nubes y el «oído» fileteado, quedaba con otra marca.
- Julieta pidió probar la landing con la paleta de unas pruebas de Duet:
  azul tinta, crema, tomate, azul lapicera y tinta casi negra.
- Se comparó con el método de crítica de Impeccable (otro agente, sin haber
  armado la versión nueva). La celeste: 26 de 36 y 15 avisos del detector,
  entre ellos letra blanca sobre celeste a 2,2–2,4:1. La tinta, con dos
  rondas de arreglos: 0 avisos y unos 28 de 36, el techo sin cambiar textos.
  El crema de fondo se cambió por un blanco de mesa de mármol porque crema
  con rojo es una combinación típica de las plantillas hechas con IA.

## Decisión

La landing (`/`) usa la paleta «tinta»:

| Color | Valor | Dónde |
|---|---|---|
| Azul tinta | `#21338c` | Fondo del inicio, de precios y del cierre; títulos sobre claro; el isotipo del encabezado |
| Blanco de mármol | `#f7f7f4` | Fondo de la página y del encabezado |
| Azulejo | `#e3e7f4` | «Pedilo como lo dirías» y las calles del mapa |
| Crema | `#f6f1e7` | Letra sobre el azul y el tomate; el isotipo del pie |
| Tomate | `#d63b22` | Fondo de «Turnos cerca tuyo» y el subrayado de la palabra del inicio |
| Tomate de botón | `#b8321c` | El botón fuerte (letra blanca, 5,98:1) |
| Azul lapicera | `#2340b8` | Lo escrito a mano: el papelito de los planes y el óvalo de «Pronto» |
| Tinta casi negra | `#17171a` | Texto, el pie |

- **Letra:** Anton en los títulos (sin cambio), **Archivo** en el texto
  corrido (Omnibus-Type, Buenos Aires; OFL; en lugar de Inter) y Covered By
  Your Grace en lo escrito a mano.
- **Sin sombra corrida** (el «relieve» del filete): la profundidad la dan
  los planos de color.
- **El isotipo escrito a mano** en el encabezado (tinta) y en el pie
  (crema); se van las nubes y el «oído» fileteado.
- **La pizarra de los planes** pasa a ser un papelito blanco escrito con
  birome azul lapicera.
- El tomate claro nunca va como letra sobre el azul (2,0:1).

## Cómo se vuelve a la celeste

La paleta se elige con una palabra, `PALETA_LANDING` en
`frontend/components/landing/paleta.ts`. Los estilos de la celeste quedan
enteros en `app/globals.css`; los de la tinta sólo se aplican con
`data-palette="tinta"` (bloque «Paleta "tinta" de la landing»). Poner
`"celeste"` devuelve las nubes, el filete, el ámbar, Inter y la pizarra.
El último `main` con la celeste como paleta activa es `9086e3e5`.

## Consecuencias

- La landing y la app tienen paletas distintas hasta que se decida si la
  app también pasa a la tinta (pendiente, en su propio PR).
- `marca-hoy.md` sigue describiendo la app; tiene una nota que remite acá
  para la landing.
- La encuesta (`/encuesta`) usa estilos de la landing pero no la paleta:
  sigue celeste.
