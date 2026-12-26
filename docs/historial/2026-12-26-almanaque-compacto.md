# El almanaque, compacto en el teléfono

**Pedido:** Julieta (2026-12-26). «Está un poco grande… en el teléfono podría ser un poco más
pequeño. En la versión desktop no hay problema»; «en Gasti en una sola pantalla se puede ver el
calendario y se ve también los próximos cobros».

**Qué cambió, para quien administra:**

- **En el teléfono**, el título y el total del mes van en un renglón, el mes es más bajo y
  «Próximos» va pegado: a 390 × 844 se ven sin desplazar el mes entero y dos renglones (uno si el
  mes tiene seis semanas). La explicación de los mails quedó debajo de la lista. De 768 px para
  arriba no cambia.
- **Google, Linear y Claude** llevan su ícono («Google Workspace» salía con la G).
- **Con la página agrandada con dos dedos**, correr el dedo de costado mueve la vista y no pasa
  de mes.
- **Barra de arriba de Administración, en claro:** al pasar el mouse, el fondo ya no tapa la letra, y la pestaña en
  la que se está conserva el suyo.

**Lo técnico:**

- `AlmanaqueVencimientos.module.css`: un bloque `max-width: 767.98px`. Las semanas pasan de 47 a
  44 px (no menos: es lo que se toca). No se tocó el pliegue de la hoja.
- Íconos: trazos de Simple Icons 16.41.0, como los demás. Como no están en el catálogo del
  servidor, los reconoce `MARCAS_SUELTAS` en `lib/servicios.ts`.
- Zoom: con `visualViewport.scale` mayor que 1 el gesto no arranca y el taco suelta
  `touch-action`.
- `globals.css`: fondo de hover propio de `.barra-compu`.
- Pruebas en `e2e/admin-servicios.spec.ts`, `e2e/admin-suave.spec.ts` y `lib/servicios.test.ts`.

**Revisado:** a 320 y 360 px el total no pisa el título (dos monedas largas, una sola larga, «Sin
importe» y vacío); queda una prueba de resguardo.

**Queda abierto:**

- En pantallas más bajas que 844 px no llegan a verse dos renglones; tampoco si los primeros
  tienen nota.
- Probar el zoom en un teléfono de verdad: el navegador de las pruebas no corre la vista con un
  toque simulado.

**Revisión (otro agente, leyendo el código):** aprobó. De ahí salió el arreglo de la pestaña
activa y la medición a 320 px. No encontró reglas que se escapen a la compu ni marcas sueltas que
pisen al catálogo.

**Pruebas en la sesión, sobre el código final:** typecheck sin errores, lint con 0 errores,
unitarias 1958 de 1958; `admin-servicios`, `admin-suave` y el guardián, 353 pasaron y 0 fallaron.
La E2E completa corrió antes de los dos ajustes de la revisión: 2200 pasaron y 1 falló, una
prueba de la landing que falla a veces sola (`e2e/landing.spec.ts`, «la comanda sale en papel
arrugado…», a 1280x720); repetida pasó 105 de 105 con este código y con el de `main`. Quedó
anotada en `docs/STATUS.md`. La E2E completa sobre el código final corre en GitHub, con la
etiqueta `e2e-completa`: el repositorio pasó a público el 26/12 a la noche y esa corrida ya no
gasta del cupo de minutos.
