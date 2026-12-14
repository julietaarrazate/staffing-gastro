# El «oído» de la app: tomate en la versión clara, blanco en la oscura (#859)

**Pedido:** Abril, 2026-12-14, después de pasar la app al «oído» escrito a
mano (#857). Preguntó cómo quedaría en tomate en la versión clara; le mostré
una prueba sobre pantallas reales con tres opciones (tomate sólo sobre la
barra blanca, tomate en toda la versión clara, o como estaba) y eligió
«tomate en toda la versión clara».

**Qué cambió:**

- `frontend/app/globals.css`: `.marca-firma` es tomate (`#b8321c`) en la
  versión clara y blanca en la oscura. Vale igual sobre la franja negra de
  arriba (Inicio, Panel, perfiles, acceso, barra de la compu) y sobre la
  barra blanca flotante del celular.
- `frontend/components/Logo.tsx`: el color ya no depende de dónde está el
  logo; se va la opción `sobreCielo` y los cinco lugares que la pasaban.
- `frontend/e2e/bienvenida-relieve.spec.ts` fija el color en claro y en
  oscuro.

**Por qué así:**

- **Decisión de marca de Abril.** Antes era blanco sobre el negro y tinta
  sobre la barra blanca, en las dos versiones.
- **Una sola regla:** el color sale del modo (claro u oscuro) y no del fondo,
  así el «oído» es el mismo en todas las pantallas de una versión.
- **Contraste:** el tomate sobre el negro da 3,3:1 (pasa el 3:1 de un
  dibujo; un logo además está exento) y sobre el blanco, 5,98:1.

**Queda abierto:**

- En la versión clara, sobre la franja negra, el «oído» en tomate se lee más
  apagado que en blanco y convive con el botón tomate de la pantalla: la
  regla de «un solo tomate por pantalla» (ADR-0039) pasa a contar la marca
  aparte. Si en uso real molesta, la alternativa es tomate sólo sobre la
  barra blanca.
- La landing no cambia: sigue en blanco sobre lo negro y negro sobre el
  papel.
