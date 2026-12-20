# Tanda 5 de la recorrida: pantallas del trabajador y del comercio (#922)

**Pedido:** Julieta (2026-12-20), tanda 5 de la recorrida previa a la beta (COM-17, COM-18, TRAB-03, TRAB-07, TRAB-10, TRAB-11, TRAB-12).

**Qué cambió:**
- COM-17: en oscuro las burbujas del chat pasan a tomate (lo propio, letra blanca) y blanco (lo ajeno, letra negra), pedido de Julieta al ver la primera versión (antes las dos eran grises casi iguales al fondo); el chip del turno de la lista de chats usa `--color-surface` (en claro quedaba blanco sobre blanco). `frontend/app/globals.css`.
- COM-18: la caja «Nuevo en Oído» de la ficha del candidato (y de la ficha pública) dice debajo los puestos que hace, o «Todavía sin turnos en Oído». `TarjetaPersonaCompu.tsx` (`puestosDe`, prop `nuevoDetalle`).
- TRAB-03: Perfil del trabajador con un solo lápiz (el del nombre); el otro control pasó a ser un botón con texto «Editar perfil».
- TRAB-07: en la bienvenida, un texto sobre «Continuar» dice qué falta (barrio, puesto, nombre del comercio, dirección). «Dejar para después» sigue.
- TRAB-10: «Cómo llegar» usa la flecha de navegación (`NavigationIcon`); Mozo/a, la bandeja (`BandejaIcon`); Runner, las huellas. `components/icons.tsx`, `lib/skill-style.tsx`.
- TRAB-11: el detalle de un turno sin foto tiene una franja de 148 px en el celular (antes ~290) y sin el círculo del ícono; con foto no cambia. `ShiftDetail.tsx`.
- TRAB-12: los vacíos de Asignados y Postulaciones en Mis turnos tienen el botón «Buscar turnos» (a `/buscar`).

**Por qué así:** el botón de Mis turnos va en tomate porque en ese vacío no hay otra acción. El lápiz del nombre se queda porque el nombre sólo se edita ahí.

**Queda abierto:** compactar el cartel del mail de la bienvenida a una línea (TRAB-07, segunda parte); mostrar el pago dentro de la franja del detalle; el sello «¡Oído!» del detalle (TRAB-11) ya tiene los colores de «Pase» por CSS, sin cambios acá.
