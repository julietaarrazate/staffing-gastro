# Un chat abierto no ocupa la base, cada imagen es de quien la subió y un título que no se leía

**Pedido:** Julieta (2026-12-24): «Comenza con los arreglos». Los tres salieron del repaso de lo
que ya estaba en producción (auditoría antes de la beta).

**Qué cambió:**
- **Con muchos chats abiertos la app sigue andando.** Cada persona con un chat en pantalla se
  quedaba con una de las once conexiones a la base que tiene toda la app, todo el tiempo que lo
  tuviera abierto. Con once a la vez, lo demás (Inicio, postularse, marcar la llegada) esperaba y
  terminaba en error para todos.
- **La foto, el logo y la portada son de la cuenta que los subió.** El perfil guarda sólo
  imágenes propias y, al dar de baja una cuenta, se borran las suyas y ninguna más. Lo que ya
  estaba puesto sigue igual. Si alguien subió una imagen con la versión anterior y la guarda
  justo después del cambio de versión, lee «No pudimos guardar esa imagen. Subila de nuevo.».
- **«Así lo van a ver» se lee.** En el último paso de «Publicar turno», en el celular y en claro,
  salía negro sobre negro.

Técnico: `chat/api/dependencies.py::get_ws_thread` comprueba que la persona participa y devuelve
la conexión antes de abrir el canal (`backend/tests/test_chat_conexiones.py`, con un pool de dos y
cuatro canales abiertos). `core/cloudinary.py::is_image_upload_of` y
`core/url.py::es_imagen_subida_por`: el nombre que firma `POST /uploads/sign-image` lleva la marca
de la cuenta, como el CV desde el 2026-11-19; la baja la mira en
`verification/infrastructure/repositories.py::queue_image_url_deletions`
(`backend/tests/test_imagenes_de_cada_cuenta.py`). `.letra-mano` en `globals.css` ya no trae
color. Sin migración.

**Por qué así:**
- El otro canal en vivo (los avisos) ya devolvía su conexión desde el 2026-12-18; al chat le
  faltaba lo mismo. Se descartó agrandar el pool: sólo corría el problema a más chats, y las
  conexiones tomadas de más ya agotaron el cupo gratis de la base una vez (incidente del
  2026-08-26, contado en `backend/app/core/database.py`).
- La marca en el nombre no pide tabla ni migración, y es la que ya cuida el CV
  ([ADR-0021](../adr/ADR-0021-documentos-de-identidad-privados.md)). Las imágenes de antes no la
  tienen: en la baja se borran si ninguna otra cuenta las muestra.
- Una regla de `globals.css` le gana a las clases de Tailwind: con color propio, `.letra-mano`
  tapaba el que le ponía la tarjeta. El guardián de diseño no lo vio por dos motivos: sólo abría
  el primer paso de «Publicar turno», y a un texto del mismo color que su fondo axe no lo da por
  malo, lo deja «incompleto». Ahora mide también el último paso y cuenta esos textos como falla
  (lo encontró la revisión de otro agente). En el resto de las pantallas no apareció ninguno.

**Queda abierto:** de estos tres, nada. Lo que sigue de la auditoría quedó en orden en
[`docs/STATUS.md`](../STATUS.md), «Auditoría antes de la beta», para retomarla en otra sesión.
