# DESIGN_TOKENS.md — Tokens de diseño de Staffya

> Fase 3.3 del roadmap de [ART_DIRECTION.md](./ART_DIRECTION.md).
> El contrato entre diseño y código: **todo valor visual que se repite tiene
> nombre**.
>
> Complementa a [COLOR_SYSTEM.md](./COLOR_SYSTEM.md) (el porqué de cada color),
> [TYPOGRAPHY_SYSTEM.md](./TYPOGRAPHY_SYSTEM.md) y
> [ICONOGRAPHY_SYSTEM.md](./ICONOGRAPHY_SYSTEM.md).
>
> Preparado: 2026-07-29 · Versión 1.0

---

## 1. Qué es un token y por qué importa acá

Un token es **un valor con nombre**. `--color-primary` en vez de `#ff6b00`.

No es burocracia: es lo que hace que cambiar la marca sea **un archivo** en
vez de una búsqueda a mano por 200 lugares. Este proyecto ya pagó el precio de
no tenerlos —**289 colores crudos** repartidos en 30 archivos, y el gradiente
de marca duplicado como hex en 7— y ya cobró el beneficio de arreglarlo.

**La regla, y no tiene excepciones:**

> Si un valor visual aparece **más de una vez**, es un token.
> Si aparece **una sola vez**, probablemente esté mal.

---

## 2. Auditoría del estado actual

Medido sobre `app/` + `components/`:

| Token | Usos | Veredicto |
|---|---|---|
| `--color-primary-text` | 63 | ✅ Sano |
| `--color-danger-text` | 28 | ✅ Sano |
| `--color-secondary` | 13 | ⚠️ **Duplica a `--color-success`** (mismo hex) |
| `--color-success-text` | 5 | ✅ Sano |
| `--color-paper` | 4 | ⚠️ Sólo en la landing |
| `--color-warning` | **0** | ❌ **Muerto** |

### 2.1 Tres problemas detectados

**1. `--color-warning` no se usa nunca.** Existe `#fbbf24` declarado y ningún
componente lo consume. Un token muerto es peor que ninguno: alguien lo va a
usar algún día creyendo que forma parte del sistema.

**2. `--color-secondary` y `--color-success` son el mismo color** (`#22c55e`)
con dos nombres. Eso rompe la premisa del sistema: **un valor, un nombre, un
significado**. Hoy nadie sabe cuál usar, y por eso se usan los dos.

**3. No hay tokens de espaciado, motion ni z-index.** Los valores están
sueltos en las clases. La consecuencia es visible: **siete niveles distintos
de `z-index`** (10, 20, 30, 40, 50, 60, 100) sin un orden declarado, y
duraciones de animación hardcodeadas en cuatro valores distintos.

---

## 3. Los tokens

### 3.1 Color — superficie

> Tabla corregida (2026-08-14) para coincidir con `globals.css` real —
> quedaba desactualizada desde la pasada editorial (crema/naranja actual,
> antes gris/naranja más saturado). Regla de esta misma sección, punto 7:
> "si el CSS y este documento se contradicen, gana el CSS".

| Token | Valor | Uso |
|---|---|---|
| `--color-primary` | `#f97316` | Acento de marca: fondo de botón, chips activos |
| `--color-primary-strong` | `#e65a00` | Estado presionado, par de marca |
| `--color-ink` | `#1f1f1c` | Texto principal; fondo en momentos de marca |
| `--background` | `#fff8f0` | Fondo cálido de la app |
| `--color-surface` | `#f5ecdd` | Chips, campos inactivos, tracks |
| `--color-line` | `#ebe2d4` | Bordes de 1 px |
| `--color-paper` | `#fbf2e6` | Franja cálida más profunda que el fondo (landing) |
| `--color-success` | `#2e8b57` | Superficie de éxito |
| `--color-danger` | `#ef4444` | Superficie de error |
| `--color-structure` | `#4a3428` (Espresso) | Estructura/momentos de marca (ADR-0011). Definido, rollout amplio pendiente de verificación visual. |
| `--color-trust` | `#1e4a47` (Petróleo) | Identidad/confianza verificada, **exclusivamente** (ADR-0011, cierra gap de ADR-0010 §5) — nunca estado, nunca reputación |
| `--color-trust-tint` | `#e8f1f0` | Superficie clara del chip de confianza (mismo patrón que `orange-50`/`green-50`) |

### 3.2 Color — texto (contraste AA verificado)

| Token | Valor | Contraste sobre blanco |
|---|---|---|
| `--color-primary-text` | `#b23c08` | **5.93** ✅ |
| `--color-success-text` | `#16823e` | **4.89** ✅ |
| `--color-danger-text` | `#c22f2f` | **5.61** ✅ |
| `--color-trust-text` | `#1e4a47` | Muy oscuro — cumple AA de sobra, no necesita variante separada de la superficie (a diferencia de primary/success/danger) |

> **Regla crítica:** sobre fondo **ink** se usa el token de *superficie*
> (brillante), no el de texto. Sobre el ink actual el naranja de superficie
> cumple; el de texto queda invertido y falla. Ver `COLOR_SYSTEM.md` §4.

### 3.3 Geometría

| Token | Valor | Uso |
|---|---|---|
| `--radius-card` | `1.5rem` (24) | Tarjetas |
| `--radius-btn` | `1.25rem` (20) | Botones |
| `--radius-input` | `1.125rem` (18) | Campos |
| `--radius-sheet` | `1.75rem` (28) | Hojas inferiores |

### 3.4 Elevación

| Token | Valor | Uso |
|---|---|---|
| `--shadow-soft` | `0 8px 24px rgba(17,17,17,.06)` | Reposo |
| `--shadow-float` | `0 16px 40px rgba(17,17,17,.12)` | Por encima (deck, hojas) |

**Dos sombras, no más.** Prohibidas las difusas grandes: envejecen a 2016.

### 3.5 Tipografía

| Token | Valor |
|---|---|
| `--font-display` | Archivo *(pendiente de integrar)* |
| `--font-sans` | Geist |
| `--font-mono` | Geist Mono |

Escala modular 1.25: `12 · 14 · 16 · 20 · 25 · 31 · 39 · 49`.

### 3.6 Iconos

| Token | Valor |
|---|---|
| `--icon-xs` | 16 |
| `--icon-sm` | 20 |
| `--icon-md` | 24 |
| `--icon-lg` | 32 |

### 3.7 Motion

`ART_DIRECTION` §13.3 especifica estos valores. Viven como CSS custom
properties en `globals.css` **y**, duplicados como números, en
`frontend/lib/motion.ts` (`MOTION_UI`/`MOTION_EASE`/
`MOTION_PRESS_SCALE`) — Framer Motion no puede leer una CSS var dentro de su
prop `transition`, así que hace falta la versión JS. Si cambia un valor,
cambia en los dos lugares.

| Token | Valor | Uso |
|---|---|---|
| `--motion-ui` | `200ms` | Transiciones de interfaz |
| `--motion-brand` | `500ms` | Gesto de marca |
| `--motion-ease` | `cubic-bezier(0.2, 0, 0, 1)` | Entrada rápida, salida firme |
| `--motion-press` | `scale(0.96)` | Feedback táctil |

**Sin rebote.** El rebote comunica juego; la llegada seca comunica precisión
(§13.2).

**Migrados a los tokens (2026-08-11):** `EmptyState`, `GuidedTour`,
`SwipeDeck` (dismiss) → `MOTION_UI`; `Reveal`, `SplashScreen` (logo/título/
subtítulo) → `MOTION_BRAND`. (La splash se sacó el 2026-12-13 y con ella
`MOTION_BRAND`, que nadie más usaba; `--motion-brand` queda en CSS.) **Sin migrar a propósito:** las springs de tap
(`Button` y similares — sistema de animación distinto, sin token propio) y
el `markerPop`/pulsos infinitos del mapa (efectos con rebote deliberado o en
bucle, fuera de la regla "sin rebote" de la UI general).

### 3.8 Z-index — **a crear**

Hoy hay siete niveles sin orden declarado. Propuesta:

| Token | Valor | Qué vive ahí |
|---|---|---|
| `--z-base` | 0 | Contenido |
| `--z-raised` | 10 | Tarjetas superpuestas, deck |
| `--z-nav` | 40 | Barra inferior, header |
| `--z-overlay` | 50 | Hojas, modales |
| `--z-toast` | 60 | Avisos temporales |

**Cinco niveles alcanzan.** Si hace falta un sexto, casi siempre el problema
es de estructura, no de apilado.

---

## 3.bis Anchos de contenedor (fase K de la auditoría visual)

Faltaba: no había ninguna regla de ancho, y cada pantalla eligió el suyo a
mano. Medido en un render a 1440px, el contenido arrancaba en **cuatro
columnas distintas** — y en cuatro pantallas era **más ancho que el propio
header**, así que el contenido se escapaba del marco que lo enmarca.

| Ruta | Antes | Ahora |
|---|---|---|
| `/shifts`, `/my-shifts`, `/admin`, `/chats` | 1152 (más ancho que el header) | 1024 |
| `/support`, `/favorites` | 896 | 1024 |
| `/feed`, `/buscar`, `/shifts/new`, `/admin/support` | 1024 | 1024 |
| `/terminos`, `/privacidad` | 672 | 672 (lectura) |

**La regla, en una línea: el contenido alinea con la barra de arriba.**

> **Desde el 2026-11-30 ([ADR-0032](../adr/ADR-0032-la-app-en-la-compu-a-todo-el-ancho.md))**
> la barra ya no mide 1024: es de borde a borde, con el contenido en una grilla de
> 12 columnas, un margen lateral que crece con la pantalla (`--app-margen`: 16, 24,
> 32, 40, 48 y 64 px en el celular, 768, 1024, 1280, 1440 y 1920) y un máximo de
> 1792 px (`--app-ancho-max`); la clase `.app-ancho` aplica las dos cosas. Las
> pantallas se pasan a la grilla de a grupos
> ([`ESCRITORIO_PANTALLAS.md`](../planning/ESCRITORIO_PANTALLAS.md)); hasta su PR, una
> pantalla sigue en su marco de 1024 (`--app-frame`), centrada bajo la barra. Lo de
> abajo es la regla de la fase K, que sigue valiendo para esas pantallas.

| Token | Valor | Cuándo |
|---|---|---|
| `--app-frame` | `64rem` (1024px) | Default de toda pantalla de app. Es el ancho del header, así que el contenido alinea con el logo |
| `--app-reading` | `42rem` (672px) | Texto corrido largo (legales), donde la medida de línea pesa más que alinear |
| `--app-margen` | 16 → 64 px según el corte | Margen lateral de la grilla de la compu (ADR-0032) |
| `--app-ancho-max` | `112rem` (1792px) | Ancho máximo del contenido en la compu (ADR-0032) |
| `--app-lista-mapa` | `460px` | La lista fija al lado del mapa (`/buscar`, `/map`, `/search`) |

Se usan por las clases `.app-container` y `.app-container-reading`
(`globals.css`), no escribiendo el `max-w-*` a mano.

**Más angosto que el marco es legítimo** cuando hay un motivo (el asistente es
una columna de chat; `/profile` y `/subscription` se angostan en tablet). Más
ancho, no: eso es lo que se lee como roto.

**Por qué por token y no cambiando `max-w-6xl` por `max-w-5xl` en cada
archivo:** el problema no era el valor sino que no hubiera regla. Con seis
pantallas eligiendo a mano, la séptima vuelve a elegir mal. Hay un test E2E
(`e2e/anchos-de-contenedor.spec.ts`) que falla si una pantalla excede el marco.

---

## 4. Reglas

0. **El contenido alinea con la barra.** Una pantalla migrada usa la grilla de la
   compu (`--app-margen`, `--app-ancho-max`); una no migrada, su marco de
   `--app-frame`. Ver §3.bis y ADR-0032.
1. **Ningún valor visual repetido sin token.** Un color, radio, sombra o
   duración que aparece dos veces se nombra.
2. **Un valor, un nombre.** Dos tokens con el mismo valor son un bug
   (`secondary`/`success` hoy).
3. **Ningún token sin uso.** Se borra (`warning` hoy).
4. **Superficie ≠ texto.** Un color de superficie nunca se usa como texto
   sobre claro sin su variante `-text`.
5. **Los tokens nuevos se documentan acá**, no sólo en el CSS.
6. **Nada de valores mágicos en componentes.** Si aparece un `#hex` o un
   `Npx` suelto en un `.tsx`, es deuda.

---

## 5. Plan de limpieza

| # | Acción | Riesgo |
|---|---|---|
| 1 | Eliminar `--color-warning` (0 usos) | Ninguno |
| 2 | Unificar `--color-secondary` → `--color-success` (13 usos) | Bajo, mecánico |
| 3 | Crear tokens de motion y migrar las duraciones sueltas | Bajo |
| 4 | Crear tokens de z-index y mapear los 7 niveles a 5 | **Medio** — el apilado hay que verificarlo mirando |
| 5 | Integrar `--font-display` con Archivo | Pendiente de la decisión tipográfica |

**El paso 4 no es mecánico:** cambiar z-index sin mirar la pantalla puede
tapar cosas. Se hace con capturas de cada pantalla que use superposición.

---

## 6. Checklist

- [ ] No hay tokens con 0 usos
- [ ] No hay dos tokens con el mismo valor
- [ ] No hay `#hex` sueltos en componentes
- [ ] Todo color de texto sobre claro usa su variante `-text`
- [ ] Las duraciones salen de tokens, no de números sueltos
- [ ] El z-index tiene como máximo 5 niveles
- [ ] Este documento coincide con `globals.css`

---

## 7. Dónde vive cada cosa

| Qué | Archivo |
|---|---|
| Definición de tokens | `frontend/app/globals.css` |
| Radios y sombras | `:root` |
| Colores de marca | bloque `@theme` (genera utilidades Tailwind) |
| Tipografías | `@theme inline` + `next/font` en `layout.tsx` |
| Este contrato | `docs/design/DESIGN_TOKENS.md` |

> Si el CSS y este documento se contradicen, **gana el CSS** y hay que
> actualizar el documento en el mismo PR. La documentación que miente es peor
> que la que falta.
