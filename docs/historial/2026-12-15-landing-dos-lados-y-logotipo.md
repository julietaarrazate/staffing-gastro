# La landing a prueba: los dos lados con interruptor, el logotipo nuevo y el pie en tomate (#866, en borrador)

**Pedido:** Abril, con las correcciones del diseñador (Juani Obregón) sobre la
landing «Pase»: diferenciar bien los dos botones, juntar «qué hace» Oído para
el local y para quien trabaja en un solo módulo con un interruptor arriba,
animar también el lado de quien trabaja, un ícono para el local y otro para la
persona, el botón de alta en el lado de los locales, el logotipo nuevo y el
cierre con el «oido» gigante y su pin. **Es una prueba: no va a producción
hasta que Abril la vea y diga que sí.**

**Qué cambió:**

- **Los dos lados** (`frontend/components/landing/pase/DosLados.tsx`): donde
  antes había dos secciones seguidas y desparejas (el plano animado para el
  local y una lista quieta para quien trabaja) ahora hay un módulo con el
  interruptor «Necesito personal ⟷ Quiero trabajar». Al cambiarlo cambian el
  fondo (papel o tomate) y lo que se ve. Los dos lados salen en el HTML, uno
  debajo del otro, para quien no tiene JavaScript y para los buscadores; con
  JavaScript ocupan el mismo lugar. `/#como` y `/#trabajar` siguen andando y
  abren cada una su lado, también desde el menú (`Encabezado.tsx` avisa con
  `PEDIR_LADO`).
- **El lado de quien trabaja, animado** (`Turnos.tsx`): el mismo plano, con
  vos en tu esquina y tres locales con un turno; te postulás, el local te
  elige, decís «¡Oído!» y vas caminando mientras bajan las cuadras. Se sacó
  la cinta de puestos que pasaba de costado.
- **El plano compartido** (`Plano.tsx`): la grilla, el dibujo, la caminata
  (`useCaminata`) y las dos marcas, iguales en los dos lados: el local,
  cuadrado (`MarcaLocal`), y la persona, redonda (`MarcaPersona`). `Camino.tsx`
  quedó con lo propio del lado del local, y ahora tiene su «Necesito
  personal» siempre a la vista.
- **Los botones** (`Botones.tsx`, estilos `.pase-contorno` y
  `.pase-flecha-llama` en `globals.css`): «Necesito personal» lleno en tomate
  y «Quiero trabajar» en contorno, iguales en toda la página; el contorno se
  llena al pasar el cursor y la flecha del lleno llama cada tanto.
- **El logotipo** (`Isotipo.tsx`): el «oido» geométrico con el pin que mandó
  el diseñador, en vector; los originales quedaron en
  `docs/design-system/marca/logotipo-2026-12/`. Va en el encabezado, arriba
  del título del inicio (en tomate) y en el pie. Como las pantallas de acceso
  usan la misma pieza, también lo muestran.
- **El pie** (`Pie.tsx`): sobre el tomate, con el texto y las redes en negro
  y el «oido» gigante asomando desde abajo.
- Pruebas: `frontend/e2e/landing.spec.ts` (el interruptor, `/#trabajar`, los
  dos lados sin JavaScript, las marcas del plano).

**Por qué así:** los dos lados comparten plano, íconos y relato para que se
lean como una sola cosa con dos entradas, que es lo que pidió el diseñador
(«misma codificación visual», «dos jerarquías diferentes» era el problema).
La fuente del logotipo (Gotham) es paga: no se agregó; el logotipo va en
trazos y no la necesita.

**Queda abierto:** que Abril y el diseñador lo vean en la vista previa. Si
queda, falta decidir si el logotipo nuevo reemplaza al escrito a mano en el
resto (la app, los mails, los íconos, la miniatura al compartir) y pasar en
limpio ADR-0037 y `docs/design-system/marca-hoy.md`.

## Un solo logotipo al entrar (mismo día)

Pedido: Abril, mirando la vista previa en el celular: arriba se veían dos logotipos juntos (el blanco de la barra y el grande en tomate) y tenía que quedar uno.

- Queda el grande del inicio. El de la barra se guarda mientras ese se ve y aparece con un fundido cuando sale de pantalla (`Encabezado.tsx` mira `[data-pase-logo]`, que marca `Inicio.tsx`); con el menú abierto se muestra siempre.
- El grande dejó de ser de adorno: mientras está solo, es el que le dice el nombre al lector de pantalla.
- Prueba ajustada en `e2e/landing.spec.ts` (39 en verde en la sesión); mirado a 390 y 1440 px, arriba y bajado.

## Sin hueco antes de «Precios» y vuelve la cinta (mismo día)

Pedido: Abril, mirando la vista previa en el celular: del lado del local quedaba un espacio vacío antes de «Precios», y preguntó por la cinta de puestos de la sección tomate original.

- El hueco: los dos lados comparten lugar y el bloque tomaba el alto del más largo. Ahora `DosLados.tsx` le da al bloque el alto del lado que se ve (lo mide con `ResizeObserver`) y lo acomoda con una transición al cambiar. El sobrante se recorta con `overflow-clip`, no `hidden`: con `hidden` un ancla podía desplazar el bloque por dentro.
- La cinta de puestos vuelve arriba del lado «Quiero trabajar» (`Turnos.tsx`, `.pase-cinta` en `globals.css`). Como es muy ancha, la columna del bloque va con `minmax(0,1fr)` para que no lo ensanche.
- Prueba nueva en `e2e/landing.spec.ts` (sin hueco en ninguno de los dos lados); 40 en verde en la sesión. Mirado a 390 y 1440 px.

## El ícono de la app con el logotipo nuevo (mismo día)

Pedido: Abril, después de ver el logotipo nuevo sobre tomate en blanco y en negro: el ícono del celular, en blanco. A prueba, en la misma rama.

- `scripts/build-icono-app.py` arma los cinco íconos (`icon-192`, `icon-512`, `icon-maskable-512`, `apple-icon`, `favicon.ico`) con el logotipo del diseñador en blanco sobre el mismo tomate `#b8321c`. La forma sale de `assets/og/logotipo-2026-12.png` (su `positivo.svg` pasado a PNG sin el recorte de abajo). La miniatura al compartir y los mails siguen con la palabra manuscrita: el script los vuelve a escribir idénticos.
- `ICONO_V` pasa a `?v=2026-12-15` para que los navegadores pidan el ícono nuevo.
- A 16 px (la pestaña) la palabra entera queda borrosa; avisado a Abril, sin resolver.

## La pastilla en lugar del interruptor, y la cinta en los dos lados (mismo día)

Pedido: Abril, comparando con el selector «Lista | Mapa» de otra app: probar una pastilla de dos mitades, y que la cinta de puestos pase también del lado del local para que los dos mapas se parezcan.

- `DosLados.tsx`: el interruptor pasa a ser una pastilla con «Necesito personal» y «Quiero trabajar» adentro (`[data-pase-pastilla]`, dos botones con `aria-pressed`); la elegida va rellena, tomate sobre el papel y blanca sobre el tomate, y el relleno se desliza. En el celular las palabras ya no se parten en dos renglones.
- La cinta pasa a ser una pieza (`Cinta` en `Plano.tsx`) que usan los dos lados: gris sobre el papel, oscura sobre el tomate.
- Pruebas de `e2e/landing.spec.ts` ajustadas (40 en verde en la sesión); mirado a 390 y 1440 px en los dos lados.

## El pie como la referencia del diseñador (mismo día)

Pedido: Abril, con la referencia de Juani a la vista: el «oído» gigante no se ve entero, es un detalle que asoma desde abajo, y tenía que ir más abajo.

- `Pie.tsx`: el gigante va de borde a borde y cortado más abajo (asoman el pin, el palo de la «d» y el arco de las letras); arriba, el logotipo chico, la frase, «© 2026 Oído · Todos los derechos reservados.» y las redes, en letra más chica. En el celular las seis páginas van en dos columnas parejas y lo legal en un renglón más chico.
- 40 pruebas de la landing en verde en la sesión; mirado a 390 y 1440 px.

## Las páginas públicas pasan del pie al menú (mismo día)

Pedido: Abril: en el pie se veían poco estéticas; probar a tenerlas en el menú desplegable, siempre que Google las siga encontrando (la idea de Julieta del 2026-12-13, con la que está de acuerdo; dice que las dos están al tanto).

- `Encabezado.tsx`: debajo de las cuatro secciones, un grupo más chico «Más sobre Oído» (`nav` «Sobre Oído») con las seis páginas de `PAGINAS_FIJAS`. Son links de verdad y están en el HTML aunque el menú esté cerrado: es lo que lee un buscador. Las secciones quedan en su propio `nav` «Secciones».
- `Pie.tsx`: sin esas seis; quedan «Compartir», «Términos y condiciones» y «Privacidad».
- **Para mirar antes de producción (Julieta):** tres nombres se repiten en el menú con destinos distintos («Cómo funciona», «Para trabajar» y «Precios» son una sección de la portada arriba y una página abajo). Y el PR 865 toca estas mismas páginas.
- Pruebas: `e2e/landing.spec.ts` y `e2e/paginas-publicas.spec.ts` ajustadas (73 en verde en la sesión; la de páginas públicas comprueba que los links estén con el menú cerrado). Mirado a 390 y 1440 px.

## El menú sin nombres repetidos (mismo día)

Pedido: Abril: unificar los nombres que se repetían en el menú, sin que las páginas pierdan su lugar en Google.

- `Encabezado.tsx`: «Más sobre Oído» muestra sólo las páginas que no se llaman igual que una sección (Para locales, Puestos, Buenos Aires). Resuelve el punto «para mirar» de la entrada anterior.
- Las otras tres se enlazan desde su sección con un link discreto (`LeerMas` en `Botones.tsx`): «Cómo funciona, paso a paso» en `Camino.tsx`, «Más sobre trabajar con Oído» en `Turnos.tsx` y «Ver más sobre precios» en `Precios.tsx`. Los textos los propuso la sesión; Julieta puede querer otros.
- Las seis páginas siguen enlazadas desde la portada sin abrir nada; `e2e/paginas-publicas.spec.ts` lo comprueba. 86 pruebas en verde en la sesión (landing, páginas públicas y SEO); mirado a 390 px.

## Al final tampoco hay dos logotipos (mismo día)

Pedido: Abril: al llegar al pie, el logotipo de la barra tiene que irse como al inicio, para que queden sólo el blanco y el gigante, como en la referencia del diseñador.

- `Pie.tsx` marca su logotipo blanco con `data-pase-logo` y `Encabezado.tsx` guarda el suyo mientras cualquiera de los marcados esté a la vista (el grande del inicio o el del pie).
- Prueba ampliada en `e2e/landing.spec.ts` (40 en verde en la sesión); mirado a 390 px.

## El menú lleva a las seis páginas públicas (mismo día)

Pedido: Abril: la portada es corta y no hace falta un menú para recorrerla; mejor que el menú muestre las páginas explicativas, que además son las que encuentra Google.

- `Encabezado.tsx`: el menú es una sola lista (`nav` «Sobre Oído») con las seis páginas de `PAGINAS_FIJAS`; se fueron los cuatro saltos a secciones, la solapa activa y el título «Más sobre Oído». Las secciones conservan sus `id` (`/#trabajar`, `/#precios`) para los links de afuera.
- Se sacaron los tres links de sección (`LeerMas`, que ya no existe): con las seis en el menú quedaban repetidos.
- Pruebas ajustadas en `e2e/landing.spec.ts` y `e2e/paginas-publicas.spec.ts` (los seis links están en el HTML con el menú cerrado).

## El logotipo nuevo en toda la app (mismo día)

Pedido: Abril: en las páginas públicas seguía el «oído» escrito a mano; cambiarlo en toda la app.

- `components/Logo.tsx`: `Logo` y `LogoGlyph` (de 24 px para arriba) usan la silueta del logotipo del diseñador, `public/logo-oido.svg` (los mismos trazos que `landing/pase/Isotipo.tsx`). Cambia en las páginas públicas, el acceso, los avisos de página, los vacíos, el cargador y la barra de adentro; los colores no cambian (tomate en claro, blanco en oscuro).
- **Sigue con lo anterior:** los mails y la miniatura para compartir (isotipo escrito a mano), `/historia`, y la «o» con cinta de menos de 24 px y del ícono chico (`LogoMark`), hasta que el diseñador mande un símbolo.
- Mirado en claro y oscuro a 390 y 1440 px (página pública, ingreso, aviso de página no encontrada).
- La primera corrida completa en GitHub falló en `e2e/header-tablet.spec.ts`: dibujado a 1,15 veces el alto, el logotipo (más apaisado que el escrito a mano) hacía desbordar 5 px la barra del comercio a 768 px. Ahora va al alto pedido, sin agrandar.
