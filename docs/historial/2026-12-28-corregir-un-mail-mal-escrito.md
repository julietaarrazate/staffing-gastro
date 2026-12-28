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
- **Topes:** 3 correcciones por día por cuenta, 10 intentos por hora y los 5 enlaces por día que ya
  había. No espera los 5 minutos del reenvío: quien corrige necesita el mail ahora.

**Lo que no cambia:** con el email confirmado la dirección no se cambia desde la app (sigue siendo
por hola@oido.com.ar). Los recordatorios de los 3 y 7 días siguen contando desde el primer mail.

**Pruebas:** `backend/tests/test_corregir_email.py` (22), `frontend/components/CorregirEmail.test.tsx`,
`frontend/lib/mail-mal-escrito.test.ts`, casos nuevos en `EmailSinConfirmar.test.tsx` y
`AvisoMail.test.tsx`, y `frontend/e2e/corregir-email.spec.ts` (claro y oscuro).
