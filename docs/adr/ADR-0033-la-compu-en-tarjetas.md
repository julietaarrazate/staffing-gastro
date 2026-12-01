# ADR-0033 — La compu en tarjetas: lienzo, tarjetas y el cielo difuminado

**Estado:** aceptado · **Fecha:** 2026-12-01 · **Decisión de Julieta:** 2026-12-01, sobre la maqueta
del Panel ([`design-system/propuestas/compu-tarjetas/panel.png`](../design-system/propuestas/compu-tarjetas/panel.png),
opción 4 de cuatro) y dos referencias que le pasó su diseñador. **Reemplaza en la compu (desde 1024 px):**
la dirección «el cielo arriba y la hoja encima» ([ADR-0028](./ADR-0028-direccion-suave.md)) y la cáscara
de [ADR-0032](./ADR-0032-la-app-en-la-compu-a-todo-el-ancho.md) (cielo de franja + `.hoja-grilla`). De
ADR-0032 siguen la barra de borde a borde, la grilla de 12 columnas, los márgenes y el ancho máximo.
**No cambia** el celular ni la tablet (< 1024 px), que siguen con el cielo y la hoja.

## Contexto

Con ADR-0032 la app pasó a usar el ancho de la compu, pero Julieta marcó (2026-11-30 y 2026-12-01)
que seguía viéndose desprolija: la hoja blanca «flotante adentro de una barra azul», piezas chicas al
costado de columnas altas (la vista previa de Publicar), bloques angostos sueltos en columnas anchas.
Las referencias de su diseñador (dos tableros web) tienen otra lógica: un solo fondo, tarjetas de una
misma familia en una grilla estricta, una tarjeta protagonista con un degradé suave, una fila de
indicadores iguales, un encabezado de una fila con las acciones a la derecha, y casi todo neutro con un
solo acento. Sobre cuatro maquetas del Panel eligió esta.

## Decisión (desde `lg`, 1024 px)

1. **Lienzo y tarjetas.** El fondo de la pantalla es el lienzo (`--suave-campo`, `#EDF4F8`; de noche el
   lienzo noche). Todo el contenido va en **tarjetas de una sola familia**: blanco (de noche la tarjeta
   noche), radio de 20 px, borde de 1 px `--color-line`, sombra suave, relleno de 22–24 px. No hay franja
   de cielo detrás ni hoja.
2. **Encabezado de pantalla en una fila.** A la izquierda el título (38 px, peso 500, sin brocha) y una
   línea de contexto; a la derecha las acciones de la pantalla, la principal en ámbar. Las subpantallas
   suman la vuelta a la izquierda del título.
3. **Encabezado de tarjeta.** Título de la tarjeta a la izquierda (17 px, 700) y a la derecha su dato o
   su acción (un chip, una fecha, «Ver todo»); el contenido debajo.
4. **Una tarjeta protagonista con el cielo difuminado** (`--cielo-difuso`): la tarjeta blanca con el
   celeste del cielo que entra desde arriba a la derecha y se apaga hacia el texto. Es el único lugar del
   cielo en la compu, junto con la tarjeta del asistente.
5. **Grilla estricta y proporción.** 12 columnas, 20 px entre tarjetas. Las tarjetas de una fila
   terminan a la misma altura; una pieza va al costado sólo si tiene un peso parecido a la principal, si
   no va arriba o abajo a lo ancho. Ninguna pieza chica sola en una celda grande.
6. **Indicadores** en una fila de tarjetas iguales: ícono y chip arriba, número grande (42 px, 600),
   etiqueta debajo.
7. **La letra en la compu es la noche azul** (`#0D131A`, el lienzo del modo oscuro): se lee como negro,
   con el contraste del negro, y no suma un color. El azul marino `#0F3A5B` queda en el celular, sobre el
   cielo. De noche la letra no cambia.
8. **Un solo ámbar fuerte por pantalla** (la acción principal del encabezado), más los lugares fijos de
   [`marca-hoy.md`](../design-system/marca-hoy.md) regla 2. Lo demás, azul hondo o neutro.
9. **Excepciones:** las pantallas con mapa (`/buscar`, `/map`, `/search`) y Chats llenan la ventana; usan
   el lienzo y tarjetas, pero no el encabezado de una fila si les quita alto útil.

## Cómo se ejecuta

Una pantalla (o un grupo chico) por PR, empezando por el Panel, cada una con su captura a 1440 y 1920 en
claro y oscuro y su renglón de [`ESCRITORIO_PANTALLAS.md`](../planning/ESCRITORIO_PANTALLAS.md). Las
piezas comunes (`.tarjeta-compu`, `.encabezado-compu`, `--cielo-difuso`, el lienzo y la letra de la
compu) entran con el Panel.

Para migrar una pantalla que hoy tiene cielo y hoja sin duplicar su JSX están `.cielo-compu` (el
cielo pasa a ser el encabezado de una fila sobre el lienzo), `.hoja-tarjetas` (la hoja pierde su
aspecto y las tarjetas quedan sobre el lienzo) y `.pantalla-compu` (el contenido alineado a la
barra); las usan «Publicar turno» y «Publicar evento».

## Consecuencias

- Hasta que se migren, las demás pantallas conviven con la cáscara de ADR-0032 (cielo de franja y hoja)
  pero ya con la letra noche azul de la compu.
- `.cielo-franja`, `.hoja-grilla` y `.pagina-compu` se borran cuando no los use ninguna pantalla.
- `marca-hoy.md` suma la letra de la compu y el cielo difuminado cuando esté el Panel.
