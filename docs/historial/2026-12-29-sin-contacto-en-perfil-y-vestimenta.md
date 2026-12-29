# El perfil y la vestimenta de un turno no llevan teléfonos ni enlaces (#992)

**Pedido:** Abril, 2026-12-29, siguiendo la auditoría antes de la beta: que
los textos libres del perfil y del turno tengan el mismo filtro que el chat,
como hacen los sistemas parecidos (el contacto se pasa adentro, con el turno
confirmado).

**Qué cambió:** al guardar, la app no acepta un teléfono, un mail, un usuario
de redes ni un enlace en:

- la **vestimenta** de un turno o de un evento, y el **nombre** del evento
  (en el nombre no alcanza con nombrar una red: «Fiesta Insta Café» entra);
- la **presentación**, los **idiomas** y las **certificaciones** del perfil de
  quien trabaja. Acá nombrar una red no frena el texto («manejé el Instagram
  del bar» es experiencia); pasar el usuario sí («mi insta es juanperez»).

La persona lee qué texto es y por qué: «La vestimenta no puede llevar
teléfonos, mails, usuarios de redes ni enlaces. El contacto se pasa por el
chat, cuando la persona confirma el turno.» En el armado de un evento el
mensaje la lleva al paso donde se corrige.

- La regla del turno: `verificar_textos_del_turno`
  (`backend/app/modules/shift/domain/texto_publico.py`), enganchada en
  `ShiftService.create_shift`, `create_event`, `update_shift` y, para un
  borrador guardado antes de la regla, `publish_shift`. Error nuevo
  `ShiftTextNotAllowedError`, que la API devuelve como 400.
- La regla del perfil: `verificar_textos_del_perfil`
  (`backend/app/modules/worker/domain/textos_del_perfil.py`), enganchada en
  `create_profile` y `update_profile`. Error nuevo
  `ProfileTextNotAllowedError`, 400.
- Qué cuenta como contacto sigue en un solo lugar,
  `backend/app/core/filtro_de_texto.py`: se sumaron
  `lleva_contacto_o_enlace` y `da_su_usuario` (este último lo tenían sólo las
  reseñas, que ahora lo toman de ahí).
- Al **editar** un turno la vestimenta se mira siempre (está en la pantalla y
  se puede corregir); el nombre y la descripción, sólo si cambian: la
  pantalla de editar no tiene esos campos y los reenvía como vinieron, así
  que un evento de antes de la regla puede seguir subiendo el pago o
  corriendo el horario. Lo encontró la revisión del cambio.
- De paso, el filtro compartido dejó de leer dos cosas comunes como
  contacto: una oración sin espacio después del punto («negro total.Es
  obligatorio», ya contemplada en las reseñas) y los rangos de años de un CV
  («2012-2014 2016-2019»).
- Pruebas: `backend/tests/test_textos_sin_contacto.py` (34; 6 fallan si se
  saca el enganche) y dos casos en `frontend/lib/evento.test.ts`.

**Por qué así:** el chat ya frenaba el contacto hasta que la persona confirma
(ADR del chat acotado), pero un comercio podía poner su WhatsApp en la
vestimenta y una persona el suyo en la presentación, antes de que hubiera
trato. La página pública ya escondía esos textos (#991); faltaba no
guardarlos.

En el perfil **sólo se mira lo que cambia**: la app reenvía el perfil entero
al cambiar la foto o «Disponible», y un texto guardado antes de la regla no
puede trabar esos guardados. Lo que ya estaba queda como estaba hasta que la
persona lo toque.

Un número de carnet o de matrícula de ocho cifras o más no se distingue de un
teléfono: se frena igual, y el mensaje de las certificaciones lo explica («Si
pusiste el número del carnet o de la matrícula, sacalo: alcanza con el
nombre»). Se descartó aflojar el filtro para esos números: sería la puerta
para pasar un teléfono.

**Queda abierto:** los perfiles y turnos guardados antes de este cambio no se
revisaron. El link del CV pegado a mano (`cv_url`) acepta cualquier dirección
`https`, también una de WhatsApp: es otro camino para pasar un contacto y no
se tocó acá. La dirección y la zona de un turno no se filtran al guardar (una
dirección lleva números); se ordenan con la dirección exacta obligatoria, que
va en otro cambio.
