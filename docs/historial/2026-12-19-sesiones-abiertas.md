# Sesiones abiertas: ver los dispositivos, cerrar las demás y aviso a la admin por un dispositivo nuevo

**Pedido:** Julieta preguntó qué pasa si el perfil de admin está abierto en
varios dispositivos, y aprobó el plan: lista de sesiones con «cerrar las
demás» y mail al entrar desde un dispositivo nuevo.

**Qué cambió:** en Ajustes hay un bloque «Sesiones abiertas» con un renglón
por dispositivo («Chrome en Android»), cuál es este, cuándo se abrió y
cuándo se usó por última vez, y «Cerrar las demás sesiones», que pide
confirmación. Vale para cualquier cuenta; no se muestra a las invitadas ni
mirando una cuenta con «Ver como». Cuando una admin completa los dos pasos
desde un dispositivo que la cuenta no conocía, le llega un mail con el
dispositivo, la hora de Argentina y qué hacer si no fue ella.

- Backend: `refresh_sessions` suma `user_agent` y `started_at` (migración
  `0076_dispositivo_de_cada_sesion.py`). Todo ingreso anota el navegador
  (`IdentityService.note_sign_in`, llamado desde `identity/api/routes.py`) y
  la renovación se lo pasa a la fila nueva junto con la fecha de entrada
  (`_new_refresh_session(after=...)`).
  `identity/domain/device.py` pasa el `User-Agent` a palabras y decide si un
  dispositivo es conocido. Rutas nuevas en `identity/api/session_routes.py`:
  `GET /auth/sessions` y `POST /auth/sessions/revoke-others` (5 por hora por
  cuenta). El mail es `render_new_admin_device_email_html`, con prioridad
  urgente, y sale después de responder (`BackgroundEmailSender`).
  Si quien cierra es admin, queda en el registro de acciones
  (`cerrar_otras_sesiones`).
- Frontend: `components/profile/SesionesAbiertas.tsx`, `lib/sesiones.ts`,
  el bloque en `app/profile/settings/page.tsx` y el verbo nuevo en
  `app/admin/registro/page.tsx`.
- Tests: `backend/tests/test_sesiones_abiertas.py`,
  `frontend/lib/sesiones.test.ts`, `frontend/e2e/sesiones-abiertas.spec.ts`.

**Por qué así:**

- **No había que rediseñar nada.** Cada dispositivo ya tenía su fila viva en
  `refresh_sessions` (la rotación revoca la anterior y crea otra), pero sin
  ningún dato del dispositivo. Alcanzó con dos columnas que la rotación
  hereda. `created_at` de la fila viva ya es «último uso».
- **«Cerrar las demás» cierra la generación entera y abre una sesión nueva
  para quien lo pide**, igual que al activar la verificación en dos pasos
  (ADR-0041). Revocar sólo las filas de las demás dejaba sus tokens de
  acceso sirviendo hasta 15 minutos: para una cuenta admin que sospecha de
  otro dispositivo, eso es justo lo que no puede pasar. La sesión nueva
  conserva el código de los dos pasos que la anterior ya había pasado.
- **No se guarda la IP.** Ni entera ni truncada: la lista se entiende con el
  navegador y el sistema, y es un dato personal menos que cuidar.
- **«Dispositivo nuevo» es navegador + sistema**, comparado contra las
  sesiones de la cuenta (vivas o cerradas) de los últimos 30 días. Sin
  versión, para que una actualización del navegador no dispare un mail. La
  contracara: otro equipo con el mismo navegador y sistema no avisa. Un
  `User-Agent` que no se puede identificar siempre avisa.
- **El aviso es sólo para admin y sólo al completar los dos pasos**, como se
  pidió. El resto de las cuentas tiene la lista y el cierre, sin mail.
- **Las cuentas compartidas quedan afuera** (403): la invitada es una para
  todos los que entran con el PIN, y «cerrar las demás» le cortaría la
  sesión a otras personas.

**Queda abierto:**

- La migración quedó `0076` sobre `0075` (la precarga de vencimientos del
  #910, que entró antes).
- La primera vez que la admin entre después del deploy le va a llegar el
  mail aunque sea su dispositivo de siempre: las sesiones anteriores no
  tienen el navegador anotado hasta que se renuevan.
- No se puede cerrar una sola sesión de la lista, sólo todas las demás.
- El aviso no existe para cuentas que no son admin.

## Revisión y arreglos (misma tarde; pedido: Julieta)

- «Cerrar las demás» exigía sólo el token de acceso: con uno filtrado
  alcanzaba para cerrar todas las sesiones y quedarse con una nueva. Ahora
  hace falta además la cookie de sesión de este navegador; sin ella, 401 y
  no se cierra nada.
- Las cuentas compartidas (invitada, de prueba) ven el aviso sin el botón
  «Reintentar», que nunca iba a funcionar.
- Queda anotado: el aviso de dispositivo nuevo compara navegador y sistema,
  así que se puede esquivar copiando el `User-Agent` de una sesión previa;
  es un aviso, no un control de acceso.
