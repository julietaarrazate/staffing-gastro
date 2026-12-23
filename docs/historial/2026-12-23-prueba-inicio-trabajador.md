# Prueba del Inicio de quien trabaja: medía la pantalla a medio cargar

**Pedido:** Julieta (2026-12-23). Venía anotada del #942: «con "Tu turno de
hoy"…», a 1440, falló una vez por 15 px y pasó 30 de 30 sola.

**Causa:** `abrir()` (`e2e/compu-tarjetas-inicio.spec.ts`) daba la pantalla por
abierta también con el esqueleto del título. Mientras carga, la protagonista
mide 314 px; ya cargada, 329, igual que la tarjeta de al lado. Con la máquina
ocupada, la prueba medía la primera durante la carga y la segunda después.

**La pantalla está bien:** grabada cuadro por cuadro, con el feed, las
postulaciones o el perfil 500 ms tarde y con el procesador 8 veces más lento,
las dos tarjetas miden lo mismo en todos los cuadros.

**Qué cambió, sólo en la prueba:** `abrir()` espera el título de verdad, y las
cajas que se comparan se miden en el mismo instante (`cajasJuntas`). Los límites
son los de antes.

**Comprobado:** con el feed 500 ms tarde, la prueba vieja falla 4 de 4 con los
mismos 15 px, y la de «sin urgentes» también, que tenía el mismo problema sin
haber fallado nunca. Con el arreglo: 39 de 39 lentas y 104 de 104 normales.
