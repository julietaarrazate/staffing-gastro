# Registro de acciones de admin y errores sin datos personales

**Pedido:** de quien retomó la revisión previa a la beta el 2026-12-18 (la sesión no dijo si
Abril o Julieta; completar): «seguí con la tanda 9». Es la tanda 9 de esa revisión.

**Qué cambió:**

- **Cada acción de admin queda guardada** en la base: suspender, reactivar, dar por confirmado
  un email, hacer admin, «Ver como», corregir un nombre (con su motivo), cerrar un turno,
  registrar o borrar un compromiso de pago y borrar el contacto de una respuesta de la encuesta. Guarda quién, qué, sobre qué cuenta o turno y
  cuándo. Antes quedaba sólo en los registros del servidor, que no se consultan desde la app ni
  se guardan mucho tiempo. Tabla `admin_actions` (migración 0072);
  `backend/app/modules/admin/infrastructure/`, puerto `AdminActionLog`, y las rutas de
  `admin/api/routes.py`.
- **Pantalla «Registro» en el panel** (`/admin/registro`): la lista, las más nuevas primero.
  `GET /admin/actions`.
- **Al monitoreo de errores (Sentry) ya no viajan el cuerpo del pedido ni las variables
  locales**, que es por donde iban emails, nombres o el texto de un chat cuando algo fallaba.
  `backend/app/core/observability.py`.

Pruebas: `backend/tests/test_registro_de_admin.py` y `frontend/e2e/admin-registro.spec.ts`.

**Por qué así:**

- **La tabla no guarda nombres ni emails,** sólo identificadores; los nombres se resuelven al
  leer. Y no tiene claves foráneas: la fila sobrevive a la baja de cualquiera de las dos
  cuentas (ahí la pantalla dice «una cuenta que ya no existe»).
- **Se anota después de que la acción salió bien,** en la ruta, que es donde está quién la pidió.
- **Si el registro falla, la acción ya hecha no responde error** (queda el aviso en el log): un
  «falló» falso haría que la admin la repita. Las dos excepciones son hacer admin a alguien y
  «Ver como»: ahí no puede haber acción sin rastro, y «Ver como» anota antes de dar el acceso.
- **El motivo de un cambio de nombre dejó de ir a los logs del servidor:** es texto libre y
  puede traer un dato personal. Queda sólo en el registro.
- **Aprobar o rechazar una identidad no se duplica acá:** ya guarda quién revisó y el motivo en
  el propio pedido de verificación.

**Queda afuera:** quitar el rol de admin (hoy una promoción por error se deshace a mano), el
botón en la ficha de la persona para corregir el nombre (la ruta ya existe) y anotar los cambios de leads
y la reapertura de una consulta de soporte.

**Revisión de otro agente:** pidió lo del registro que falla, el borrado del contacto de
encuesta, sacar el motivo de los logs y no repetir filas en «Ver más»; está todo aplicado.
