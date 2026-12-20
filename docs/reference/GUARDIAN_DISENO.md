# El guardián de diseño

**Qué es.** Un spec E2E (`frontend/e2e/guardian-diseno.spec.ts`) que abre **cada pantalla de la
app** en tema claro y oscuro, a 390 y a 1280 px, y falla si se rompe una regla de diseño. Existe
para que ningún PR vuelva a meter los errores que encontró la recorrida previa a la beta
(Julieta, 2026-12-20).

## Qué mira (4 chequeos por visita)

1. **Una sola acción en tomate.** Cuenta los botones y enlaces visibles y habilitados con fondo
   `rgb(184, 50, 28)`. Por defecto, como mucho 1; `tomates: 1` exige que haya una. El «+» de la
   barra (`.barra-app-mas`, `.barra-compu-mas`) es chrome persistente y no cuenta (los specs de
   cada área ya lo dejaban afuera). La burbuja propia del chat en oscuro es tomate pero no es una
   acción: no la cuenta.
2. **Contraste.** `@axe-core/playwright`, regla `color-contrast`. Se excluye lo `aria-hidden`
   (decoración pura, p. ej. la cinta de puestos de la landing, que es casi invisible a propósito).
3. **Desborde.** La página no scrollea a lo ancho y ningún elemento visible se sale del ancho,
   salvo dentro de un contenedor con scroll horizontal a propósito (carruseles, filtros).
4. **Errores de la app.** Ningún `pageerror` ni la pantalla «Algo salió mal» (el error de render
   atrapado por `app/error.tsx`, que no llega como `pageerror`).

## Cómo se usa

```
cd frontend
npm run build
npx playwright test e2e/guardian-diseno.spec.ts          # ~2 min, 8 workers
GUARDIAN_CUENTA=1 npx playwright test e2e/guardian-diseno.spec.ts   # además imprime cuántos tomates hay en cada pantalla
```

Corre con el resto de la suite E2E (`npm run test:e2e`), así que lo ve CI.

## Pantalla nueva = una línea

Toda pantalla nueva **tiene que entrar** a la tabla `PANTALLAS` del spec:

```ts
{ ruta: "/mi-pantalla", rol: "comercio", tomates: 1 },
```

- `rol`: `publico`, `trabajador`, `comercio` o `admin` (decide con qué cuenta se abre).
- `tomates`: omitido = «como mucho uno»; `1` = «exactamente uno»; `0` = «ninguno»;
  `{ min, max }` para un rango. Si no es 0/1, escribí `porqueTomates` con la decisión que lo permite.
- `antes(page)`: deja la pantalla en el estado que se mide (p. ej. escribir en el chat para
  habilitar «Enviar»).
- `excepciones`: `{ tomate | contraste | desborde | errores: "por qué" }` saltea ese chequeo
  para esa pantalla. **Es deuda, no permiso:** llevá un `TODO` y listalo en el PR. No se baja el
  umbral ni se excluye en silencio.
- Los datos viven en `frontend/e2e/guardian-mocks.ts`: parte de las respuestas reales del backend
  (`e2e/contrato`) y suma lo que el contrato no trae. Si la pantalla pide un endpoint nuevo,
  agregalo ahí (un `if` por ruta); lo desconocido contesta `[]`.

## Límites conocidos

- `/turno/[id]` se arma en el servidor y `page.route` no lo alcanza: el guardián lo mide con los
  datos que llegan por el navegador; el detalle con la API simulada sigue en
  `turno-en-compu.spec.ts` (ver `turno-api-simulada.ts`).
- Mide pantallas con datos «normales». Los textos larguísimos y los estados vacíos o de error
  siguen en sus specs de área (`overflow-audit.spec.ts`, `errores-de-carga.spec.ts`, etc.).
