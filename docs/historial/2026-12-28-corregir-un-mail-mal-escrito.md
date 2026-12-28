# Corregir un mail mal escrito antes de confirmarlo

**Pedido:** Abril (2026-12-28), siguiendo la auditoría antes de la beta: es el X1 de la lista
privada, con el dibujo «hoy / propuesta» que se le mostró el 27/12.

**Qué pasaba:** quien escribía mal su dirección al registrarse (`gmial.com`) creaba la cuenta
igual. El mail de confirmación salía a una dirección que no existe, «Reenviar mail» lo mandaba al
mismo lugar y la app no tenía dónde corregirla. Esa persona no podía postularse ni publicar nunca.

**Qué cambió:**

- **En el registro** (`frontend/app/register/page.tsx`): al salir del campo, si el dominio se
  parece a uno conocido mal escrito, aparece «¿Quisiste decir ana@gmail.com?» con «Corregir»
  (`lib/mail-mal-escrito.ts`, `components/acceso/SugerenciaDeMail.tsx`). Avisa; no frena.
- **Con la cuenta creada y el email sin confirmar:** la dirección de la banda de arriba se toca
  (lleva un lápiz), y la bienvenida y el cartel que frena ofrecen «Corregir la dirección». Sube la
  hoja «Corregí tu email» (`components/CorregirEmail.tsx`): la dirección nueva y la contraseña. Al
  guardar, el mail de confirmación sale a la nueva y la pantalla dice si salió o no.
- **En el servidor:** `POST /auth/me/email`. Pide la contraseña, y la revisa antes de mirar si la
  dirección nueva ya tiene cuenta: con una sesión ajena no se averigua qué direcciones están
  registradas. No corrige una cuenta ya confirmada, de administración, compartida o de Google.
- **Los enlaces viejos dejan de servir:** cada enlace de confirmación lleva la «versión» de la
  dirección para la que salió (`users.email_version` y `email_verification_tokens.email_version`,
  migración 0090). Corregir sube la versión; confirmar escribe sólo si la versión es la del enlace.
  Así, un enlace que llegó a la dirección equivocada (que puede ser de otra persona) no confirma la
  cuenta con la dirección nueva, tampoco si los dos pedidos llegan a la vez.
- **También los de «recuperar contraseña»** (lo encontró la revisión, antes de subir): ese enlace
  sale a la dirección de la cuenta y, al usarse, cambia la contraseña, cierra las sesiones y deja
  el email confirmado. Uno que hubiera salido a la dirección mal escrita le daba la cuenta a quien
  lo recibiera, después de la corrección. Ahora lleva la misma versión
  (`password_reset_tokens.email_version`, en la misma migración): no sirve si la dirección cambió,
  y la escritura de la contraseña nueva lleva la versión leída, así que tampoco pasa si los dos
  pedidos llegan a la vez.
- **Lo que pidió la segunda vuelta de la revisión:** el enlace de recuperación que salió a la
  dirección vieja ya no cuenta para la espera de 5 minutos ni para el tope del día de la dirección
  nueva (quien corregía y pedía la recuperación recibía un «listo» y ningún mail); entrar con
  Google con la dirección vieja justo mientras la dueña corrige no se queda con la cuenta (la
  escritura que la toma también lleva la versión leída, y el ingreso se corta); y al corregir se
  borran los rechazos del proveedor, que eran de la dirección anterior, para que el reintento
  automático vuelva a probar la buena si el mail no salió.
- **Límite conocido:** dos correcciones de la misma cuenta que lleguen a la vez podrían pasar por
  uno el tope de 5 enlaces por día (el turno se suelta antes de guardar el enlace nuevo). Las
  correcciones tienen además su propio tope de 3 por día. Y como el tope de recuperación cuenta por
  dirección, una cuenta sin confirmar que va y vuelve entre dos direcciones puede mandarle a una
  misma casilla más de 5 mails de recuperación en el día (lo acotan las 3 correcciones por día y
  los 5 minutos entre mails).
- **Con los términos pendientes también se puede corregir:** la banda se ve en esas pantallas, igual
  que «Reenviar mail» (`test_freno_terminos_excepciones.py`).
- **Lo que se dijo del pedido anterior se borra al corregir:** si antes había tocado «Reenviar
  mail», «Lo pedimos…» hablaba de la dirección vieja y tapaba el resultado de la corrección; ahora
  se va y el botón vuelve, para pedirlo a la nueva.
- **Topes:** 3 correcciones por día por cuenta, 10 intentos por hora y los 5 enlaces por día que ya
  había. No espera los 5 minutos del reenvío: quien corrige necesita el mail ahora.

**Lo que no cambia:** con el email confirmado la dirección no se cambia desde la app (sigue siendo
por hola@oido.com.ar). Los recordatorios de los 3 y 7 días siguen contando desde el primer mail.

**Pruebas:** `backend/tests/test_corregir_email.py` (32), `frontend/components/CorregirEmail.test.tsx`,
`frontend/lib/mail-mal-escrito.test.ts`, casos nuevos en `EmailSinConfirmar.test.tsx` y
`AvisoMail.test.tsx`, y `frontend/e2e/corregir-email.spec.ts` (claro y oscuro).
