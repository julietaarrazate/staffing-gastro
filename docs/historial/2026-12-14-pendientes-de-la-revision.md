# Los seis pendientes que dejó la revisión completa (#856)

**Pedido:** Abril, 2026-12-14, sobre la lista que dejó abierta la revisión
completa ([entrada](./2026-12-14-revision-completa.md)): «esto que encontró
también te doy sí para corregir». Son seis puntos.

**Qué cambió:**

1. **El turno de la semana pasada que todavía pide algo se ve hoy.**
   `claveDeVista` (`frontend/lib/semana.ts`) suma una salvedad: un turno de
   una semana anterior que ya terminó y sigue sin cerrar o sin pagar se
   muestra en el día de hoy, en Mis turnos y en el Panel. El día que se paga
   sigue a la vista (para calificar) y al día siguiente vuelve a su fecha.
   Los turnos de esta semana no se mueven. En Mis turnos vale sólo para
   «Asignados»: un guardado o una postulación se quedan en su día.
2. **La tabla de Métricas en el celular.** Las tablas de las tarjetas de
   admin guardan las palabras enteras y se corren de costado dentro de la
   tarjeta, con la primera columna quieta (`frontend/app/globals.css`).
3. **«Chats» lista el chat apenas hay alguien elegido.** `GET /chats` suma
   los turnos con alguien elegido que todavía no terminaron aunque nadie
   haya escrito (`has_messages: false`, `last_message` vacío). La fila dice
   «Escribile para coordinar el turno». Vale para el comercio y para quien
   trabaja.
4. **La página pública del comercio muestra sus reseñas.** Nuevo
   `GET /reviews/companies/{id}` (espejo de `/reviews/workers/{id}`) y
   `frontend/components/CompanyReviews.tsx`: comentario, estrellas y fecha.
   La sección aparece cuando hay alguna reseña.
5. **Ficha de una persona en admin: email e identidad por separado.** La
   ficha trae `identity_status` (el documento de quien trabaja o la
   constancia del negocio) y lo muestra: «Identidad verificada», «en
   revisión», «rechazada», «vencida» o «sin enviar». El botón del email pasa
   a llamarse «Confirmar email», la marca «Email confirmado» se lee, y con la
   identidad en revisión hay un acceso a «Revisar identidad». El filtro de la
   lista dice «Email sin confirmar».
6. **Textos.** «Incluye comida del personal»; los estados «Llegada marcada»
   y «Salida marcada» en lugar de «Check-in» y «Check-out».

De paso, una prueba de navegador que fallaba una de cada diez corridas
(`compu-tarjetas-publicar.spec.ts`: medía la tarjeta de Publicar turno
mientras terminaba de entrar) ahora espera a que quede quieta.

**Por qué así:**

- **El turno pendiente va a hoy y no a una sección aparte:** así queda la
  tarjeta entera con su botón («Cerrar turno», «Marcar como pagado») donde
  se mira primero, igual que el turno en curso que cruza la medianoche
  (2026-11-21). El título del cielo («Hoy tenés N turnos») no lo cuenta: usa
  su propia regla. Calificar sigue siendo opcional y no retiene el turno más
  allá del día del pago.
- **La tabla se corre de costado:** son ocho columnas; el corte letra por
  letra venía de la regla que parte el texto de las tarjetas de admin
  (pensada para la letra al 200 %), que en una tabla achica las columnas
  hasta una sílaba.
- **El chat sin mensajes se lista sólo mientras el turno está por pasar:**
  uno terminado sin mensajes no tiene nada que leer. Los campos de siempre
  no cambian de tipo (`last_message` vacío, `last_message_at` con la fecha
  desde la que hay alguien elegido): una pantalla vieja en caché muestra la
  fila sin vista previa, sin romperse.
- **«Verificado» en la cuenta es el email** (`users.is_verified`, lo marca el
  link del mail o la admin a mano). La identidad vive en el módulo de
  verificación; la ficha la lee por una función
  (`backend/app/modules/admin/api/identidad.py`), como hace turnos. La marca
  celeste queda para la identidad, que es para lo que está reservada.
- **Las reseñas del comercio piden sesión**, igual que las de quien trabaja.

**Queda abierto:**

- El resto de lo que anotó la revisión: un comercio que escribe `/map`,
  `/profile` sin sesión, el contador de «Mi plan» al cambiar de plan,
  recargar la bienvenida, y el «oído» de tres maneras.
- Después de pagar, el turno de la semana pasada sale de la vista al día
  siguiente; quien quiera calificar más tarde lo encuentra en «Semana
  anterior».
