# Los mails con la estética de la landing «Pase»

**Pedido:** Abril, 2026-12-14: después de publicar el adentro de la app con
la estética «Pase», «después seguí con los mails». Era la etapa que quedaba
anotada desde el acceso (#852): primero el acceso, después el adentro y los
mails.

**Qué cambió:**

- **Los nueve mails** (las dos bienvenidas, confirmar el email, recuperar la
  contraseña, «entraron con Google», verificar la identidad, «Te eligieron»,
  la verificación rechazada o aprobada y los avisos del plan) comparten un
  solo molde, `backend/app/modules/notification/domain/email_templates.py`,
  y ese molde pasa a la estética de la app:
  - **Arriba, el negro** de lo de arriba de la app, con la palabra «oído» en
    blanco, la etiqueta del mail en una pastilla gris y el título en blanco.
  - **El fondo es el papel** (`#f0eded`) y el cuerpo va en una tarjeta
    blanca con un borde fino.
  - **Un solo acento: el botón, en tomate** (`#b8321c`) con la letra blanca
    (contraste 5,98). El número de cada paso va en negro.
  - **La letra es Archivo**, con Arial donde el programa de correo no la
    carga (casi todos: Gmail y Outlook muestran Arial).
  - **Los textos son los mismos.**
- **Las imágenes de los mails** (`frontend/public/mail/`): `oido-blanco.png`
  (nueva, la palabra en blanco para el encabezado) y `oido.png` (la del pie,
  ahora en negro en vez de azul hondo). `pinche.png`, el ícono que iba
  arriba, ya no lo pide ningún mail nuevo; queda publicado, con el ícono
  tomate de hoy, para los mails que ya se mandaron.
  `frontend/scripts/build-icons.mjs` escribe las dos palabras y
  `build-icono-app.py`, el ícono.
- **Pruebas:** `backend/tests/test_email_templates.py` describe el diseño
  nuevo con la misma exigencia que antes: el tomate sólo en el botón y con
  letra blanca que se lee, el encabezado negro con el título en blanco, la
  marca como imagen con `alt` (Gmail no muestra SVG), las imágenes que el
  mail pide existen en el sitio, y ninguna de las dos paletas anteriores
  (la crema y la celeste con ámbar) vuelve. Ahora cubre también «entraron
  con Google» y el aviso del plan, que no estaban en la lista. Las pruebas
  de contenido (vencimientos, «¿No pediste esto?», lo que no se promete)
  quedan como estaban.

**Por qué así:**

- **El título no va en tiza.** Los programas de correo no cargan letras de
  la web: la tiza caería en Arial en casi todas las casillas. La única forma
  de mostrarla sería una imagen por título, que no se lee con las imágenes
  bloqueadas ni con lector de pantalla. Queda en la letra gruesa, en blanco
  sobre negro.
- **La palabra «oído» arriba en vez del ícono:** es lo que lleva la barra
  negra de la app y de la landing; el ícono tomate arriba sumaba un segundo
  acento al lado del botón.
- **`pinche.png` no se borra:** los mails ya enviados lo siguen pidiendo.
- **Sin modo oscuro propio:** el mail tiene un solo juego de colores, como
  hasta ahora; cada programa de correo lo oscurece a su manera.

**Queda abierto:**

- Mirarlos en una casilla real de Gmail y de Outlook (sigue pendiente desde
  el 2026-11-28): las fotos de este cambio salen de un navegador.
- Si la cinta «¡Oído!» va en el confirmar y en «Te eligieron» (pendiente de
  antes, no se tocó).
