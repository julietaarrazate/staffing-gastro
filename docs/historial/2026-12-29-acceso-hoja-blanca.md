# Acceso: hoja blanca y piezas grises con relieve (#998)

**Pedido:** Abril, 2026-12-29: en «Crear cuenta» la parte de abajo era toda gris;
quería probarla «a la inversa», blanca, con los botones y los campos en gris. Aprobó
el dibujo 14 ese mismo día.

**Qué cambió:** en las pantallas de acceso (`/login`, `/registro`, recuperar y
confirmar el mail) la hoja pasa a ser blanca; los campos, las dos llaves de «Necesito
personal / Quiero trabajar», los botones secundarios y la caja de «Explorar sin
cuenta» quedan en gris con relieve y responden al pasar el mouse. El botón tomate
sigue siendo uno por pantalla. Todo vive bajo `.acceso-pase` en
`frontend/app/globals.css` (token `--acceso-hoja-fondo`), en claro y en oscuro; el
resto de la app no cambia. Prueba nueva: `frontend/e2e/acceso-hoja-blanca.spec.ts`
(la hoja es blanca, cada pieza se distingue de la hoja y su borde de su relleno con
contraste de 3 o más); `frontend/e2e/acceso-pase.spec.ts` al día.

**Por qué así:** es el criterio de la pantalla que Abril tomó de referencia
(«Servicios» de administración): afuera blanco y las piezas en gris. **Para Julieta:**
el aspecto del acceso lo había definido el ADR-0038; el cambio queda anotado ahí con
fecha, y en `docs/design-system/marca-hoy.md`. No cambia la estructura ni los textos.

**Queda abierto:** el botón de Google y el segundo paso del ingreso de administración
no se miraron renderizados con este cambio (los cubre la tanda completa).
