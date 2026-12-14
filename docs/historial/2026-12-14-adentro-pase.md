# El adentro de la app con la estética de la landing «Pase» (#853)

**Pedido:** Abril, 2026-12-14: «maqueteá las pantallas de adentro de la app»;
aprobó la maqueta («me gusta, pasala por Impeccable y Hallmark») y, con las
correcciones de esa revisión, el plan: todo el adentro de una vez, en un
borrador, y a producción sólo con su «sí». Con el cambio en marcha pidió
«también que hagan revisión Hallmark» sobre la app real y preguntó por
Términos y Privacidad.

**Qué cambió:**

- **Toda la app, adentro, lleva la estética de la landing:** arriba el negro
  (sin nubes ni estrellas), los títulos cortos de pantalla en tiza, la letra
  Archivo, la tinta negra, la hoja de papel con las tarjetas blancas y un
  solo acento, el tomate. De noche: negro, hoja `#161616`, tarjetas
  `#1f1f1f`.
- **La acción principal** es un relleno tomate con letra blanca, plano. La
  acción de fila («honda») es negra; de noche, blanca.
- **Lo elegido** (filtros, teclas, casillas, el paso en el que estás) va
  lleno: negro con letra blanca de día, blanco con letra negra de noche.
  Los filtros del mapa van llenos en negro, porque apoyan sobre el mapa.
- **Las barras:** la de abajo marca la pestaña en la que estás con una raya
  tomate (era un óvalo) y el «+» va en tomate con el signo blanco; la de
  arriba de la compu es negra. La cabecera de las legales y del 404 es negra
  en todos los anchos. La barra del sistema del celular se pinta de negro.
- **En la compu** la tarjeta protagonista es negra, con el título en tiza y
  su acción en blanco; los encabezados que apoyan en el lienzo van en tinta.
- **Piezas con color escrito a mano:** el conmutador Lista / Mapa, los pines
  y el radio del mapa, las burbujas del chat (lo propio, lleno en la tinta),
  el velo de las ventanas, el sello «¡Oído!» (cara blanca, relieve tomate),
  el recorrido guiado, el camino de quien viene al turno y la pantalla de
  error general.
- **La encuesta para locales** lleva el encabezado negro también en el
  celular.
- **Cómo:** un bloque en `app/globals.css`, «El adentro de la app con la
  estética de "Pase"», que redefine los tokens después de donde se declaran.
  Las letras de «Pase» se cargan en `app/layout.tsx`. En los componentes
  sólo cambiaron siete colores sueltos y tres clases (`titulo-nombre` en los
  nombres, `titulo-tiza` en «Mis turnos» de la compu).
- **Términos y Privacidad** toman el mismo diseño y el cuerpo del texto
  pasa de 14 a 16 px (17 en la compu).
- **`/historia`** (la landing anterior, para grabar reels) queda como
  estaba: redeclara en su raíz los valores que tenía.
- **Pruebas:** las que describían el celeste y el ámbar ahora describen lo
  nuevo: un solo tomate por pantalla (la misma regla, con el color nuevo),
  lo elegido en la tinta, la raya de la pestaña activa, los radios de 12 y
  16 px y el título en tiza.
- **Decisión y reglas:** [ADR-0039](../adr/ADR-0039-adentro-pase.md);
  `CLAUDE.md` (regla de diseño), `docs/design-system/marca-hoy.md`,
  `docs/reference/MAPA_DEL_CODIGO.md` y `docs/STATUS.md` al día.

**Por qué así:**

- Todo de una vez y no por pantallas: los colores salen de tokens centrales,
  así que por etapas la app habría quedado mitad celeste y mitad negra.
- Antes de tocar la app se maquetaron cinco pantallas sobre la app real y la
  maqueta pasó por Impeccable (24 de 36) y Hallmark: de ahí salieron la
  letra blanca sobre el tomate, el aro de foco blanco sobre el negro, los
  44 px de los botones mínimos, los grises neutros y el título que se achica
  para entrar en dos renglones.
- Las estrellas para calificar miden 44 px en el celular mientras entren;
  con la letra al 200 % en un celular de 320 px se achican en vez de salirse
  de la pantalla. Lo encontró la prueba de la letra agrandada del Panel en
  CI: fallaba una de cada dos veces porque las estrellas llegan un instante
  después que la lista; ahora la prueba las espera antes de medir.
- Después, con el cambio ya en la app, se miró una foto de cada prueba de
  navegador (todas las pantallas, claro y oscuro, celular y compu) y se
  corrigió lo que la maqueta no mostraba: el encabezado de la compu sobre el
  lienzo, los colores de estado sobre el negro, el aviso sin leer, el velo
  detrás de la barra de abajo.
- Por último, a pedido de Abril, la app ya compilada pasó otra vez por
  Hallmark (dieciséis pantallas más las legales). Encontró tres cosas
  graves que la maqueta no podía mostrar (la letra de toda la app seguía
  siendo Inter, el saludo del panel salía en tiza, una inicial que no se
  leía) y una docena de medias y menores; entraron todas las que eran de
  estilo. El detalle está en el ADR-0039.
- Las pruebas encontraron dos más: de noche lo elegido casi no se
  distinguía de lo no elegido, y los filtros del mapa no se leían.
- El relleno tomate es un degradé de un solo color (`--barra-ambar`), como
  lo era el ámbar: así las pruebas siguen reconociendo «la acción principal»
  por su relleno y la regla de una sola por pantalla se sigue midiendo.

**Queda abierto:**

- Los mails (bienvenida, recuperar contraseña, confirmar email).
- Para decidir con Abril (lo anotó la revisión, no se tocó): en las
  pantallas del comercio conviven dos tomates (el «+» de la barra y el
  botón de la pantalla); las estrellas van en tomate; el rojo de peligro se
  parece al tomate.
- Un repaso pantalla por pantalla de lo que la revisión dejó fuera: acciones
  repetidas en el panel, huecos en la compu, botones de texto de menos de
  44 px («Estoy acá», «Ver todos», «Usar mi ubicación actual»).
- Limpieza: los valores celestes siguen declarados más arriba en
  `globals.css` (este bloque los pisa) y los nombres viejos
  (`.app-cielo`, `--barra-ambar`) siguen en el código. `color-system.md` y
  `typography.md` describen todavía la paleta anterior.
