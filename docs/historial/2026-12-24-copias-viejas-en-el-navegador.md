# El «Algo salió mal» del panel que volvía: copias viejas guardadas en el navegador

**Pedido:** Julieta (2026-12-24): el error de Sentry STAFFYA-BACKEND-W
(`TypeError: (0 , l.D) is not a function`) volvió a aparecer en el panel, a las 9:13, al abrir la
ficha de una persona. Confirmar la causa antes de arreglar, y que la recarga no haga perder lo que
alguien esté escribiendo.

**La causa.** No era una pestaña vieja: el evento lleva el `release` que estaba en producción
(`c93a9fe`) y la página se había cargado entera a las 9:11, después del deploy de las 8:48.
- Hasta el 2026-12-21, las pantallas salían con permiso para que el navegador usara la copia
  guardada durante 30 días sin preguntar. El [arreglo de ese día](./2026-12-21-pantallas-sin-copia-vieja.md)
  (#934) sacó el permiso de las respuestas **nuevas**, pero lo que cada navegador ya tenía guardado
  lo conserva hasta 30 días.
- Next descarta esa copia porque es de otro build, pero recién después de leerla, y al leerla ya
  cargó los archivos de código viejos que nombra. El módulo viejo queda registrado y la pantalla
  nueva le pide algo que no tiene.
- La función que faltaba (`l.D`, la puntualidad de la ficha) existe desde #919 (2026-12-20 01:15).
  El código viejo que recibió esa pestaña era anterior: tenía cuatro días.

**Cómo se comprobó.** Build de `f23371a` (el anterior a #919) y build de `c93a9fe`, detrás de un
servidor que cambia cuál «está publicado» y manda las cabeceras de cada época, con una API simulada
y un Chromium con su caché. Con la versión nueva publicada, la página usó entre 14 y 16 respuestas
viejas en cada visita y en la segunda se rompió con el mismo error, archivo y posición que en
Sentry (`3lcy7wj1cl9vl.js:1:13012`). Repetido, da igual. Con el arreglo, ningún archivo viejo y la
ficha abre (dos corridas).

**Qué cambió:**
- `frontend/lib/navegacion-al-dia.ts` (nuevo), instalado en `frontend/instrumentation-client.ts`:
  los pedidos de navegación interna de Next preguntan siempre al servidor antes de usar lo
  guardado, sin importar con qué permiso se guardó.
- `frontend/lib/recarga-por-error.ts`: `(0 , x.y) is not a function` cuenta como código mezclado.
  La pantalla se recarga sola una vez (una cada 30 s, sin loop) también en la versión actual, y se
  sigue mandando a Sentry.
- `frontend/components/ActualizadorVersion.tsx`: si la persona escribió algo o tocó un botón o un mapa
  de la pantalla (chips, fechas), la recarga por versión nueva espera al próximo cambio de pantalla. Antes, volver a la app después
  de 15 minutos recargaba en el acto y se perdía lo cargado.
- `e2e/fichas-suaves.spec.ts`: «Cómo llegar» ya no depende de que haya salida a google.com.
- Pruebas: `e2e/error-de-carga-recarga.spec.ts` (con la caché real del navegador) y
  `e2e/recarga-por-version.spec.ts`. Sin el arreglo, las dos nuevas fallan.

**Por qué así:** se descartó `Clear-Site-Data` (borra toda la caché, fotos incluidas) y poner la
versión en la dirección de cada archivo (`deploymentId`: cada deploy obligaría a bajar todo de
nuevo). No suma pedidos: con la cabecera actual el navegador ya preguntaba en cada navegación. Se
descartó también que dos builds generaran el mismo nombre de archivo con otro contenido: en tres
builds seguidos, todos los que coinciden en nombre son idénticos.

**Queda abierto:** STAFFYA-BACKEND-T (`module factory is not available`, `/register`, 2026-12-22)
tiene los mismos rasgos (versión vigente, página recién cargada), pero no se reprodujo aparte.
Después de publicar, mirar unos días si W, Y o T vuelven con un `release` que ya tenga este cambio.
