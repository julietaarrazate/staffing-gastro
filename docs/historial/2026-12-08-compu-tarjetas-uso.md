# Uso diario en tarjetas: Chats, Editar perfil, Ajustes, Asistente y Soporte (ADR-0033)

**Pedido:** Julieta, que las pantallas de uso diario pasen a la dirección de tarjetas de la compu (ADR-0033), desde `lg` (1024 px), siguiendo las maquetas de `design-system/propuestas/compu-tarjetas/`. Celular (390) y tablet (820) no cambian.

**Qué cambió:** desde `lg`, el encabezado va sin cielo, a la x del logo, y el contenido son tarjetas de la grilla de 12.
- `/chats` (los dos roles): lista (4) y conversación (8) a la altura de la ventana; sin conversaciones, la lista a todo el ancho.
- `/profile/edit` del trabajador: 8 + 4 (habilidades, sobre mí, disponibilidad; ubicación, CV). Del comercio: 5 + 7 (nombre, logo y foto del local; ubicación con el mapa).
- `/profile/settings`: 5 + 7 (apariencia, cuenta).
- `/assistant` (los dos roles): conversación (8) y tarjeta nueva «Qué podés pedirle» (4).
- `/support`: «Nuevo» en el encabezado y los tickets en una grilla de 3. `/support/[id]`: conversación (8) y «Datos del ticket» (4).
- Técnico: bloque propio `Uso diario en tarjetas (ADR-0033, 2026-12-08)` al final de `app/globals.css`, con `.pantalla-compu-alta` y `.cielo-compu-vuelta` nuevas y compartidas. `Button` recibe la prop `form` para que «Guardar cambios» viva en el encabezado (portal a un hueco de `app/profile/edit/page.tsx`) y siga siendo el submit del formulario. `SubpaginaSuave` acepta `tarjetas` en sus variantes de grilla.
- Pruebas: nueva `e2e/compu-tarjetas-uso.spec.ts` (1440 y 1920, más 390 sin cambios). Se actualizaron con comentario «ADR-0033» `anchos-de-contenedor`, `asistente-en-compu`, `chats-suave`, `editar-perfil-suave` y `favoritos-soporte-suave`, que medían la disposición vieja (marco de 640 px, cielo de borde a borde, lista de 380 px).

**Por qué así:** decisiones de Julieta.
- El botón principal de cada pantalla sigue ámbar («Guardar cambios», «Enviar», «Completar»), también del lado comercio; no hay otro relleno ámbar en el contenido.
- «Guardar cambios» va a la derecha del encabezado desde `lg`: mismo botón, mismo manejador y mismo estado, con el aviso de error o de guardado a su lado. En el celular queda donde estaba.
- «Qué podés pedirle» sale solo del mensaje de bienvenida existente de cada rol; no se inventan funciones.
- En Soporte, «Cerrar ticket» pasa a la tarjeta «Datos del ticket» (título visible), con el mismo manejador y la misma confirmación.
- Los textos «Disponible ahora» y «Va en camino» no se tocaron.
- La alta de la pantalla (`.pantalla-compu-alta`) tiene un mínimo de 600 px, no 640: a 1024 × 700 el campo de escribir tiene que verse sin desplazar la página (lo exige `chats-suave.spec.ts`).

**Queda abierto:**
- Las anotaciones de las maquetas («PROPUESTA (no existe hoy)», «(ejemplo)») no se implementan; nombres y datos de las maquetas son sólo ejemplos.
- En el comercio, «Nombre del comercio» sigue siendo una etiqueta chica al lado del logo, no un título de tarjeta sobre los dos.
- «Datos del ticket» conserva el texto «Turno: …» de hoy, sin las filas rotuladas «Estado» / «Turno» de la maqueta.
- En el celular, el orden del formulario del trabajador es el de siempre; sólo la compu reordena (habilidades antes que años).
- Al cruzar 1024 px con el formulario de Editar perfil abierto (girar la tablet, achicar o agrandar la ventana), el formulario cambia de disposición y se remontan `LocationPicker` y un `CvUpload` en curso: lo escrito en los campos del formulario se conserva, pero una subida de CV a medias se pierde.
- El botón «Guardar cambios» del encabezado trae el encabezado a la vista (`scrollIntoView`) al terminar de guardar, sólo desde `lg`.
- «Qué podés pedirle» del trabajador muestra la frase entera de su mensaje de bienvenida (no la parte en renglones): el mensaje no trae las partes como ítems propios y no se reformulan.
- La burbuja del usuario en el Asistente lleva letra blanca literal sobre `--suave-elegido`, como el resto de la dirección suave: `--color-on-brand` hoy es casi negro y no se lee sobre ese azul.
