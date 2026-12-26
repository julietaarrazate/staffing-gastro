# Fase 2 de la auditoría: servidor y datos (primera parte)

**Pedido:** Julieta, al retomar la auditoría antes de la beta («fase 2, servidor y datos»;
el 26/12, «continuá también con lo demás»). Las evaluaciones de cada punto ya estaban en
su página privada. El tope de un evento lo decidió ella (25, ver abajo); el de pedidos de
recuperación se tomó con la recomendación anotada, porque lo delegó en quien coordina, y
se le contó en el momento. Los dos son una constante.

**Qué cambió, para quien usa la app:**

- **La invitación de un comercio suspendido** ya no se ve ni se puede aceptar. Antes
  seguía «vigente», aceptarla dejaba a la persona confirmada en un turno oculto y el
  detalle de ese turno le daba «no encontrado». Si la cuenta se reactiva, la invitación
  vuelve (ADR-0024, actualización del 26/12).
- **«Olvidé mi contraseña»** pide el mismo control de robot que entrar y registrarse,
  manda como mucho 5 mails por cuenta cada 24 horas y no le manda nada a las cuentas de la
  casa (`@oido.beta`). Sin esto, unas pocas cuentas alcanzaban para gastar los 95 mails
  urgentes del día, y ese día nadie más confirmaba su cuenta ni cambiaba su clave. Si el
  control no pasa, la pantalla lo dice y deja reintentar (antes cualquier error mostraba
  «te enviamos un enlace»).
- **Restablecer la contraseña deja el mail confirmado.** Quien usó el enlace demostró que
  la casilla es suya; antes seguía viendo «confirmá tu email». La bienvenida sale una vez.
- **Un evento se publica entero o no se publica.** Antes cada puesto se guardaba por
  separado: si algo fallaba a mitad quedaban los primeros y al reintentar se repetían en
  otro evento (de 5 puestos quedaban 8). Ahora se guardan en una sola escritura. Y un
  evento tiene **hasta 25 puestos en total**, y hasta 25 por rol (entraban 1.000 en un
  pedido: 50 por rol, 20 roles). El formulario lo dice y apaga el botón.
- **El asistente no deja a los demás sin base.** Cada pedido a la IA retenía una de las 11
  conexiones mientras esperaba a Google (hasta un minuto con reintentos). Ahora la suelta
  antes de llamar, en las cuatro rutas que usan IA, y hay un tope de 6 pedidos a la IA en
  curso a la vez; el que no consigue lugar en 5 segundos recibe «probá de nuevo».
- **Un pedido al servidor pesa como mucho 256 KB.** El más grande legítimo ronda los
  20 KB (las fotos van directo a Cloudinary). Cuenta lo que llega, no lo que declara.
- **Un número enorme ya no da error interno:** el salto de página de los listados (tope
  de un millón) y la «capacidad» del local (tope de 100.000) contestan «revisá los datos».

**Por qué 25 puestos por evento.** La recomendación anotada era 100; Julieta lo vio
demasiado para una sola publicación y pidió 25, con la condición de que el número tuviera
respaldo. Lo que se miró:

- Las otras apps del rubro no publican un máximo por publicación: arman el evento con
  varios puestos y dejan sumar después. Indeed Flex recomienda pedir el mínimo que se
  necesita y agregar más cerca de la fecha
  ([fuente](https://indeedflex.com/faq/what-if-i-dont-know-how-many-workers-i-need-when-creating-a-shifts/));
  en Qwick, los turnos que se agregan quedan atados al mismo evento
  ([fuente](https://www.qwick.com/blog/qwick-events-feature/)). No hay un número para
  copiar: sale de lo nuestro.
- Un comercio puede publicar 40 puestos por hora y 120 por día (topes contra el abuso de
  la revisión previa a la beta). Con 25, un evento solo nunca pasa el tope de la hora; con
  100 lo pasaba dos veces y media.
- Cada puesto es un turno con sus postulantes, su chat y su llegada: 25 se siguen desde
  el Panel; 100 a la vez, no.
- En la beta se entra por tandas de invitados: un evento más grande que la gente que hay
  no se cubre, y lo primero que ve ese comercio es un turno sin cubrir.

Quien necesita más publica una segunda tanda (otro evento con el resto). La regla del
18/12, «uno grande entra entero», sigue igual: la segunda tanda entra aunque pase los 40
de la hora. El número se revisa con los eventos reales de la beta.

**Lo técnico, por capa:**

- Dominio y aplicación: `shift/application/invitaciones.py` (`mis_invitaciones`,
  `aceptar_invitacion`); `identity/application/services.py` (`request_password_reset`,
  `reset_password`, `PASSWORD_RESET_MAX_PER_DAY`); `shift/application/services.py`
  (`create_event`: arma los puestos en memoria, ya publicados, y consulta el plan una vez);
  `MAX_PUESTOS_POR_EVENTO` en `shift/api/schemas.py` y su espejo en `frontend/lib/limites.ts`.
- Puertos y adaptadores: `PasswordResetTokenRepository.list_latest_for_user`,
  `ShiftRepository.add_many`, `CompanyProfileRepository.record_published_shift(count)`.
- Núcleo: `core/body_limit.py` (antes que CORS, para que el 413 salga con sus
  encabezados), `core/paginacion.py` (`OffsetDep`, que reemplaza la copia que tenía cada
  módulo), `core/soltar_conexion.py` (`SoltarConexionDep`), `core/gemini.py`
  (`_turno_de_ia`).
- API: `/auth/forgot-password` con `require_turnstile`; `EventInput._tope_de_puestos`.
- Web: `app/recuperar/page.tsx` (widget de Turnstile y el aviso), `lib/turnstile.ts`,
  `app/shifts/new-event/page.tsx`, `lib/limites.ts`, `lib/api.ts`.
- Sin cambios en la base.

**Para tener en cuenta al pasar a producción.** La web y el servidor se publican por
separado. Si alguien tiene abierta la pantalla «Recuperar contraseña» de antes cuando el
servidor nuevo ya pide el control de robot, su pedido no pasa y esa pantalla vieja le
dice igual «te enviamos un enlace». Dura hasta que recargue; la web suele quedar publicada
antes que el servidor.

**Cómo se probó:** cada arreglo tiene su prueba y las 22 del servidor fallan con el
código de antes (la del orden de los puestos, sin su arreglo) (`tests/test_invitaciones.py`, `test_password_reset.py`,
`test_topes_del_servidor.py`, `test_evento_todo_o_nada.py`,
`test_ia_no_retiene_la_base.py`). En la web: `lib/turnstile.test.ts`,
`e2e/limite-de-intentos.spec.ts` y `e2e/evento-con-zona.spec.ts`.

**Lo que encontró la revisión** (otro agente, intentando romperlo; aprobó sin bloqueantes):

- Hecho: tres comentarios que quedaban diciendo lo de antes (el formulario de evento, la
  configuración de la web y la dependencia del control de robot).
- Hecho: al guardarse juntos, los puestos de un evento compartían la hora de alta y el
  listado de turnos abiertos, que ordena por esa hora, los devolvía en el orden que
  quisiera la base. Cada puesto lleva la suya, un instante después del anterior
  (`add_many`), con su prueba.
- **Para la fase 4 (textos legales):** `/privacidad` dice que el control de robot de
  Cloudflare corre «al entrar o registrarte»; ahora corre también al recuperar la
  contraseña. Cambiar ese texto obliga a subir la versión de los términos, así que va con
  los demás textos, en una sola versión.
- Queda sabido, sin arreglar:
  - El tope de pedidos a la IA a la vez es de toda la app. Si Google está lento, una sola
    cuenta puede ocupar los 6 lugares, y a quien no consigue lugar se le descuenta igual
    la consulta de su cupo (como ya pasaba cuando Google no contestaba). Es mucho menos
    que antes, cuando esa cuenta dejaba a toda la app sin base. Mejora posible: un tope
    de pedidos en curso por cuenta.
  - Con el tope de 5 pedidos de recuperación por día, alguien que conoce el mail de otra
    persona y pide 5 veces la deja un día sin poder recibir el enlace (no le da acceso a
    la cuenta, y la persona puede escribir a Soporte). Es el costo de cuidar los 95 mails
    urgentes del día; si molesta, se achica la ventana.
  - El contador de turnos publicados del comercio se anota después de guardar el evento:
    si justo ahí falla la base, la respuesta es un error con el evento ya creado. La
    ventana es de una sola escritura; antes era de dos por puesto.

**Cómo llegó a `main`.** Junto con «Publicar turno», en el PR #967, para que las pruebas
de GitHub corrieran una sola vez (quedaban pocos minutos del mes; decisión delegada por
Julieta el 2026-12-26). El PR #968, donde se armó, se cerró sin mergear. Ahí el control de
secretos (GitGuardian) había marcado dos contraseñas inventadas de las pruebas nuevas
(incidentes 44323700 y 44323699): no eran claves de nada, las pruebas pasaron a usar la
contraseña de prueba compartida y quedan para marcar como falso positivo en el panel
(`docs/STATUS.md` → «Qué sigue»).

**Queda de la fase 2, para otra tanda** (evaluado en la página privada, sección 3):
postularse a un turno que ya empezó, el chat cerrado, que el borrado de DNI no enviados
corra solo, los registros en formato JSON y la versión en Sentry (piden una variable en
Render: no se toca `render.yaml`, que puede devolver el servicio al plan gratis), la
dirección local en las pruebas de pantalla, y las dos que se hacen con el pase a Starter
(reinicios y conexiones a la base).
