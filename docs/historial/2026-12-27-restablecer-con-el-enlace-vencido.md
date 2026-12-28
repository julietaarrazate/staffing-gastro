# Restablecer la contraseña: con el enlace vencido o sin enlace, la pantalla dice qué hacer (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Lo encontró el repaso de Acceso de ese día (hallazgo X3 de la lista privada).

**Qué cambió** (`frontend/app/restablecer/page.tsx`):

- **Enlace vencido o ya usado.** La persona escribía dos veces la clave nueva y recién al enviar
  leía un error debajo del formulario, sin nada para tocar. Ahora el formulario se va y la
  pantalla dice «Ese enlace ya no sirve. Venció, ya se usó o llegó incompleto. Pedí otro y te
  mandamos uno nuevo», con el botón **«Pedir otro enlace»**, que lleva a `/recuperar`. El servidor
  contesta lo mismo a un enlace copiado a mano que llegó cortado por la mitad, así que el aviso no
  afirma que venció y suma «Si lo habías copiado a mano, probá antes tocándolo desde el mail».
  Otro error (el servidor caído, demasiados intentos) deja el formulario como estaba.
- **Sin enlace** (la página se recargó, o el enlace llegó sin su clave). Decía «pedí uno nuevo», y ese
  pedido, hecho dentro de los 5 minutos del anterior, no manda nada: la persona esperaba un mail
  que no iba a llegar, con el enlace bueno todavía en su casilla. Ahora dice «Falta el enlace.
  Volvé a tocar el que te mandamos por mail: sirve durante una hora. Si no lo encontrás o ya pasó
  ese tiempo, pedí otro».
- El título acompaña cada caso; «Elegí una nueva contraseña» queda sólo cuando se puede elegir.

**Por qué así:**

- **El enlace no se guarda en el navegador.** El repaso proponía guardarlo para que sobreviviera
  a una recarga. No se hizo: hoy el enlace sale de la barra de direcciones a propósito, para que
  no quede en el historial ni en una captura, y guardarlo lo devolvería al reabrir una pestaña
  cerrada en un equipo compartido. No hace falta: el enlace del mail sigue sirviendo hasta que se
  usa, y la pantalla ahora lo dice. La prueba de endurecimiento comprueba que no queda guardado.

**Pruebas:** `frontend/e2e/acceso-pulido.spec.ts` (enlace vencido y sin enlace, cada una en
claro y oscuro) y `frontend/e2e/endurecimiento-navegador.spec.ts` (el enlace no queda en la
dirección ni guardado) fallaban con la pantalla de antes. La de «otro error del servidor no da
el enlace por vencido» ya pasaba: queda para que el arreglo no se pase de largo.

**Queda abierto:**

- La persona se entera de que el enlace venció después de escribir la clave dos veces. Para
  avisarle al abrir haría falta que el servidor diga si un enlace sirve sin gastarlo: una ruta
  nueva en el acceso, que se dejó para después.
