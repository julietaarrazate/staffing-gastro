# «Servicios»: los vencimientos como almanaque, y la botonera de «Hoy»

**Pedido:** Julieta (2026-12-26). Mandó tres videos de referencia de apps de gastos y pidió
que los vencimientos de «Servicios» se vean «como un almanaque», blanco, con sensación de
hoja en 3D y el color de la marca al dar vuelta la hoja. Aprobó un modelo y decidió por
escrito: se guardan **importe, moneda y cada cuánto se repite**; van **los íconos de las
marcas**; va en un PR aparte, junto con que el panel de admin tenga «la misma coherencia que
la landing». El mismo día marcó con una captura que las «Secciones» de «Hoy» «no van con el
sistema actual», y pidió sacar su mail personal de los archivos antes de volver a abrir el
repositorio.

**Qué cambió, para quien administra:**

- **«Servicios» → Vencimientos** es un almanaque: el mes como un taco con anillas, cada día
  con vencimientos lleva la ficha del servicio (con su ícono), hoy va marcado, y al tocar un
  día sale una tarjeta con cada servicio y su importe. Las flechas pasan la hoja, que se da
  vuelta mostrando el dorso en tomate; con «menos movimiento» en el teléfono cambia sin
  animación. Arriba dice cuántos vencimientos quedan en el mes y **el total por moneda**
  (pesos y dólares nunca se suman). Abajo, «Próximos» agrupados por mes, con «Mensual /
  Anual» y en cuántos días vence. En el celular va primero en la pantalla; en la compu, en
  la columna de la derecha.
- **Cargar o corregir un vencimiento** suma importe (opcional), moneda y «Se repite» (no,
  todos los meses, todos los años). Lo ya cargado queda como estaba, sin importe.
- **Lo que se repite se llena solo** en los meses que vienen. Lo que cae el 29, 30 o 31 pasa
  al último día en los meses que no llegan (no se saltea ninguno).
- **Los mails de aviso** siguen saliendo 30 y 7 días antes, ahora por la *próxima* fecha de
  lo que se repite, una vez por vuelta, y dicen el importe. **Lo mensual avisa sólo 7 días
  antes.**
- **«Hoy»:** los pendientes y las «Secciones» llevan la esquina del botón (12 px) en vez de la
  de la tarjeta suave (20 px), que a 44 px de alto se leía como una píldora.
- **El mail personal de Julieta** salió de 15 pruebas de pantalla (pasa a `admin@oido.test`)
  y de `docs/reference/DEPLOY.md`.

**Lo técnico:**

- Dominio (`backend/app/modules/admin/domain/servicios.py`): `Vencimiento` suma `importe`,
  `moneda`, `repite`; `fechas_de`, `proximo` y `ventana_del_almanaque` (un año para atrás y
  dos para adelante). `aviso_que_toca` y `semaforo_de_vencimiento` reciben la repetición.
- Caso de uso (`application/servicios.py`): la vista de cada vencimiento trae `proximo`,
  `fechas`, y `dias`/`semaforo` contra la próxima fecha; el resumen sale ordenado por ella.
- Base: migración `0085` (`amount`, `currency`, `repeats` en `service_expirations`, con sus
  `CHECK`). Sólo agrega columnas, con vacío o valor por defecto: la versión anterior sigue
  andando (ADR-0052) y tiene vuelta atrás. Probada ida, vuelta e ida con una fila vieja.
- Mail (`infrastructure/expiration_notice.py`): cada vencimiento se mira por su próxima
  fecha; la marca de `daily_notices` lleva esa fecha, así cada vuelta avisa una vez.
- API (`api/schemas.py`, `api/routes.py`): `VencimientoRequest` y la respuesta suman los
  campos; `GET /admin/servicios` suma `hoy`, `almanaque_desde` y `almanaque_hasta`.
- Web: `components/admin/AlmanaqueVencimientos.tsx` y su `.module.css`,
  `components/admin/iconos-servicios.tsx`, `lib/servicios.ts`, `app/admin/servicios/page.tsx`.
  La botonera: clase `.admin-boton-fila` en `app/globals.css`, usada en `app/admin/page.tsx`.

**Por qué así:**

- **Las fechas las calcula el servidor**, no la pantalla: la misma regla la usan el
  almanaque, el semáforo y el mail, y en un solo lugar no pueden decir cosas distintas. La
  pantalla tampoco usa el reloj del teléfono: `hoy` viene del servidor (día de Argentina).
- **Lo mensual no avisa a los 30 días:** está siempre a menos de 30 días de su próxima
  fecha; viviría en amarillo y mandaría un mail por mes que no dice nada.
- **Un total por moneda, sin tipo de cambio:** sumar dólares con pesos da un número que no
  existe, y un tipo de cambio en el panel es otro dato que alguien tendría que mantener.
- **Lo que no se repite y ya venció no se da por pagado:** la app no sabe qué se pagó. Sigue
  en «Próximos» marcado como lo que apura («Venció hace 3 días») y arriba se dice aparte,
  para que «Nada para pagar» no lo tape; en la grilla su día tampoco va apagado ni con
  tilde, y su tarjeta dice «ya venció». En cambio, la fecha pasada de algo que se repite va
  apagada y con tilde: es un cobro automático que ya ocurrió.
- **La hoja que gira** son tiras de 14 px encadenadas en 3D, con **una sola cara por tira**
  (se calcula a mano qué lado se ve): con dos caras y `backface-visibility`, Chromium recorta
  el dorso en pantallas angostas.
- **Al abrir un día se apaga toda la pantalla**, también la barra de arriba y la de abajo del
  celular, que viven fuera de la hoja: se apagan con `:has()` desde el CSS de la pieza
  (un brillo de 0,6 es lo mismo que un negro al 40 %), sin tocar la cáscara de la app.
- **Íconos de marcas:** trazos de Simple Icons (CC0). Son marcas de terceros que sólo nombran
  el servicio, en una pantalla que ven dos personas. Un servicio que no está en el catálogo
  lleva una ficha con su inicial.
- **La botonera:** se cambió sólo la esquina, y sólo en las filas que son botones. Las
  tarjetas que agrupan contenido siguen con la suya; los filtros en píldora y la franja clara
  de arriba son de toda la app, no del panel: no se tocaron.
- **Descartado:** marcar cada vencimiento como «pagado» (pide un registro por fecha y alguien
  que lo cargue; no lo pidió nadie) y traer los importes de cada proveedor (ninguno los
  informa de una forma que se pueda leer, ADR-0030).

**Lo que encontró la revisión (otro agente, intentando romperlo) y se corrigió:**

- **Una prueba dependía del día en que se corre:** contaba 26 fechas de algo mensual que
  empezó hace 40 días, y son 27 cuando esos 40 días caen dos meses atrás (los primeros días
  de casi todos los meses). Hubiera fallado en enero. Ahora calcula la cuenta.
- **Una tarjeta podía quedar colgada sobre otro mes:** al tocar «Mes anterior» y, antes de
  que la hoja termine de girar, un día del mes que se va. Mientras la hoja está en el aire no
  se abre ningún día.
- **Versiones cruzadas durante la publicación (ADR-0052):** con la web nueva y el servidor
  anterior no venían `hoy` ni las fechas, y se caía toda la pantalla; ahora dice «Los
  vencimientos se están actualizando» y el resto sigue andando. Con una pestaña vieja y el
  servidor nuevo, corregir una nota borraba el importe y la repetición (el pedido viejo no
  los manda y se pisaban con el valor por defecto); ahora **lo que no viene no se toca**.

**Queda abierto:**

- Ver el giro de la hoja en un teléfono de verdad y en Safari (se probó en Chromium).
- El resto del repaso visual de Administración (filtros en píldora, la franja clara detrás
  del logo): son de toda la app y van con quien lleve la identidad visual.
- El historial viejo de git sigue mostrando el mail personal: reescribirlo no se hizo.
