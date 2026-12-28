# «Reenviar mail» dice qué pasó: ya no contesta «Lo pedimos» cuando no salió nada (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Es el X13 de la lista privada (repaso de Acceso).

**Qué pasaba:** adentro de la app, la banda «Confirmá tu email», el cartel que frena al
postularse o publicar y el aviso de la bienvenida tienen un botón para pedir de nuevo el mail de
confirmación. El servidor tiene dos frenos por cuenta (no manda otro si salió uno hace menos de 5
minutos, ni más de 5 en 24 horas) y los aplicaba en silencio: contestaba lo mismo saliera o no un
mail. La pantalla decía «Lo pedimos» en los dos casos, y la persona se quedaba esperando un mail
que no iba a llegar.

Ese silencio tiene sentido en el formulario sin sesión, donde no se sabe quién pregunta y la
respuesta no puede revelar si la cuenta existe. Con la sesión es la cuenta propia: no hay nada
que esconder.

**Qué cambió:**

- `backend/app/modules/identity/application/services.py`: `resend_verification_email` devuelve
  qué pasó (`ResendVerificationResult`): está saliendo, es muy pronto, tope del día, la cuenta
  ya está confirmada o no hay a quién mandarle; con los dos frenos, desde cuándo se puede pedir
  otro. Los frenos son los mismos.
- `POST /auth/me/resend-verification` (con sesión) lo contesta (`outcome` y `retry_at`). La ruta
  sin sesión, `POST /auth/resend-verification`, sigue contestando siempre lo mismo.
- `frontend/lib/use-reenviar-mail.ts`, `components/EmailSinConfirmar.tsx` (banda y cartel) y
  `components/acceso/AvisoMail.tsx`: «Lo pedimos» sale sólo si hay un mail saliendo. Si ya se
  pidió uno hace poco: «Ya pedimos uno hace unos minutos. Revisá tu correo y el spam; podés pedir
  otro a las 14:35». Con el tope del día: «Ya pediste varios mails hoy. Revisá tu correo y el
  spam. Podés pedir otro mañana a las 10:20». Si ya estaba confirmado: «Tu email ya está
  confirmado», y se relee la cuenta (en la bienvenida queda sólo esa frase). Con los dos frenos
  el botón queda a la vista.
- Lo que encontró quien lo revisó, ya corregido: los textos decían «ya te mandamos uno», y que
  haya un enlace guardado no dice que el mail salió; con el quinto enlace recién salido se
  prometía otro mail en cinco minutos (ahora se mira primero el tope del día); y la hora se
  mostraba sin los segundos, un minuto antes (ahora se lleva al minuto que sigue).
- Con un servidor que todavía no manda `outcome` (mientras se despliega), la pantalla se
  comporta como antes.

**Lo que no cambia y conviene saber:** el mail sale después de contestar, así que «Lo pedimos»
sigue sin afirmar que llegó: si ese día se acabó el cupo de mails de toda la app o el proveedor
no responde, el servidor todavía no lo sabe al contestar.

**Pruebas:** `backend/tests/test_email_verification.py` (cuatro: muy pronto con su hora, tope
del día con su hora, ya confirmada, y que la ruta sin sesión conteste siempre igual; las tres
primeras fallan con el código de antes). `frontend/components/EmailSinConfirmar.test.tsx` (seis)
y `frontend/components/acceso/AvisoMail.test.tsx` (una); seis de las siete fallan con el código
de antes. `frontend/e2e/email-sin-confirmar.spec.ts`: la banda con «ya salió uno hace poco», en
claro y en oscuro.

**Segunda revisión (2026-12-28):** quedaba un borde. Con el más viejo de los cinco enlaces del día
a punto de cumplir las 24 horas y el último recién enviado, la hora prometida era la del tope («en
dos minutos»), y a esa hora el pedido todavía contestaba «muy pronto» por la espera de cinco
minutos del último. Ahora, en ese caso, la hora que se muestra es la más tardía de las dos.
Prueba: `test_reenviar_con_el_tope_por_liberarse_no_promete_antes_de_los_cinco_minutos`, que además
pide de nuevo a la hora prometida y comprueba que sale.
