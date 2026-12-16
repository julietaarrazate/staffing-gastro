# Landing a prueba: la tira de puestos queda quieta y el texto sobre negro va en blanco pleno

**Pedido:** Abril: una página que mide «slop» de IA le marcó dos cosas de la landing (la cinta de puestos que se mueve sola y texto gris sobre fondo oscuro) y quiere ver en una rama de prueba cómo queda con esos cambios. **Es una prueba: no va a producción hasta que la vea y diga que sí.**

**Qué cambió:**

- **La tira de puestos** («mozo / bartender / bachero…», `Cinta` en `Plano.tsx`) ya no se desplaza: queda quieta, como un rótulo de fondo. Se fue la animación `pase-cinta` de `globals.css` y la copia duplicada que hacía el bucle. La clase `pase-cinta` queda sólo como nombre de la pieza.
- **Texto de lectura sobre negro:** lo que estaba en blanco al 75–90 % pasa a blanco pleno: la bajada y el aviso del inicio, el aviso del cierre, el título de la tarjeta negra de precios, los datos de la fila elegida en las dos listas y los enlaces del menú.

**Lo que se midió** (landing renderizada, 390, 1280 y 1920 px de ancho): sobre el negro liso todo el texto de lectura ya daba 7:1 o más; sobre la foto del inicio, con el blanco pleno, el peor píxel detrás de la bajada da 8,5:1 en el celular y más de 11:1 en escritorio. La foto no se oscureció.

**Queda abierto:** el medidor ve la página sin desplazarse, así que casi todo lo que hay debajo del inicio (que aparece al llegar) no le cuenta; por eso informa «70 % del texto sobre fondo oscuro», cuando la landing es mayormente papel claro. Si se quiere mejorar ese número habría que revisar las apariciones al desplazar, que es otra decisión.
