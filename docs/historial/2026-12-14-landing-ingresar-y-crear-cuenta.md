# La landing: arriba «Ingresar» y «Crear cuenta» (#860)

**Pedido:** Abril, 2026-12-14. Mirando la landing ya sin la pastilla blanca:
«Necesito personal» y «Quiero trabajar» estaban dos veces en la misma
pantalla, arriba y en el inicio. «Dejaría iniciar sesión y crear cuenta, como
hace la mayoría»; quien toca «Necesito personal» o «Quiero trabajar» va a
crear su cuenta porque todavía no tiene una. Al ver que la app dice
«Ingresar», eligió esa palabra también para la landing: «Ingresar está bien».

**Qué cambió:**

- `frontend/components/landing/pase/Encabezado.tsx`: arriba quedan «Ingresar»
  (a `/login`) y «Crear cuenta» (a `/register`, que pregunta primero si
  buscás personal o trabajo). Salen de arriba «Necesito personal» y
  «Quiero trabajar», que siguen en el inicio, en Precios y en el cierre, con
  el rol ya elegido.
- En el celular hay lugar para uno: arriba de todo «Ingresar» y, pasado el
  inicio, «Crear cuenta».
- El menú lleva lo mismo: las cuatro secciones, «Crear cuenta» e
  «Ingresar».
- Sobre la franja tomate «Crear cuenta» va en blanco, como iba el botón de
  esa zona.
- `frontend/e2e/landing.spec.ts` al día.

**Por qué así:**

- **Cada botón, una vez por pantalla.** Arriba va lo que la gente espera
  encontrar ahí; la elección de rol queda en el cuerpo de la página, donde se
  explica cada camino.
- **«Ingresar», la misma palabra que en la app:** la pantalla de acceso y
  la barra de la app ya dicen «Ingresar»; la landing usa la misma.
- **«Crear cuenta» sin rol:** la pantalla de alta ya pregunta quién sos
  cuando la dirección no lo trae (2026-12-12), así que no hay que adivinarlo
  desde el encabezado.

**Queda abierto:**

- Cambia lo que dejó escrito el ADR-0037 sobre «Crear cuenta» (ver su nota).
