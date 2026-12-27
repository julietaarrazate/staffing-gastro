# Administración: un solo bloque negro, y abajo todo claro (#976)

**Pedido:** Julieta (2026-12-27). Eligió sobre los dibujos: «Es como una tarjeta negra… me gusta
más»; «si ya están los bloques en negro grandes arriba, abajo tratar de no usar todo negro»; sobre
los botones claros, «que tenga como un poquito más de pulido»; y sobre la lista blanca con botones
grises, «ahí quedaría raro… déjalo solo en la administración». Administración es el lugar donde se
prueba la estética antes de llevarla al resto de la app.

**Qué cambió, en el teléfono y la tablet (la compu queda igual):**

- Hoy, Turnos en vivo, Personas, Verificación, Soporte, Crecimiento, Métricas, Problemas en
  turnos, Registro, Herramientas y Seguridad abren con un bloque negro con lo que hay que saber
  (la cifra, el buscador, el selector). Es el único negro de la pantalla.
- Abajo, página blanca y tarjetas y botones del mismo gris claro con un biselado fino. El color
  queda para lo que informa: el tilde verde de «Aprobar», la cruz roja de «Rechazar», el punto de
  lo que falta. En oscuro, el mismo criterio.
- «Hoy» junta lo que apura en una sola lista y las secciones van con su ícono.
- Una cifra que no cargó dice «—», nunca cero ni «Al día».
- El selector marca la opción con una ficha que se corre hasta la elegida.
- **En toda la app:** los botones se hunden al tocarlos ([historial](./2026-12-27-el-boton-contesta.md)).

**Lo que encontró la revisión, ya arreglado y con prueba:** a 320 px o con la letra grande se
partían palabras en Verificación, Crecimiento y Personas; en «Turnos en vivo» el filtro del enlace
podía quedar fuera de la vista; en el almanaque de «Servicios», a 320 px, un día con dos fichas
ensanchaba su columna y el domingo salía cortado (esto último ya pasaba en producción).

**Lo técnico:**

- Piezas: `components/admin/BloqueAdmin.tsx` con `bloque.module.css`; `ui/BloqueNegro`,
  `ui/Renglon`, `ui/Cuadro` (`CuadroPapel`) y la variante `negro` de `ui/SegmentedControl`.
- El gris y la página blanca son tokens `--admin-*` y `--fino-*` en `globals.css`, bajo
  `:root:has(main .admin-suave)` y hasta 1023 px: no alcanzan otras pantallas ni la compu.
- Pruebas: `e2e/admin-papel.spec.ts`, `e2e/admin-servicios.spec.ts`, `e2e/boton-contesta.spec.ts`
  y las unitarias de cada pieza. Con el código de antes, las de los arreglos fallan.

**Queda afuera de esta salida:** el PR traía también otra vuelta de «Publicar para un evento» y de
«Editar perfil». Vuelven a como están en producción: el comercio y quien trabaja van al final, con
la estética que quede definida acá. El código está en los commits del #976
(`git fetch origin pull/976/head`; se recupera revirtiendo «Esta salida lleva sólo
Administración»).

**Sin comprobar:** en un teléfono de verdad y con lector de pantalla.
