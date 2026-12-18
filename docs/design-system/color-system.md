# Color System — Oído v5.0

> **Desactualizado en el acento (2026-12-18).** Desde el 2026-12-14 toda la app
> lleva la estética de «Pase» y el acento es el **tomate** (`--color-primary`
> `#b8321c`, letra blanca), no el ámbar de abajo ([ADR-0039](../adr/ADR-0039-adentro-pase.md)).
> Los valores vigentes están en `frontend/app/globals.css` (bloque «El adentro
> de la app con la estética de "Pase"»); acá abajo queda el mapa de antes.

> Valores en código: `frontend/app/globals.css`. Contrastes WCAG medidos con
> script reproducible: `docs/design/COLOR_SYSTEM.md` (§Verificación). Este doc
> es el mapa semántico: qué token es cada cosa y cuándo usarlo.

## Regla de oro

**El color de marca NO va en todos lados.** El ámbar construye jerarquía: marca
la acción principal y lo urgente. El verde bosque levanta superficies
destacadas; manteca y cielo, datos de apoyo. Todo lo demás es blanco cálido y
tinta. Un acento por contexto.

## Brand

**El naranja es el ámbar de Oído de siempre** (`#D97706`). Se probaron coral
`#FF5A3D` y terracota `#E5531E`; Julieta rechazó ambos ("anaranjado fuerte, me
gusta más el de Oído que ya veníamos usando"). La dirección fijada: **lienzo más
blanco, y el color para acentos y para "levantar", con criterio** — como las
pantallas del board. Suma verde bosque como secundario editorial; manteca
(buttercream) y cielo (baby blue) quedan como acentos suaves.

| Token | Valor (claro) | Uso |
|---|---|---|
| `--color-primary` | `#D97706` | Ámbar. Relleno del botón principal, pin activo, badge Urgente. Con texto **oscuro** (`text-night`, 6.61); el blanco sobre ámbar da 2.86 y falla. |
| `--color-primary-strong` | `#B45309` | Hover/pressed. |
| `--color-primary-text` | `#B45309` (claro; `#1C5478` con la paleta celeste) / `#9AC9E7` (oscuro, desde 2026-10-19) | Ámbar como **texto** (precio, links). 4.77 sobre el blanco cálido. |
| `--color-primary-tint` | `#FFFBEB` | Tinte ámbar: fondo de acción/activo, pill de nav, badge. |
| `--color-secondary` | `#1B3A31` | **Verde bosque** editorial (tarjeta "Turnos activos"). Superficie destacada con texto claro. Distinto de `success`. |
| `--color-secondary-tint` / `-text` | `#E6EFE9` / `#1B3A31` | Superficie pálida y texto del verde bosque. |
| `--color-accent` | `#A78BFA` | Violeta. **Fuera de la paleta final**: queda definido para no romper nada, no usar en pantallas nuevas. |
| `--color-accent-tint` / `-text` | `#EDE9FE` / `#6D47D9` | Superficie y texto del acento. |

## Surfaces (jerarquía, no "todo card blanca")

Escala en **claro**: lienzo → tarjeta (elevada) → superficie recesada → foco.

| Token | Claro | Oscuro | Qué es |
|---|---|---|---|
| `--background` | `#FBFAF6` | `#0D131A` | Lienzo de la app (blanco / noche azul casi negra). |
| `--color-card` | `#FFFFFF` | `#151D26` | La tarjeta. Flota por elevación (hairline + sombra en claro; luminancia en oscuro). |
| `--color-surface` | `#F3EFE6` | `#1C2631` | Recesado: chips, tracks, inputs idle. |
| `--color-chrome` | `#FFFFFF` | `#111820` | Nav/header. En oscuro también se oscurece. |
| `--color-focus` | `#111111` | `#263240` | Módulo de foco (ganancias, pago): la masa de máxima jerarquía. |

## Text

| Token | Claro | Uso |
|---|---|---|
| `--color-ink` | `#111111` | Text primario. |
| `--color-ink-soft` | `#4B5563` | Secundario (metadata, subtítulos). |
| `--color-ink-mute` | `#7C8A9A` | Muted (fine print, placeholders). |

*(Los usos existentes de `text-ink/60`, `text-ink/40` — alpha del primario —
siguen válidos; los tokens soft/mute son la versión nombrada del board.)*

## Status

| Familia | Base | -tint | -text (claro) | Uso |
|---|---|---|---|---|
| success | `#16A34A` | `#F0FDF4` | `#15803D` | Disponible, confirmado, éxito. |
| warning | `#F59E0B` | `#FFFBEB` | `#92660A` | Cerca del límite, atención. |
| danger | `#EF4444` | `#FEF2F2` | `#C22F2F` | Error, cancelado, no-show. |
| info | `#3B82F6` | `#DBEAFE` | `#1D4ED8` | Informativo, "va en camino", tips. |

**Las tintas de los sellos** (`.sello-verde` `#166534`, `.sello-azul`
`#1C5478`, `.sello-rojo` `#C22F2F`, `.sello-gris` `#4B5563`; desde el
2026-11-19): el estado de un turno como sello de goma sobre el papel de la
comanda, que es claro en los dos temas, así que no cambian con el tema. Dan
7,1 / 8,1 / 5,6 / 7,6 sobre el papel de día y 6,4 / 7,3 / 5,0 / 6,8 sobre el
de noche (`#EEF3F6`). El verde de antes (`success-text`) daba 4,49 sobre el
papel de noche.

**Relleno de botón con letra blanca** (`--color-success-strong` `#15803D` y
`--color-danger-strong` `#C22F2F`, iguales en los dos temas; desde el
2026-11-19): el `Button` verde (`secondary`) y el rojo (`danger`). La base
(`#16A34A`, `#EF4444`) daba 3,3 y 3,8 con el blanco; éstos, 5,0 y 5,6. La base
sigue para lo que no lleva letra encima (el punto de «disponible», el
interruptor).

## Modo oscuro

Es un **modo oscuro real** (v5.0): el lienzo se oscurece, no sólo las tarjetas
(supersede el híbrido anterior). La jerarquía la da la **luminancia**: lienzo
`#0D131A` → card `#151D26` → surface `#1C2631` → focus `#263240`. Texto y
bordes van claros y fríos (tinta `#EEF3F6`, suave `#A9B6C2`, apagada
`#8494A3`); el brillo de arriba es celeste y el ámbar queda para la acción
principal.

**El reparto del ámbar (2026-11-28).** Julieta, con una captura de
referencia: «hoy está todo muy monocromático, sin contraste ni acentos». Sin
tonos nuevos, se repartieron los que había: la tinta clara pasa de `#111111` a
`#0F3A5B` (la tinta del cielo; 11,9 sobre blanco), el «oído» sobre el cielo va
en crema con borde azul hondo (`.marca-crema`) y el ámbar marca la pestaña
activa (`--barra-activa` `#B45309`, 5,0 sobre la píldora blanca; `#F6A92A` de
noche, sobre `--barra-activa-fondo`), el «+» (el degradé del botón, con el signo
en `#0F3A5B`: el blanco daba 2,4), el día marcado de la tira (`#B45309` sobre
blanco), las estrellas (`--color-rating` `#D97706`, 3,2 sobre blanco: un
gráfico pide 3) y el pin del origen (`.puck-*`, `--mapa-local`). Lista
completa en [`marca-hoy.md`](./marca-hoy.md), regla 2.

**Noche azul (2026-10-19).** Hasta ese día la escala era café cálido
(`#17130F` → `#221D18` → `#2B251F` → `#3D3630`, tinta crema `#F5F1EA`) con un
resplandor ámbar en la esquina, de antes de la paleta celeste. Julieta: "un
marrón y naranja que no tienen que ver con lo actual". Pasó a una noche azul,
el cielo de la landing de noche, y los links (`primary-text`) a celeste. En
claro, el resplandor de arriba (`--wash`) pasó de ámbar y durazno al celeste,
y la pestaña activa del nav de abajo a `primary-tint` (celeste; desde el 2026-11-28, ámbar: ver abajo). Un solo ámbar por pantalla: avatares, ícono de
ganancias y chips de rubro (`SKILL_ACCENT`) van en celeste con azul hondo; el
botón principal desactivado va en `surface` con tinta apagada (no ámbar al
50%); el lienzo claro pasa de `#F3F3F3` a `#F8FBFC`. Los `-text` se recalculan para el fondo oscuro en el bloque
`:root[data-theme="dark"]` de `globals.css`.

**Regla del par tint/text en oscuro:** todo token que tenga un `-text` que se
aclara en oscuro necesita también su `-tint` oscuro (un velo del propio color,
`rgba(…, 0.14–0.18)`), o el chip queda con texto claro sobre fondo pálido. Lo
mismo `--color-line`: si no se redefine, los bordes quedan con el hairline
claro de `:root`. Manteca y cielo también siguen la regla desde el
2026-09-23: antes eran "pares auto-contenidos" iguales en los dos modos, y se
leían, pero en el oscuro real eran bloques pálidos que brillaban sobre la
tarjeta oscura (la tarjeta de nivel del perfil, los íconos de estadísticas).
Ahora en oscuro son un velo del color con el color base como texto.

## Chip de ícono (`IconChip`)

Un ícono de contenido (una fila de menú, un dato de un turno, un encabezado
de campo) va sobre un chip de color suave: `components/ui/IconChip.tsx`. Nació
en las estadísticas del perfil y desde el 2026-09-27 es uno solo para toda la
app, porque Julieta vio que en el resto de las pantallas el mismo tipo de
ícono iba en gris sobre gris. El tono dice qué es el dato y se repite igual en
todas las pantallas:

| Tono | Significa | Ejemplos |
|---|---|---|
| `cielo` | Tiempo y comunicación | Cuándo, notificaciones, soporte, años de experiencia |
| `trust` | Lugar y fiabilidad | Dónde, ubicación, verificación, cancelaciones |
| `manteca` | Personas y trabajo | Puesto, turnos, cantidad de personas |
| `secondary` | Plata | Pago, mi plan |
| `danger` | Sólo favoritos | El corazón |
| `primary` | El acento de la pantalla | Usar poco: sigue la regla de un solo ámbar |
| `neutral` | Acciones que no son contenido | Cerrar sesión |

Los botones de control (atrás, cerrar, flechas del mazo) no llevan chip de
color: son herramientas, no datos. Todos los tonos usan pares tint/text que
`globals.css` redefine para oscuro (ver la regla de arriba).

## Toast y `night` en oscuro

`--color-night`/`bg-night` es near-black en los dos modos por diseño (burbujas
propias del chat, badges sobre foto). El **toast** ya no lo usa: tiene su par
`--color-toast`/`--color-toast-ink`, que en claro es el mismo negro y en
oscuro se **invierte** (claro `#EEF3F6` con tinta `#0D131A`), porque un toast
casi negro sobre el lienzo oscuro no se distinguía del fondo.

**Dónde va el aviso flotante** (`components/ui/Toast.tsx`): **arriba** en todos
los anchos, centrado, a `calc(var(--chrome-top) + 0.5rem)` (justo bajo el
encabezado; `--chrome-top` = 4rem + zona segura, `globals.css`). Nunca abajo: en
el celular están los botones de acción («Publicar turno») y en escritorio con la
ventana baja ese botón queda a media pantalla y un aviso abajo lo pisaba. Entra
sólo con opacidad y escala (sin desplazamiento), `z-[60]` (sobre el encabezado y
los sheets). **Tocarlo lo cierra** y el toque no pasa a lo que tapa (arriba queda
sobre el botón de la esquina del asistente de publicar y sobre el interruptor de
disponibilidad); los huecos a sus costados sí dejan pasar los toques.
La salida es un fundido corto también con «reducir movimiento» (nunca
instantánea), para que el aviso que se va reciba el segundo toque de un doble
toque. Excepción conocida: con un Modal abierto el aviso queda debajo del velo
(los dos `z-[60]`) y el toque lo recibe el velo, que cierra el Modal.

## Tono de banner por rubro

`SKILL_HERO_TONE` (`lib/skill-style.tsx`): el banner de una tarjeta de turno
sin foto es un tono **profundo y plano** por rubro (petróleo, espresso, pizarra,
ciruela…; el mozo lleva el verde bosque de la marca). Reemplaza al gradiente
saturado: sigue distinguiendo dos turnos seguidos sin competir con el ámbar.
Ningún rubro usa un matiz rojo: el bartender pasó de rojo a borgoña y de
borgoña a petróleo (`#173f4c`, 2026-09-25) porque cualquier rojo se lee como
el color de error.

## v6: celeste claro (vigente desde 2026-10-09)

Historia corta: el 2026-10-08 Julieta pidió pasar el verde bosque a un
degradé violeta (`#5c22cf` → `#8e69d8`), el ámbar `#d97706` a `#ffab25` y la
crema a `#f3f3f3`, y eligió que sea la paleta de **toda la app**, probándola
primero en la landing. El 2026-10-09 decidió que **todo lo que era violeta
pasa al celeste claro `#c4e3ed`** y el resto queda como en la versión violeta.
Se probaron y descartaron el petróleo y una versión con lienzo celeste y
botones naranja `#e64c1e`. Esa misma noche, comparando lado a lado, volvió
al **ámbar de siempre `#d97706`** en lugar del `#ffab25`: con el celeste se
despega más y es el color del logo.

Es un bloque de tokens en `globals.css` ("PALETA CELESTE") que primero se
prendió sólo en la landing y desde el 2026-10-09 rige en `:root`: **en toda
la app pisa los colores de las tablas de arriba (v5.0)**, que quedan como
historia. El modo oscuro toma el ámbar, el celeste y la noche, y aclara sus
`-text` y `-tint` (tabla de abajo). El PDF del design system de
`/mnt/project-files/design-system/` documenta la versión violeta; no se
rehízo.

| Token | v5.0 | v6 | Nota |
|---|---|---|---|
| `--background` | `#FBFAF6` | `#F3F3F3` | Lienzo neutro, como en la versión violeta. |
| `--color-primary` | `#D97706` | `#D97706` | El ámbar de siempre. Siempre con tinta encima (5,93); blanco da 3,19: no. Sobre el celeste, 2,36 (el `#ffab25` daba 1,40). |
| `--color-primary-text` | `#B45309` | `#1C5478` | Azul hondo, el celeste oscurecido: 7,31 sobre el lienzo, 8,11 sobre blanco. |
| `--color-secondary` | `#1B3A31` | `#C4E3ED` | Celeste claro, la superficie de marca. Lleva **tinta** (13,99), no blanco (1,35). |
| `--gradient-brand` | — | `none` | `bg-brand` queda liso. |
| `--color-surface` / `--color-paper` | `#F3EFE6` | `#E5EEF1` | 30% del celeste sobre el lienzo. También el mapa. |
| `--color-line` y los `-tint` | varios | `#DEECF0` | 45% del celeste. |
| `--color-accent` | `#A78BFA` | `#9AC9E7` | |
| `--color-manteca` | `#F1E7A0` | `#C4E3ED` | Dato sobre la noche: 13,85. |
| `--color-ink-mute` | `#7C8A9A` | `#686572` | El de la versión violeta: 4,83 sobre el recesado. Nunca sobre el celeste lleno (4,21). |
| `--color-night` | `#191410` | `#141118` | El de la versión violeta. |

Letra sobre la superficie de marca (`@theme`, con su valor en la paleta):

| Token | De siempre | Celeste | Uso |
|---|---|---|---|
| `--color-on-brand` | blanco | `#111111` | Letra sobre `bg-brand`/`bg-secondary`. Con alfa: al 60% da 4,46 sobre el celeste. |
| `--color-on-brand-label` | `#F1E7A0` | `#1C5478` | Dato destacado (horas del registro, rótulos). 6,01. |
| `--color-on-brand-icon` | `#D97706` | `#1C5478` | Ícono sobre la marca. |
| `--color-brand-veil` | negro 15% | transparente | Velo del banner sin foto. |

En oscuro (`:root[data-theme="dark"]`, sobre el lienzo `#0D131A`, la tarjeta
`#151D26` y el recesado `#1C2631`):

| Token | Oscuro | Contraste |
|---|---|---|
| `--color-primary-text` | `#9AC9E7` | 10,56 · 9,62 · 8,67 |
| `--color-secondary-text`, `--color-manteca-text` | `#C4E3ED` | 13,83 · 12,59 · 11,35 |
| `--color-accent-text` | `#9AC9E7` | 10,56 · 9,62 · 8,67 |
| los `-tint` | el color al 14–16% | |
| `--focus-ring` | `#9AC9E7` | El azul hondo no se ve sobre oscuro. |

Desde el 2026-10-09 (vidrio esmerilado, #412) la superficie de marca **ya no
es celeste lleno en oscuro**: `--color-secondary` es el celeste al 12%
(vidrio sobre la tarjeta) y la letra pasa a clara (`--color-on-brand`
`#EEF3F6`, rótulo e ícono `#9AC9E7`).

### Vidrio y brillo (desde 2026-10-09)

Pedido de Julieta con referencias (degradés, vidrio esmerilado, menos
celeste). Tres tokens y una utilidad, nada más:

| Pieza | Claro | Oscuro | Dónde |
|---|---|---|---|
| `--color-chrome` | blanco al 92% | `#1B1611` al 94% | Encabezado y barra de abajo, con `backdrop-blur-xl`. |
| `--wash` | velo ámbar → durazno arriba al centro | resplandor ámbar en la esquina superior izquierda | Fondo de `body`, debajo de todo. |
| `--glow-image` + `bg-glow` | blanco con brillo celeste arriba a la derecha y ámbar suave abajo | tarjeta oscura con los mismos brillos tenues | Tarjeta destacada de Inicio, cabecera del turno sin foto (mozo), encabezado del Perfil, plan Básico y las dos fichas de "Sabés quién viene" de la landing. |

El **celeste lleno** queda sólo donde decide algo: el bloque de pago del
turno (en Candidatos, la destacada es una tarjeta de foto o de cielo hondo
desde el 2026-11-20). Lo demás que era celeste lleno pasó a
`bg-glow`. No sumar vidrio ni degradé en otros lugares sin pasar por acá: con
dos superficies translúcidas y un brillo por pantalla alcanza.

Reglas que salieron de medir:

- **La letra sobre la marca va en `on-brand`, nunca en `text-white`.** Así
  la misma tarjeta da blanco sobre el verde bosque y tinta sobre el celeste.
  El banner por rubro lo resuelve `heroInk()` (`lib/skill-style.tsx`): con
  foto, siempre blanco.
- **Ninguna sección pasa de la noche a la marca con la letra ya escrita**:
  la tinta no se lee sobre la noche (por eso el resultado ya entra celeste).
- Ningún relleno ámbar lleva letra blanca (3,19): el botón de ubicación de
  Buscar va en tinta. (La splash dejó de ser ámbar el 2026-10-19 y se sacó
  el 2026-12-13; la inicial de los perfiles sin foto va
  en celeste desde el mismo día.)
- Los chips `IconChip` de tono `manteca`, `secondary` y `primary` quedaron
  los tres en celeste con azul hondo: se distinguen por el ícono, ya no por
  el color.
- El anillo de foco es azul hondo sobre claro, ámbar sobre la noche y tinta
  sobre el verde bosque y la banda ámbar (`--focus-ring`).
- La inicial de los avatares sin foto va en tinta: sobre el degradé ámbar da
  9,10 contra 2,06 del blanco.
