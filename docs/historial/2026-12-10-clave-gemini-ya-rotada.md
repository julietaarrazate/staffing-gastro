# La clave de Gemini ya estaba rotada

**Pedido:** al ir a rotar la clave de Gemini, Julieta sospechó que ya lo
había hecho y pidió comprobarlo antes de crear otra.

**Qué cambió:** sólo documentación. El ítem queda marcado como hecho en
[`planning/BETA_TABLERO.md`](../planning/BETA_TABLERO.md) («El día que abre»)
y sale de [`STATUS.md`](../STATUS.md) (revisión de seguridad del 2026-10-20 y
«Pendiente de Julieta»).

**Qué se encontró:**

- La clave expuesta es del 2026-10-20 o anterior
  ([`2026-10-20-revision-seguridad-clave-gemini.md`](./2026-10-20-revision-seguridad-clave-gemini.md)).
- En AI Studio, el proyecto `staffya` tiene una sola clave, creada el
  2026-10-22. No hay ninguna anterior en esa cuenta.
- En Render, los únicos despliegues hechos a mano entre el 20 y el 23/10 son
  dos de Julieta el 22/10 (12:25 y 16:35 de Argentina).
- El uso de esa clave en los últimos 28 días son 5 pedidos (18, 19, 20 y
  27/11), todos bien. El del 20/11 coincide en hora con el evento de
  producción `STAFFYA-BACKEND-P` de Sentry: el backend de Render usa la clave
  del 22/10.

**Por qué así:** la lista de claves y el uso salen del informe de Claude in
Chrome que pasó Julieta; los despliegues de Render y el evento de Sentry se
miraron desde la sesión con los conectores. El valor de la clave cargada en
Render no se ve desde ningún panel; la conclusión sale de que coincidan el
uso de AI Studio y el evento de producción. No se creó ninguna clave ni se
tocó Render.

**Queda abierto:** nada de este ítem. Sin pedidos desde el 27/11 porque casi
nadie usa todavía «Describí el turno».
