# Soporte ya no muestra «Nuevo» un instante antes de «Hacer una consulta» (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Es el S13 de la lista privada: se vio en el ensayo general del 28/12.

**Qué pasaba:** en «Soporte», a quien todavía no hizo ninguna consulta le aparecía el botón
«Nuevo» mientras cargaba la lista, y al terminar de cargar lo reemplazaba «Hacer una consulta» del
cartel vacío. Con conexión lenta se alcanzaba a tocar un botón que después desaparecía.

**Qué cambió:** `frontend/app/support/page.tsx`: el botón «Nuevo» (el de arriba en el celular y el
del encabezado en la compu) no se muestra hasta saber si hay consultas. Si la lista falla, sigue
estando, para poder escribir igual.

**Pruebas:** `frontend/e2e/support.spec.ts`, «mientras carga la lista de Soporte no aparece el
botón «Nuevo»», a 390 y a 1440 px (fallan con el código de antes). El archivo entero y
`favoritos-soporte-suave.spec.ts` pasan.
