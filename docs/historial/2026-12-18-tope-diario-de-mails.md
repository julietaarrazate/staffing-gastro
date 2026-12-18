# Mails: tope propio por día y por prioridad (#887)

**Pedido:** de quien retomó la revisión previa a la beta el 2026-12-18 (la sesión no dijo si
Abril o Julieta; completar): seguir la revisión hasta que la beta aguante que se sume mucha
gente de golpe, con todo en plan gratis.

**Qué cambió:** el plan gratis de Resend da 100 mails por día (verificado ese día) y, pasado el
cupo, rechaza los envíos sin avisar: «recuperar contraseña» contestaba «te mandamos un mail» y
no llegaba nada. Ahora el backend lleva su propia cuenta y corta antes, por prioridad:

- **Urgente** (recuperar la contraseña, «entraron a tu cuenta con Google»): sale hasta el mail
  95 del día.
- **Importante** (confirmar el email, la decisión sobre la identidad, el turno aceptado): hasta
  el 75.
- **Resto** (bienvenida, recordatorio de identidad, avisos del plan): hasta el 50. Es el nivel
  por defecto de un mail que no declara el suyo.

Así siempre quedan al menos 20 mails por día para recuperar la contraseña. La admin
(`ADMIN_EMAILS`) recibe un mail cuando se empieza a recortar y otro si el cupo se agota; esos
dos salen por fuera de la cuenta, y por eso el tope de lo urgente es 95 y no 100.

En el código: `EmailPriority` y el parámetro `priority` en el puerto
(`backend/app/modules/notification/domain/email_sender.py`); la cuenta en
`infrastructure/email_quota.py` sobre la tabla nueva `email_daily_usage` (migración 0069, una
fila por día UTC, que es como cuenta Resend); `infrastructure/resend_email_sender.py` pide lugar
antes de cada envío; los topes son `EMAIL_DAILY_LIMIT_URGENTE`, `_IMPORTANTE` y `_RESTO`
(`core/config.py`; en 0 ese nivel no tiene tope). Pruebas en
`backend/tests/test_tope_diario_de_mails.py` (la de pedidos simultáneos corre sólo con
`TEST_POSTGRES_URL`).

**Por qué así:**

- **La cuenta vive en la base y no en la memoria del proceso** (como la de Gemini): Render Free
  reinicia el backend varias veces por día y en cada deploy, y en memoria la cuenta volvería a
  cero justo el día que importa. Cuesta una transacción corta por mail, en una sesión propia.
- **Se descartó corregir la cuenta con los encabezados de cupo que devuelve Resend:** desde la
  sesión no se pudo comprobar qué número traen, y leerlos mal cortaría todos los mails. En
  cambio, si Resend rechaza por cupo agotado (contó envíos que el backend no vio), se deja de
  intentar por ese día y queda una sola línea de aviso, no un error por mail.
- **Si la cuenta falla, el mail sale igual:** el plan gratis rechaza al pasarse, no cobra; peor
  es dejar a alguien sin recuperar su contraseña.
- **Un corte deja una línea en el registro por día y por nivel**, no una por mail: cientos de
  errores iguales gastarían el cupo mensual del monitoreo de errores.
- Un lugar reservado no se devuelve si el envío falla: contar de más sólo adelanta el corte.

**Queda abierto:** con más de unas 75 altas por mail en un día, el mail de confirmación deja de
salir hasta las 21:00 de Argentina (medianoche UTC). La cuenta funciona igual y la persona puede
pedir el reenvío; arreglarlo es pasar Resend a un plan pago (decisión del 2026-12-18: se ve
sobre la marcha). El tope mensual (3.000) no se cuenta aparte: 95 por día en 31 días lo roza
recién con todos los días al tope. Sigue la tanda 8b (carga) de la revisión en `../STATUS.md`.
