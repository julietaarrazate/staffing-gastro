# Landing: el texto de lectura sobre negro va en blanco pleno

**Pedido:** Abril: una página que mide «slop» de IA le marcó dos cosas de la landing (la cinta de puestos que se mueve sola y texto gris sobre fondo oscuro). Se probaron las dos en una rama; Abril vio la prueba y decidió dejar sólo el texto en blanco y mergearlo.

**Qué cambió:** lo que estaba en blanco al 75–90 % sobre negro pasa a blanco pleno: la bajada y el aviso del inicio, el aviso del cierre, el título de la tarjeta negra de precios, los datos de la fila elegida en las dos listas y los enlaces del menú.

**Lo que se midió** (landing renderizada, 390, 1280 y 1920 px de ancho): sobre la foto del inicio, con el blanco pleno, el peor píxel detrás de la bajada da 8,5:1 en el celular y más de 11:1 en escritorio. La foto no se oscureció.

**Lo que se probó y no quedó:** dejar quieta la cinta de puestos («mozo / bartender / bachero…»). No es un carrusel de logos de relleno: son los puestos reales, en la tiza de la marca, puesta a propósito en los dos lados; quieta parecía una palabra cortada. Sigue moviéndose, y con «reducir movimiento» ya quedaba quieta.

**Para tener en cuenta:** ese medidor mira la página sin desplazarse, así que lo que aparece al llegar con el scroll no le cuenta; por eso informa «70 % del texto sobre fondo oscuro», cuando la landing es mayormente papel claro.

**De paso, para poder mergear:** el mismo día salió un aviso de seguridad crítico de `vite` (GHSA-p4f5-76q4-ffq7, el servidor de desarrollo; lo usa Vitest, no va a producción) y uno moderado de `semver`, que dejaban Security en rojo en cualquier PR. `npm audit fix` los subió en `package-lock.json` (vite 8.3.5 → 8.4.4, semver 7.8.6 y 6.3.2); `package.json` no cambió.

**Arreglo que entró acá (lo vio Abril en su celular):** el botón de contorno («Quiero trabajar») quedaba blanco y sin letra después de tocarlo. En pantallas táctiles el `:hover` queda pegado tras el toque y Tailwind no aplica ahí `hover:text-*`: el relleno blanco entraba y la letra seguía blanca. En `globals.css` el `:hover` de `.pase-contorno` ahora rige sólo donde hay cursor (`@media (hover: hover)`), y al apretar (`:active`) el relleno y el color de la letra cambian juntos. Medido: en un celular emulado el botón queda transparente con letra blanca; en escritorio, se llena y la letra pasa a negro como antes.

**El pin del pie rebota contra la «i» (Abril, mismo día):** rebotaba en el aire, a la altura donde descansa. Ahora al caer y al saltar baja el hueco que lo separa de la letra (13,5 % de su alto, medido sobre el dibujo), se aplasta contra la «i» y al final vuelve a flotar en su lugar, como en el logotipo. Sólo cambian los `@keyframes` `pase-pin-cae` y `pase-pin-salta`.
