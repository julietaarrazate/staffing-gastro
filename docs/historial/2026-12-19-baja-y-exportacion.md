# Descargar mis datos y eliminar mi cuenta, desde Ajustes

**Pedido:** Julieta (2026-12-19). Que cada persona pueda llevarse una copia de
sus datos y dar de baja su cuenta sola, desde el perfil (ley 25.326: derechos
de acceso y de supresión). Primero no perder ni filtrar datos; después, sumar
funciones.

**Qué cambió:** en Ajustes hay una sección «Tus datos», igual para quien
trabaja y para el comercio.

- **«Descargar mis datos»** baja un archivo JSON, con las claves en español,
  con lo que la cuenta cargó o generó: cuenta y términos aceptados, perfil,
  turnos publicados o tomados, postulaciones, guardados, favoritos, reseñas
  dadas y recibidas, los mensajes de chat que mandó, sus tickets de soporte,
  el estado de la verificación de identidad, avisos, dispositivos con avisos
  (sólo la fecha) y plan. De otras personas trae sólo el nombre que ya se ve
  en la app. No trae claves, links, las fotos del documento ni lo que
  escribió otra persona (el aviso de un mensaje de chat va sin su texto).
  Tres por día por cuenta.
- **«Eliminar mi cuenta»** abre un diálogo que dice qué se borra, qué queda
  sin el nombre y que no se deshace. Pide la contraseña; a una cuenta que
  entra con Google y no tiene contraseña le pide escribir `ELIMINAR`. Si hay
  algo que resolver primero (un turno asignado o en curso, turnos publicados),
  lo dice con el texto del servidor y no pide nada. Al terminar cierra la
  sesión y vuelve a la portada con el aviso «Tu cuenta fue eliminada.»; a la
  dirección original le llega un mail de confirmación.
- No se elimina: una cuenta admin, una suspendida (tiene que escribir a
  soporte: la baja no sirve para esquivar una suspensión), una cuenta
  compartida de prueba (403), ni desde «Ver como» (403).

Lo técnico:

- Rutas en `backend/app/modules/identity/api/account_routes.py`:
  `GET /auth/me/export`, `GET /auth/me/delete` (cómo se confirma y si algo lo
  impide) y `POST /auth/me/delete`. Sin ids en la ruta: siempre la cuenta de
  la sesión. Se pueden usar sin haber aceptado los términos vigentes.
- Casos de uso y puertos en `identity/application/account_data.py`. Cada
  módulo aporta su parte en su `infrastructure/account_data.py` (qué exporta
  y qué borra) y se juntan en `identity/api/account_dependencies.py`. Los
  borradores no hacen commit: la baja es una sola transacción, y si algo
  falla no cambia nada.
- La fila de `users` queda, sin datos: email `baja-<id>@eliminada.invalid`,
  nombre «Cuenta eliminada», sin contraseña, sin fecha de nacimiento ni origen
  del alta, estado `deleted` (ya existía en `UserStatus`, sin uso: no hizo
  falta migración). Se cierran las sesiones (generación, ADR-0041) y los
  WebSocket. El email original queda libre.
- Los perfiles quedan como una fila vacía, no se borran: de esa fila cuelgan
  los turnos, los chats y las reseñas que la otra parte tiene que seguir
  viendo. Se vacían todos sus campos; las fotos, el CV y las imágenes del
  documento van a la cola de borrado del ADR-0021.
- Para la otra parte: el turno, la reseña y el chat siguen, a nombre de
  «Cuenta eliminada»; el perfil público responde 404 y las reseñas recibidas
  de una cuenta eliminada no se listan. Para la administración la cuenta no
  existe (404 al suspender, reactivar, renombrar o «Ver como»).
- Frontend: `components/profile/TusDatos.tsx`, `lib/mis-datos.ts`, la fila
  `peligro` de `FilaSuave`, y la tercera tarjeta de `/profile/settings`.
- Tests: `backend/tests/test_baja_y_exportacion.py`,
  `frontend/lib/mis-datos.test.ts`, `frontend/e2e/baja-y-mis-datos.spec.ts`;
  cuatro respuestas nuevas en el contrato (`baja_*`).

**Por qué así:**

- La fila del usuario y la del perfil se vacían en lugar de borrarse porque
  las claves foráneas borran en cascada: borrar el perfil de un comercio se
  llevaría los turnos que hizo otra persona, con sus reseñas y su chat.
- Lo que frena la baja se vuelve a comprobar dentro de la transacción, con la
  cuenta ya cerrada: mientras se verificaba la contraseña alguien pudo
  asignarle un turno.
- La suscripción: el cobro es un pago suelto por mes, sin débito automático,
  así que no hay nada que cancelar en la pasarela. Se borra la fila del plan;
  los pagos ya hechos quedan como registro.
- No se usó `admin_actions`: la baja la hace la persona, no una admin. Queda
  un log `account.deleted` con el id y nada más.

**Lo que encontró la revisión:** (1) la baja servía para esquivar un pago: un
comercio con turnos finalizados sin marcar como pagados, o con un aviso de «no
cobré» sin resolver, podía eliminarse y dejar la deuda. Ahora eso lo frena
(regla en `shift/domain/baja.py`, consulta en `shift/infrastructure/account_data.py`,
mismo 409 y mismo aviso previo que los otros impedimentos); a quien trabaja no
le cambia nada, porque a él le deben. (2) Se podía marcar como favorita una
cuenta eliminada o suspendida, y seguía en la lista: ahora da el mismo 404 que
un perfil inexistente y no aparece. (3) El diálogo de baja avisa a quien entró
con Google y no tiene contraseña que la cree con «Olvidé mi contraseña». (4) La
descarga del JSON suelta la URL temporal un segundo después del clic, no en el
mismo instante.

**Queda abierto:**

- El texto legal de `/privacidad` y `/terminos` sobre esta función lo suma
  quien coordina (no se tocó acá, ni `LEGAL_TERMS_VERSION`).
- A decidir por Julieta: si los tickets de soporte
  se conservan (hoy quedan, a nombre de «Cuenta eliminada») o se borran; y
  cuánto tiempo se guardan los pagos del plan y las aceptaciones de términos
  de una cuenta eliminada.
- Las cuentas de Google anteriores al 2026-12-16 tienen una contraseña al
  azar que nadie conoce: para eliminarse tienen que pasar antes por
  «¿Olvidaste tu contraseña?».
- Lo que está fuera de la base no se toca: los mails ya enviados (Resend) y
  los registros de errores (Sentry). `admin_actions` y `survey_responses`
  (la encuesta, que no está ligada a una cuenta) tampoco.
