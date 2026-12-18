# Accesibilidad y entrada: títulos de pestaña, foco del menú, bordes y foto del acceso

**Pedido:** de quien retomó la revisión previa a la beta el 2026-12-18 (la sesión no dijo si
Abril o Julieta; completar): «seguí con la tanda 10». Es la parte de pantalla de la tanda 10;
la de orden (pruebas, pipeline, documentos) va en otro PR.

**Qué cambió:**

- **Cada pantalla tiene su título de pestaña** («Inicio — Oído», «Mis turnos — Oído», «Chats —
  Oído», «Panel de admin — Oído»…). Antes todas las pantallas con sesión y «Recuperar
  contraseña» compartían el genérico. Las páginas son de cliente, así que el título va en un
  `layout.tsx` por ruta; en `/admin` y `/chats` el marco de cliente pasó a
  `app/admin/PanelAdmin.tsx` y `app/chats/MarcoChats.tsx`.
- **El menú del celular de la landing no deja escapar el foco:** Tab da la vuelta entre el
  botón de cerrar y los enlaces. `components/landing/pase/Encabezado.tsx`.
- **El borde de los campos en tema claro pasó del 46 % al 60 % de tinta.** Medido contra el
  papel que lo rodea daba 2,8 (acceso) y 2,4 (la nota de «Publicar turno»), debajo del mínimo
  de 3. `--acceso-borde` y `--suave-casilla-borde` en `app/globals.css`.
- **«Años de experiencia» tiene nombre para lectores de pantalla.** `TextField` acepta
  `ariaLabel` para cuando el rótulo visible es un encabezado aparte.
- **La foto de arriba de «Ingresar» y «Crear cuenta» se pide desde el HTML** (sólo en el
  celular, que es donde se dibuja). Era un fondo de CSS: el navegador la pedía después de
  cargar el JavaScript y es lo más grande que se ve al entrar.

Prueba: `frontend/e2e/accesibilidad-entrada.spec.ts`; `acceso-pase.spec.ts` actualizada por el
borde.

**Ya estaba resuelto** (lo dejo anotado para no volver a mirarlo): el error del ingreso ya se
anuncia (`role="alert"`) y la letra de tiza ya se precarga desde que las letras de «Pase» van
en `<html>` (la prueba nueva lo cuida).

**Queda afuera:**

- El formulario de ingreso y de alta sigue dibujándose del lado del cliente (cambio grande).
- El salto de 69 px del encabezado en las páginas públicas de contenido en el celular (0,08,
  debajo del umbral de 0,1): arreglarlo para quien visita lo empeora para quien tiene sesión.
- Botones de menos de 44 px (cumplen el mínimo de 24) y los nombres accesibles que no
  contienen el texto visible.
