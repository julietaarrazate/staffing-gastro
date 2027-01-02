# El guardián de diseño

**Qué es.** Un spec E2E (`frontend/e2e/guardian-diseno.spec.ts`) que abre **cada pantalla de la
app** en tema claro y oscuro, a 390 y a 1280 px, y falla si se rompe una regla de diseño. Existe
para que ningún PR vuelva a meter los errores que encontró la recorrida previa a la beta
(Julieta, 2026-12-20).

## Qué mira (6 chequeos por visita)

1. **Una sola acción en tomate.** Cuenta los botones y enlaces visibles y habilitados con el fondo
   del token `--color-primary` (se lee en tiempo de ejecución con una sonda puesta en `body`, no
   va fijo: si el tomate cambia de valor, el guardián lo sigue; si una pantalla redefine el token
   más adentro, no lo ve). Por defecto, como mucho 1; `tomates: 1` exige que haya una. El «+» de la
   barra (`.barra-app-mas`, `.barra-compu-mas`) es chrome persistente y no cuenta (los specs de
   cada área ya lo dejaban afuera). La burbuja propia del chat en oscuro es tomate pero no es una
   acción: no la cuenta.
2. **Contraste.** `@axe-core/playwright`, regla `color-contrast`. Se excluye lo `aria-hidden`
   (decoración pura). También falla un texto **del mismo color que su fondo** (1:1): axe no lo pone
   en `violations`, lo deja en `incomplete` con `equalRatio` (2026-12-24). **No mide** un texto cuyo
   fondo axe no puede calcular (sobre un degradado o una foto): ése se mira a ojo.
3. **Desborde.** La página no scrollea a lo ancho y ningún elemento visible se sale del ancho,
   salvo dentro de un contenedor con scroll horizontal a propósito (carruseles, filtros).
4. **Errores de la app.** Ningún `pageerror`, ni la pantalla «Algo salió mal» (el error de render
   atrapado por `app/error.tsx`, que no llega como `pageerror`), ni el 404 «No encontramos esa
   página» (la ruta no cargó la pantalla real).

5. **Ningún botón principal apagado sin su motivo** (recorrida previa a la beta, 2026-12-20). Todo
   `button.boton-relieve` visible y apagado (no cuenta si está mandando: `aria-busy`) necesita un
   `aria-describedby` que apunte a un texto que se ve. Se hace con `motivoApagado` de `ui/Button`
   (pone el motivo debajo y lo ata solo) o, si la pantalla ya muestra el motivo en otro lugar (el pie
   de «Publicar turno», arriba en el celular y a la izquierda en la compu), con `aria-describedby`.
   Única excepción: un motivo `.sr-only` junto a un campo vacío del mismo `form` (o del bloque
   `[data-campo-y-enviar]`) cuyo placeholder se ve: el «Enviar» del chat, de soporte y del asistente.
   **Sólo mira `button.boton-relieve`:** un botón principal hecho a mano sin esa clase, o un enlace
   con aspecto de botón, no entra en la regla.
6. **Ningún estado vacío mudo.** Todo `[data-estado-vacio]` (lo pone `ui/EmptyState`) trae un botón
   o, además del título, el «qué hacer». El tipo de `EmptyState` ya lo exige al compilar; esto cubre
   un `queHacer` vacío. **Sólo mira `[data-estado-vacio]`:** un vacío escrito a mano, sin `EmptyState`, no lo ve.

Antes de medir, cada fila espera su `espera` (texto propio de la pantalla ya cargada, no del
esqueleto) y a que terminen las animaciones finitas; no hay esperas por tiempo. En las pantallas que cargan datos, la `espera` es un texto que viene de los mocks (un nombre, un mensaje, un ticket), para que no pase con la API vacía o en error. Una fila con
`tomates: 1` falla si no encuentra ningún tomate, así que prueba que la acción de verdad apareció.

## Cómo se usa

```
cd frontend
npm run build
npx playwright test e2e/guardian-diseno.spec.ts          # 276 casos; en una sesión cloud, unos 3 min 30 s con 2 workers
GUARDIAN_CUENTA=1 npx playwright test e2e/guardian-diseno.spec.ts   # además imprime cuántos tomates hay en cada pantalla
```

Corre con el resto de la suite E2E (`npm run test:e2e`), así que lo ve CI, siempre con la matriz completa (en una sesión con 2 workers tarda unos 3 minutos y medio; el tiempo en CI real no está medido).

El Panel del comercio se mide tres veces: como abre, con la tarjeta del evento abierta
(«· evento abierto», con un puesto de dos lugares desplegado) y con «Cancelados» abierto
(«· cancelados abiertos»).

## Pantalla nueva = una línea

Toda pantalla nueva **tiene que entrar** a la tabla `PANTALLAS` del spec:

```ts
{ ruta: "/mi-pantalla", rol: "comercio", tomates: 1 },
```

- `rol`: `publico`, `trabajador`, `comercio` o `admin` (decide con qué cuenta se abre).
- `tomates`: omitido = «como mucho uno»; `1` = «exactamente uno»; `0` = «ninguno»;
  `{ min, max }` para un rango. Si no es 0/1, escribí `porqueTomates` con la decisión que lo permite.
- `tomatesCelular`: cuántos a 390 px, si no son los mismos que en la compu. Sigue siendo un número exacto
  (p. ej. el Panel del comercio: «Publicar turno» en la compu; en el celular ese lugar es el «+» de la barra).
- `antes(page)`: deja la pantalla en el estado que se mide (p. ej. escribir en el chat para
  habilitar «Enviar»).
- `vacio: true`: la misma pantalla con las listas vacías (`VACIABLES` en `guardian-mocks.ts`): mide
  el estado vacío (su tomate, su contraste y que diga qué hacer). `nombre` distingue dos filas de la
  misma ruta (p. ej. otra pestaña de Mis turnos, que se abre con `antes`).
- `excepciones`: `{ tomate | contraste | desborde | errores: "por qué" }` saltea ese chequeo
  para esa pantalla. **Es deuda, no permiso:** llevá un `TODO` y listalo en el PR. No se baja el
  umbral ni se excluye en silencio.
- Los datos viven en `frontend/e2e/guardian-mocks.ts`: parte de las respuestas reales del backend
  (`e2e/contrato`) y suma lo que el contrato no trae. Si la pantalla pide un endpoint nuevo,
  agregalo ahí (un `if` por ruta); lo desconocido contesta `[]`.

## Límites conocidos

- `/turno/[id]` se arma en el servidor y `page.route` no lo alcanza. Su fila usa la API simulada de
  `turno-api-simulada.ts`: sólo se mide con un build apuntando a ella
  (`NEXT_PUBLIC_API_URL=http://localhost:4111/api/v1 npm run build` y `TURNO_API_PORT=4111`); sin eso
  se saltea (como `turno-en-compu.spec.ts`), y CI hoy no la corre. Corré esa combinación antes de
  tocar el detalle del turno.
- El desborde trata `overflow-x: hidden|clip|auto|scroll` como «a propósito»: un elemento recortado
  por un `overflow-x: hidden` no se detecta (sí se detecta si hace scrollear la página).
- Mide pantallas con datos «normales» y, en las filas `vacio: true`, con las listas vacías. Los
  textos larguísimos y los estados de error siguen en sus specs de área (`overflow-audit.spec.ts`,
  `errores-de-carga.spec.ts`, etc.).
- La regla 5 sólo ve los botones apagados **del estado que mide** cada fila. Por eso hay filas que
  dejan la pantalla en el estado apagado (el formulario de `/register`, `/bienvenida`, el chat sin
  escribir). Un botón que se apaga sólo en un estado que ninguna fila alcanza no lo ve: sumá la fila.
