# Landing: el menú con la letra grande y tres detalles más

**Pedido:** Julieta (2026-12-23), después de ver los cuatro comparados «hoy / con
el arreglo». Tres venían anotados de la revisión del #942; el del menú apareció
al sacar las capturas.

| Qué pasaba | Dónde se ve | Qué se cambió |
|---|---|---|
| El botón del menú se aplastaba a 2 px o quedaba fuera de la pantalla | Celular con la letra del navegador al 150 o 200 % | `pase/Encabezado.tsx`: el botón no se achica (`shrink-0`); «Ingresar» se guarda por debajo de 15rem de ancho y «Crear cuenta» por debajo de 17rem. Los dos siguen adentro del menú |
| Los pasos para instalar se salían 8 px del gris | 320 px con la letra al 200 % | `InstalarPasos.tsx`: «Agregar a inicio» e «Instalar app» van con su punto en un bloque que baja entero y, si ni así entra, se parte |
| El borde de la pregunta elegida con Tab salía cuadrado | Teclado | `pase/Preguntas.tsx`: la curva va escrita en el `summary`. `rounded-[inherit]` daba 0: adentro de un `<details>`, `summary` no hereda de él sino de un hueco interno del navegador |
| El botón del final pisaba 29 px del borde vacío de una tarjeta | Ventanas de 861 a 960 px de ancho, apaisadas | `globals.css`, `.pase-pasada`: 40 px más de recorrido (`--cola`) de 861 a 1023 px |

Los anchos en `rem` de las consultas crecen con la letra que eligió la persona:
por eso con la letra normal no cambia nada (320 px son 20rem).

**Medido:** el botón contra las tarjetas en 25 ventanas de 700 a 1024 px, los
dos lados de la pastilla: ninguna se toca (la más justa queda a 38 px). El
encabezado en 14 combinaciones de ancho y letra: el botón mide siempre 44 px o
más y entra entero.

**Pruebas:** tres nuevas en `e2e/landing.spec.ts`. La de «Compartir» del pie
fallaba 1 de cada 8 veces, también en `main` (130 de 150): tocaba el botón antes
de que la página terminara de cargar. Ahora espera a que se vaya la apertura.

**Resultados:** E2E completa 1.880 pasaron, 21 salteadas, 0 fallas; Vitest
1.712/1.712. Otro agente lo revisó y lo aprobó. Queda sin cubrir un caso muy
raro: con la letra al 200 % y menos de 280 px de ancho, el botón del menú se
corta a la derecha.

**Corrió la completa, no la corta** (ADR-0051): `InstalarPasos.tsx` está fuera
de `components/landing/pase/`.

La letra grande se simuló en la compu (tamaño de letra de Chrome). Falta verla
en un teléfono real.
