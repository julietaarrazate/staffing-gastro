# ADR-0051 — Los arreglos que sólo tocan la landing corren la prueba corta en la sesión

**Estado:** aceptado · **Fecha:** 2026-12-23 · **Pedido:** Julieta («si no
pierde seguridad, sí») · **Ajusta** el punto 1 de
[ADR-0050](./ADR-0050-ci-con-cupo-de-minutos.md); el resto sigue igual.

## Contexto

La E2E completa (1.896 pruebas, unos 12 minutos en la sesión) corría antes de
marcar listo cualquier PR. En un arreglo de la landing casi todo eso son
pantallas de adentro que el cambio no puede mover, y si se corrige algo después
de la revisión hay que correrla de nuevo.

Lo que une la landing con el resto son `globals.css` y unas pocas piezas que
también usan otras pantallas. Con eso afuera, alcanza con mirar mucho menos.

## Decisión

**1. Cuándo vale la corta.** Sólo si **todo** el diff está en:

- `frontend/components/landing/pase/**`, menos las piezas que importa otra
  pantalla: hoy `letras.ts`, `Isotipo.tsx`, `useBarraDelCelular.ts` y
  `aperturaScript.ts`. Se verifica en el momento con
  `git grep -n "components/landing/pase/" -- frontend/app frontend/components frontend/lib`.
- `frontend/public/landing/**`, menos las fotos del acceso (`pase/acceso-*`).
- `frontend/app/globals.css`, **sólo** reglas cuyos selectores empiecen con una
  clase o un atributo de la landing (`.pase-…`, `[data-pase-…]`). Ni tokens, ni
  `:root`, ni etiquetas sueltas, ni `.acceso-pase…`.
- `frontend/e2e/landing.spec.ts` y `docs/**`.

Un archivo o un selector afuera de esa lista, o una duda: **la completa**.

**2. Qué corre en la sesión.** Ocho archivos: la landing, las páginas públicas,
Google, el acceso, las dos pruebas de sesión que no están en la esencial y el
guardián de diseño, que recorre las pantallas de la app (tomate, contraste,
desborde y errores).

```
taskset -c 0,1 npx playwright test --workers=2 --trace off e2e/landing.spec.ts e2e/paginas-publicas.spec.ts \
  e2e/seo.spec.ts e2e/accesibilidad-entrada.spec.ts e2e/acceso-pase.spec.ts \
  e2e/sesiones-abiertas.spec.ts e2e/admin-dos-pasos.spec.ts e2e/guardian-diseno.spec.ts
```

Con dos procesadores y dos procesos, como en GitHub (2026-12-24,
[ADR-0055](./ADR-0055-corridas-repetidas-y-cupo-de-la-copia.md)): la landing no
está en la E2E esencial, y lo que acá pasa justo allá se queda sin tiempo.

Además, como siempre, `npm run test:unit`, typecheck, lint y build: en el primer
uso (#942) las unitarias encontraron un tamaño de letra a mano que la E2E no ve.
Corren sobre la versión que se va a publicar, no sobre una anterior.

El PR dice que fue la corta y cuántas pasaron.

**3. Qué no cambia.** Al marcar el PR listo, GitHub corre igual la E2E esencial
(privacidad, ingreso, recorridos de cada rol), typecheck, lint, unitarias y
build. Security corre en cada subida y la completa, los jueves sobre `main`. La
revisión de otro agente y el «sí» de Julieta o de Abril siguen siendo
obligatorios.

**4. La completa sigue siendo obligatoria** en todo lo demás: pagos, acceso,
privacidad, cualquier pantalla de adentro, tokens o estilos compartidos,
dependencias y cambios grandes, aunque también toquen la landing.

## Consecuencias

- Las pruebas de privacidad, ingreso y sesión siguen corriendo antes de cada
  publicación: están en la esencial de GitHub y, las dos que faltaban, en la
  corta.
- **Riesgo que queda:** que un cambio de la landing rompa el comportamiento de
  una pantalla de adentro sin que lo vean ni el guardián ni la esencial. Con el
  límite del punto 1 no se conoce un camino; si aparece, lo marca la corrida
  del jueves, se arregla antes que nada y se corrige ese límite.
