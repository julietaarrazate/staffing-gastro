# El ícono del servicio aunque esté escrito distinto

**Pedido:** Julieta (2026-12-26). Preguntó por qué en el almanaque de Administración se ve la
letra y no el ícono del servicio.

**Qué cambió, para quien administra:** un vencimiento cargado como «render», «  Neon » o «github
actions» lleva el ícono de su servicio. Lo que no es de ningún servicio del catálogo sigue con su
inicial.

**Lo técnico:** `clavesDeServicios` en `frontend/lib/servicios.ts`, usada en
`app/admin/servicios/page.tsx`: compara sin mayúsculas, acentos ni espacios de más, con el nombre o
la clave del catálogo, enteros o seguidos de algo que no sea letra ni número. No toca los datos
guardados. Pruebas en `lib/servicios.test.ts` y `e2e/admin-servicios.spec.ts`.

**Por qué así:** el servicio se escribe a mano y la comparación era letra por letra.

**Queda abierto:** nada.
