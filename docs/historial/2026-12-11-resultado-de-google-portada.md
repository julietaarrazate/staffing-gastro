# El resultado de Google de la portada: título, descripción y planes fuera del recorte

**Pedido:** Julieta, 2026-12-11. Al buscar la marca, Google mostraba
«oído — Personal gastronómico, ya.» y, como descripción, un recorte de la
carta de precios con las palabras pegadas («Inicial$9.900 por mes…»). Quería
un resultado que se entienda solo: qué es Oído, para quién y qué se puede
pedir.

**Qué cambió:** a la vista, nada (capturas de la sección de precios antes y
después idénticas píxel por píxel, en claro y oscuro, a 390 y 1280 px).

- `frontend/app/page.tsx`: la portada declara su título y su descripción
  propios, también en la tarjeta para compartir (`openGraph`, `twitter`).
  - Título: «Oído: pedí un mozo, bartender o cocinero online» (con
    `title.absolute`, sin el « — Oído» de la plantilla).
  - Descripción: «Oído es una plataforma argentina que conecta locales
    gastronómicos con mozos, bartenders, cocineros, bacheros y baristas.
    Publicás un turno y en minutos elegís a quién sumar.»
  - El resto de las páginas sigue con el título y la descripción del layout.
- `frontend/lib/og.ts`: `OG_COMUN` (nombre del sitio, idioma, tipo e imagen).
  Un `openGraph` de página reemplaza entero el del layout, así que la portada
  lo usa para no perder la imagen; el layout también lo usa.
- `frontend/components/landing/Precios.tsx`: la sección lleva
  `data-nosnippet` (Google la indexa pero no la usa para el recorte) y los
  platos llevan separadores `sr-only`: como texto se leen «Inicial: $9.900
  por mes. Hasta 5 turnos…», no «Inicial$9.900…».
- `frontend/e2e/landing.spec.ts`: prueba nueva con el título, la
  descripción, la tarjeta para compartir, el `data-nosnippet` y el texto
  separado.

**Por qué así:** la descripción dice «conecta» y «elegís a quién sumar»:
Oído es el nexo tecnológico y el comercio elige; se descartó una versión que
decía «plataforma de personal gastronómico… tenés mozos», porque sonaba a que
Oído provee el personal. `data-nosnippet` va en toda la sección y no sólo en
la carta porque la pizarra repite el precio.

**Queda abierto:**
- Pedir de nuevo la indexación de la portada en Search Console después del
  deploy (Julieta).
- Las páginas públicas por sección y por puesto (segundo PR de este pedido),
  que son las que permiten que Google muestre enlaces debajo del resultado.
- «Bachero» aparece en la portada (y ahora en la descripción) pero no es un
  puesto que se pueda publicar: no está en `WorkerSkill`
  (`backend/app/modules/worker/domain/value_objects.py`). Anotado en el
  tablero, etapa 6.
