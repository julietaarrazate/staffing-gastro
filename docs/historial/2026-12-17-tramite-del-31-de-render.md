# El trámite del 31/12 (Render a Starter) queda escrito paso a paso, y el tope de la base se deja en 5 s

**Pedido:** Abril (2026-12-17): dejar anotado cómo se hace el paso de Render a Starter el 2026-12-31, para que Julieta también lo vea, y decidir qué conviene con el tope de `/health/db` en la beta: sin pagar de más, sin desperdiciar recursos y manteniendo la calidad.

**Qué cambió:** nada en el producto ni en la configuración. `docs/reference/PENDIENTE_OPERATIVO.md` (capacidad del alta): el punto 4 pasa a ser una lista en orden para el 31/12 (tarjeta y «spend limit» de compilaciones en USD 0; plan y borrado de las dos variables del plan Free en un solo paso; PR de `render.yaml`; comprobar `/health` y `/health/db`; mirar el ancho de banda una vez por mes) y dice qué no cambia con Starter. El punto 2 suma la medición de la base. `docs/STATUS.md`: el ítem de capacidad del alta apunta a ese paso a paso.

**Por qué así:** después del merge de #874, `/health/db` dio una vez 503 a los 5,4 s; la sesión propuso subir `HEALTH_DB_TIMEOUT_SECONDS` a 15, y antes de hacerlo midió: con 7 minutos sin pedidos, la base contestó en 1,1 s. El 503 cayó durante el deploy del backend (16:43 a 16:44 UTC), no por la base dormida. Se descartó cambiar la variable (un reinicio y una compilación sin necesidad) y también acortar el intervalo del monitor (cada chequeo despierta a Neon, ADR-0040). Con Starter tampoco cambia: lo que se duerme es Neon, no Render. Hacer juntos el cambio de plan y el borrado de las variables evita un segundo reinicio.

**Queda abierto:** el trámite del 31/12; probar que el mail del monitor de la base llega.
