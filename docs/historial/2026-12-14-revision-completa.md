# Revisión completa después de «Pase»: ensayo contra un servidor de verdad (#855)

**Pedido:** Abril, 2026-12-14, después de quedar trabada como admin en el
cartel de los Términos: «me gustaría una revisión completa porque se tocó
muchas cosas y quiero que todo el producto funcione bien».

**Qué se hizo:**

- **Ensayo de punta a punta** con el servidor, la base (PostgreSQL) y la app
  levantados en local, y los terceros simulados con `tools/e2e-local/`. Un
  navegador recorrió los tres roles: registro, bienvenida, perfil, publicar
  (turno y evento), postularse, verificar identidad, elegir, confirmar,
  chat, «Voy en camino», «Llegué», «Me fui», cerrar, pago, reseñas de los dos
  lados, favoritos, soporte, Términos nuevos, admin con dos pasos, «Ver
  como», y las pantallas sueltas (plan, avisos, encuesta, invitado). En
  celular y compu, de día y de noche. Las pruebas de navegador de siempre
  usan un servidor simulado: por eso no habían visto lo de la admin.
- **Resultado:** todos los recorridos terminaron bien y el servidor no dio
  ningún error inesperado. La corrección de la admin
  ([historial](./2026-12-14-admin-acepta-terminos.md)) quedó comprobada en
  el navegador para los tres roles.

**Qué cambió:**

- **Los mapas chicos sin la franja negra.** El cielo que se funde arriba del
  mapa valía para todos los mapas, también los chicos de una tarjeta: el pin
  de la dirección del comercio (bienvenida y «Datos del comercio») y «va en
  camino» en el Panel. Con el cielo celeste casi no se notaba; con el negro
  de «Pase» (#853) les tapaba la mitad de arriba. Ahora sólo se funde en las
  pantallas de mapa entero (`.mapa-pantalla`), en `frontend/app/globals.css`.
  `e2e/map-interactivity.spec.ts` lo exige: el chico, entero; el grande,
  fundido.
- **Los guiones del ensayo al día** (`tools/e2e-local/ensayo/`): en el
  registro buscaban «Soy comercio» y «Soy trabajador/a», que desde #852 son
  «Necesito personal» y «Quiero trabajar»; y el de admin esperaba la
  suspensión leyendo un campo que no existe, así que no esperaba.

**Por qué así:**

- El `:where(.mapa-pantalla)` deja el peso de la regla como estaba: lo que
  ya la pisaba (el mapa de la compu, el cielo más alto de Buscar) la sigue
  pisando.

**Queda abierto** (lo encontró el ensayo; no se tocó, son de antes de
«Pase» o decisiones de producto):

- Un turno de la semana pasada que ya terminó y todavía pide algo («Me
  fui», «Cerrar turno», pago, calificar) no aparece en la semana que se abre
  por defecto, ni en Mis turnos ni en el Panel: hay que ir a «Semana
  anterior» (`frontend/lib/semana.ts`). El caso típico es el turno del
  domingo a la noche visto el lunes.
- Admin → Métricas en el celular: la tabla «Semana por semana» corta los
  títulos letra por letra.
- «Chats» del comercio queda vacío hasta el primer mensaje, aunque su texto
  dice que el chat se abre al elegir a alguien.
- El comentario de una reseña a un comercio no se muestra en su página
  pública (sí el promedio).
- Ficha de una persona en admin: el botón «Verificar» es el del email y la
  ficha no dice si la identidad está verificada.
- Un comercio que escribe `/map` ve el mapa de quien trabaja; `/profile` sin
  sesión no manda a ingresar.
- «Mi plan»: el contador de turnos del mes pasó de 2 a 0 al cambiar de plan
  (sin investigar).
- Detalles: «Incluye comida (perso)», «Check-in» y «Check-out» en inglés,
  recargar la bienvenida vuelve al paso 1, y el «oído» se ve de tres maneras
  (acceso, barra de la app, 404).
- **No se pudo probar acá:** Google, pagos, mails reales en Gmail y Outlook,
  mapa real, avisos push y celulares de verdad.
