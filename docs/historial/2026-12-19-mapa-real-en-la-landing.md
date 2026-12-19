# Landing: el plano de los dos lados pasa a ser un mapa real con cámara (prueba, sin mergear)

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

**Por qué así:** la imagen es la de la landing anterior (`public/landing/mapa-palermo.webp`,
© OpenStreetMap · © CARTO, con el crédito a la vista) pasada a grises; no suma librería ni
pedido a ningún servicio. El mapa crece y se corre en vez de escalarse, para que marcas y
rótulos no cambien de tamaño. Sin minutos ni reloj en la pastilla: la landing no promete
tiempos. No se usó ninguna plantilla del catálogo de motion sites: las que tienen mapa son
atlas o tableros, no un recorrido por calles.

**Queda abierto:** es una prueba. Falta la decisión de quien la pidió, la revisión de otro
agente y mirar el rendimiento en un celular lento (la cámara mueve el mapa en cada cuadro).
