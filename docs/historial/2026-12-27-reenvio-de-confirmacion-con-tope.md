# El reenvío del mail de confirmación tiene tope por día y control de robot (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Lo encontró el repaso de Acceso de ese día (hallazgo X2 de la lista privada).

**Qué cambió:**

- **Tope por cuenta.** «Reenviar mail» mandaba un mail cada 5 minutos por cuenta, todo el día. El
  cupo de mails es de 100 por día para toda la app: con unas pocas cuentas sin confirmar alguien
  podía gastarlo, y ese día nadie más recibía su confirmación ni su «turno aceptado». Ahora cada
  cuenta tiene 5 enlaces de confirmación cada 24 horas, contando el del alta
  (`EMAIL_VERIFICATION_MAX_PER_DAY`, `backend/app/modules/identity/application/services.py`). Es
  el mismo criterio que ya tenía «Recuperar contraseña». Pasado el tope el pedido contesta igual
  y no manda nada.
- **El formulario sin sesión pide el control de robot.** El de `/verificar-email` («El enlace es
  inválido o venció. Pedí uno nuevo con tu email») no pide sesión, y cualquiera con un programa le
  hacía mandar mails a una dirección ajena. Ahora `POST /auth/resend-verification` pide el
  control de Cloudflare, como el ingreso y la recuperación (`frontend/app/verificar-email/page.tsx`,
  `frontend/lib/turnstile.ts`).
- **Desde adentro, con la sesión.** La banda «Confirmá tu email» y el aviso de la bienvenida no
  muestran el control de robot: ahora piden el mail por `POST /auth/me/resend-verification`, que
  lo manda a la dirección de la cuenta que entró y a ninguna otra
  (`frontend/lib/use-reenviar-mail.ts`). Mismos dos frenos por cuenta.
- **A una cuenta de la casa** (invitadas y de prueba, con dirección que no existe) el reenvío no
  le manda nada, igual que la recuperación.
- **Los pedidos de una misma cuenta van en fila.** Dos pedidos en el mismo instante contaban los
  mismos enlaces y pasaban los dos: con una ráfaga, una cuenta sacaba más mails que su tope. Ahora
  cada pedido toma la fila de la cuenta en la base antes de contar y la suelta al guardar su
  enlace (`tomar_turno` y `soltar_turno`, `identity/infrastructure/repositories.py`). El segundo
  espera, vuelve a mirar y ve el enlace recién guardado.
- **«Recuperar contraseña» usa la misma fila.** Contaba sus enlaces igual que el reenvío, así que
  dos pedidos a la vez podían pasar los dos su tope de 5 por día (lo encontró el revisor de este
  arreglo). Cada pedido pasa por el control de robot, así que costaba más aprovecharlo, pero el
  tope tiene que ser un tope. Los dos caminos toman la misma fila, la de la cuenta.
- **Si el pedido con sesión falla, la pantalla lo dice.** Antes cualquier error se mostraba como
  «Lo pedimos». Eso tiene sentido sin sesión (no revelar si la cuenta existe), no adentro: ahora
  dice «No pudimos pedir el mail. Probá de nuevo en un rato» y deja el botón
  (`frontend/lib/use-reenviar-mail.ts`).
- **Se puede pedir con los términos pendientes.** La banda se ve también en las pantallas que el
  freno de términos deja abiertas (soporte, la suscripción), y con el camino nuevo «Reenviar mail»
  daba 403 ahí. Antes el pedido iba sin sesión y no pasaba por el freno. Queda como una excepción
  más de la lista (`get_current_user_allow_pending_terms`), con su prueba.

**Por qué así:**

- **El freno que importa es el de la cuenta.** Quien abusa del reenvío casi siempre creó esas
  cuentas y tiene su sesión, así que el control de robot solo no lo frena; el tope por cuenta sí.
  El control de robot cubre el otro caso: alguien que conoce el mail de una cuenta ajena sin
  confirmar.
- **Dos caminos y no uno con sesión opcional.** Hoy ninguna ruta de acceso trata la sesión como
  opcional («si la trae, mejor»), y sumar ese caso pedía una pieza nueva en el lugar más delicado.
  El camino con sesión además deja lugar para contestar la verdad a quien ya entró («ya salió uno
  hace N minutos»), que hoy no se hace.

**Pruebas:** las del servidor fallaban con el código de antes (`backend/tests/test_email_verification.py`:
el tope, el control de robot sin sesión, el reenvío con sesión y su tope;
`tests/test_reenvio_de_confirmacion_postgres.py` y `tests/test_recuperar_contrasena_postgres.py`:
dos pedidos a la vez, que sólo corren contra Postgres, como en CI;
`tests/test_freno_terminos_excepciones.py`: con los términos pendientes).
En pantalla:
`frontend/lib/turnstile.test.ts`, `components/EmailSinConfirmar.test.tsx`,
`components/acceso/AvisoMail.test.tsx`, `e2e/email-sin-confirmar.spec.ts` y
`e2e/bienvenida-aviso-mail.spec.ts` (el pedido sale con la sesión y sin dirección; si falla, lo
dice, en claro y oscuro). Otro agente lo revisó y pidió los tres últimos puntos de «Qué cambió».

**A saber:**

- **La lista de lo que se puede hacer sin aceptar los términos nuevos sumó una cosa** (pedir de
  nuevo el mail de confirmación). Esa lista la decidió Julieta el 2026-12-11 (ADR-0035, punto 6):
  queda para que Abril o Julieta lo confirmen al aprobar el PR. Sacarla es una línea y su prueba;
  sin ella, quien tiene los términos pendientes tendría que aceptarlos antes de pedir el mail.
- **Mientras se publica, y en una pestaña que quedó abierta de antes,** «Reenviar mail» de la
  banda sigue llamando al camino viejo sin el control de robot: dice «Lo pedimos» y no sale nada
  hasta recargar. Por eso conviene que entre antes de abrir la beta, sin gente adentro.
- **El control de robot en `/verificar-email` no se pudo ver en las pruebas** (corren sin la clave
  de Cloudflare). Usa la misma pieza que `/recuperar`. Probarlo a mano después de publicar: abrir
  un enlace de confirmación ya usado y pedir otro.

**Queda abierto:**

- Con unas 19 cuentas sin confirmar y el tope nuevo todavía se pueden gastar 75 mails en un día.
  Crear cada cuenta pide el control de robot. Si hiciera falta cerrarlo del todo: que los
  reenvíos a mano salgan con menos prioridad que la primera confirmación (cambia ADR-0030).
- El resto del repaso de Acceso (X1 y X3 a X11) sigue en la lista privada.
