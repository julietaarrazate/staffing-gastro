# Landing: el plano de los dos lados pasa a ser un mapa real con cámara

**Pedido:** de quien abrió la sesión del 2026-12-19 (falta anotar si Abril o Julieta): el plano
de «Necesito personal ⟷ Quiero trabajar» se veía genérico; quería algo como el mapa de un
celular, con el punto de la persona yendo al local (y al revés). Sólo para verlo en una rama.

**Qué cambió:** el dibujo de manzanas se reemplaza por el mapa real de Palermo Soho, en los
grises de «Pase». Al elegir, la cámara se acerca y sigue a quien camina; la persona es un punto
tomate con borde blanco, aro que late y haz de dirección; la ruta va por las calles de verdad
(tomate lo que falta, gris lo caminado) y arriba hay una pastilla con el estado. Al llegar, la
cámara vuelve a abrir. `frontend/components/landing/pase/Plano.tsx` (`Plano` con `foco`,
`acerca` y `cartel`; `PuntoVivo`; `px` en vez de la grilla `en`), `Camino.tsx` y `Turnos.tsx`
(rutas sobre esquinas medidas en la imagen), `datos.ts` (las cuadras de ejemplo bajan a 3–5
para que coincidan con lo que se camina en el mapa), `public/landing/pase/mapa-palermo.webp`.

**Segunda vuelta (mismo día, mismo pedido):** los pines dejan de ser íconos. Quienes se
postulan van con su foto (redonda; quien camina, con borde tomate y el haz de dirección), los
locales con la foto del lugar (cuadrada, con el ícono del local en la esquina), y las dos
listas llevan la misma foto en cada fila (`Foto`, `Retrato` y la variante con foto de
`MarcaPersona`, `MarcaLocal` y `PuntoVivo` en `Plano.tsx`; qué foto va con quién, en `datos.ts`).

**Tercera vuelta (celular):** el bloque medía más que la pantalla y el mapa quedaba cortado.
Hasta `lg` ahora entra entero: sin la cinta de puestos, con menos aire, las opciones como
fichas cortas en una fila (cuatro personas o tres turnos; toda la ficha se toca) y el botón de
alta debajo de la lista. En la compu no cambia. La prueba de 320 px pide ahora que el pago vaya
debajo del puesto, dentro de su ficha.

**Cuarta vuelta (más liviano):** con foto en cada pin, cada local y cada fila quedaba cargado.
Ahora el local es un pin de mapa y nada más (`MarcaLocal`), quienes esperan son pines chicos
con su cara, quien camina es la única foto destacada (más chica que antes) y al llegar aparece
el sello «¡Oído!» sobre el local (`SelloOido`, `.pase-oido` en `globals.css`). La lista de
turnos vuelve a no tener fotos; la de personas conserva la suya.

**Por qué así:** la imagen es la de la landing anterior (`public/landing/mapa-palermo.webp`,
© OpenStreetMap · © CARTO, con el crédito a la vista) pasada a grises; no suma librería ni
pedido a ningún servicio. El mapa crece y se corre en vez de escalarse, para que marcas y
rótulos no cambien de tamaño. Sin minutos ni reloj en la pastilla: la landing no promete
tiempos. No se usó ninguna plantilla del catálogo de motion sites: las que tienen mapa son
atlas o tableros, no un recorrido por calles.

**Queda abierto:** es una prueba. Las fotos son las de `public/landing/` que ya había: sólo tres muestran una cara y ninguna es la fachada de un local, así que para que quede bien hacen falta retratos y fotos de locales de verdad (con permiso de uso). Falta la decisión de quien la pidió, la revisión de otro
agente y mirar el rendimiento en un celular lento (la cámara mueve el mapa en cada cuadro).

## Quinta vuelta: «Camila» pasa a llamarse «Abril»

- La persona de ejemplo «Camila P.» ahora es «Abril P.» (`pase/datos.ts` y la prueba de la landing).
- Retratos con IA: se intentó generarlos y el servicio de imágenes rechazó la credencial de la cuenta (no se cobró nada). Quedan las fotos del banco del repo hasta que se habilite o lleguen fotos propias.
- Pruebas: typecheck y build en verde; subconjunto de Playwright de la landing, 56 de 56.

## Sexta vuelta: retratos inventados con IA

- Las cuatro personas del ejemplo (Lucía, Diego —el barista—, Abril, Julián —con la foto del bachero—) llevan retratos generados con IA por quien pidió la prueba (ChatGPT); no son personas reales. Archivos: `frontend/public/landing/pase/retrato-*.webp` (256 px, recortados a la cara).
- Misma curaduría de color para las cuatro: misma temperatura de piel (menos cálida que el original), misma luz y saturación al 78 %.
- Los puestos siguen siendo moza y mozo: el ejemplo de la comandera pide un mozo.
- Pruebas: typecheck y build en verde; subconjunto de Playwright de la landing, 60 de 60.
- Después: «Abril P.» pasa a «Abril A.» y figura como Bartender, con la foto de la bartender. El «Elegida/Elegido» ya no sale de la última letra del puesto sino de un dato propio (`ella`) en `pase/datos.ts`. Subconjunto de Playwright de la landing, 60 de 60.

## Pasa a producción

- Quien pidió la prueba dio el «sí» en la sesión del 2026-12-19 («mergealo… sí pasa a producción»; lo que haya que pulir va después). Sigue sin anotarse si fue Abril o Julieta.
- Revisión de otro agente antes del merge, dos arreglos: en celular y tablet el botón de cada tarjeta se ocultaba con opacidad y se llevaba el aro de foco (ahora queda transparente y el aro se ve); el sello «¡Oído!» se cortaba contra el borde de arriba al llegar a La Vasca (cerca del borde va debajo del rótulo). También el comentario con la ruta vieja de la imagen.
- Queda para pulir: las cuadras de la ficha corta pueden partirse en dos renglones a 320 px; `posRotulo` conserva la cota del plano anterior; el mapa es una imagen de 1120 px y se ve algo blanda con la cámara cerca.
- Pruebas en la sesión: typecheck, lint (0 errores) y build en verde; Vitest 1474/1474; Playwright de la landing 113/113. Mirado en captura: escritorio claro y oscuro, celular 390 y 320.
