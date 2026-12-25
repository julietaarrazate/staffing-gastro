# Los videos con la marca anterior pasan a un archivo

**Pedido:** Abril: que los videos con la marca vieja (la naranja y la celeste) queden aparte, para que
no aparezcan cuando se arma algo con la marca nueva.

**Qué cambió:** nada para quien usa la app. `marketing/videos/` y `marketing/remotion/` pasaron a
`marketing/archivo/`, con un `README.md` que dice que no se usen y dónde está la marca vigente. Se
ajustaron las rutas de los scripts que buscaban `frontend/` y la marca desde ahí (`preparar.mjs`,
`capturar/lib.js`, `capturar/todo.sh`, `render.mjs`), la letra que toma
`tools/teaser-futuro-gastronomia/receta.sh`, y los docs que las nombraban. `CLAUDE.md` avisa que lo de
`marketing/archivo/` lleva la marca anterior.

**Por qué así:** moverlos y no borrarlos, porque los guiones y la herramienta de Remotion se pueden
aprovechar. Las entradas viejas de esta bitácora siguen nombrando las rutas de antes: cuentan lo que
pasó en su momento.

**Queda abierto:** las seis piezas de diciembre (en pausa, ver `../STATUS.md`) necesitan pasar a la
marca nueva antes de retomarse. Los vectores de la marca anterior en `docs/design-system/marca/` no se
movieron: los usan `/historia` y otras herramientas.
