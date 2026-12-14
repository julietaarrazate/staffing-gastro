# Las pantallas de acceso con la estética de la landing «Pase» (#852)

**Pedido:** Abril, 2026-12-13: «empecemos a alinear un poco la plataforma con
la landing […] empezaríamos primero con registrate o ingresá, que es como un
intermedio»; aprobó la maqueta corregida («sí, armalo, vamos con eso») y el
orden: primero el acceso, después el adentro de la app y los mails.

**Qué cambió:**

- **«Ingresar», «Crear cuenta», «Recuperar contraseña», «Elegí una nueva
  contraseña» y «Confirmá tu email»** (sin sesión) usan una cáscara nueva,
  `components/acceso/pase/PantallaAccesoPase.tsx`: arriba el negro con la
  foto del riel, el «oído» en blanco y el título en tiza con la raya tomate;
  debajo la hoja con el formulario (papel de día, oscura de noche); el botón
  principal en tomate con la flecha, como los de la landing.
- **En la compu:** la barra de arriba es negra y marca la pantalla en la que
  estás (`BarraAccesoPase.tsx`; `Navbar` ya no pone la suya ahí); la tarjeta
  de al lado es negra con la foto y «Turnos de gastronomía en CABA»; los
  tres puntos quedan sólo en «Crear cuenta».
- **El rol** se elige con «Quiero trabajar» y «Necesito personal», los
  nombres de los botones de la landing.
- **Textos de ejemplo:** el email muestra `tu@email.com`; el nombre y la
  contraseña quedan vacíos (repetían la etiqueta) y «Mínimo 8 caracteres»
  va fijo debajo de la contraseña.
- **La barra del celular** se pinta de negro en estas pantallas
  (`useBarraDelCelular`, que ahora comparten con la landing).
- **Estilos:** un bloque nuevo al final de `app/globals.css`, «El acceso con
  la estética de "Pase"», que cambia los tokens adentro de `.acceso-pase`.
- **Pruebas:** `e2e/acceso-pase.spec.ts` (nueva) describe el diseño nuevo en
  claro y oscuro, celular y compu; `e2e/acceso-suave.spec.ts` pasa a
  `bienvenida-suave.spec.ts` y se queda con la bienvenida; las que buscaban
  los campos por su texto de ejemplo ahora los buscan por su etiqueta.
- **Decisión y reglas:** [ADR-0038](../adr/ADR-0038-acceso-pase.md);
  `CLAUDE.md` (regla de diseño), `docs/design-system/marca-hoy.md` y
  `docs/reference/MAPA_DEL_CODIGO.md` al día.

**Por qué así:**

- Antes de tocar la app se hizo una maqueta aparte y se la pasó por la
  crítica de Impeccable (22 de 36 la primera versión) y los revisores de
  Hallmark. De ahí salieron el borde visible de los campos, el título que
  entra en un renglón a 360 px, los campos en dos columnas en la compu y la
  tarjeta de al lado más callada en «Ingresar».
- La cáscara nueva es un archivo aparte y la celeste queda entera: la
  bienvenida la sigue usando y se vuelve cambiando una línea en cada página.
- Los colores entran por los tokens que ya usa la app, no pieza por pieza:
  los campos, los botones y la casilla compartidos no se tocaron.

**Queda abierto:**

- La bienvenida y «Confirmá tu email» con sesión siguen celestes: al crear
  la cuenta se pasa de negro a celeste hasta que cambie el adentro.
- Lo que sigue (Abril): maquetar dos o tres pantallas de adentro de la app,
  y los mails (bienvenida, recuperar contraseña, confirmar email) como etapa
  aparte.
- El texto del error del email en la maqueta era un ejemplo: en la app
  quedaron los mensajes de siempre.
