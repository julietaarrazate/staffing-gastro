# Qué existe HOY en Staffya

Movido desde `CLAUDE.md` (2026-10-09) para que éste no se cargue en cada sesión. Leer solo si la tarea toca estas áreas.

## Contexto en 30 segundos

**Staffya** es un marketplace de **staffing gastronómico en tiempo real**:
conecta comercios con trabajadores eventuales para cubrir turnos. **Misión: cubrir una posición eventual en menos de 10 minutos.**
Roles: `worker`, `employer`, `admin`. Producto en **español (AR/LATAM)**, marca
"Oído" (mano ahuecada sobre la oreja, en trazo crema sobre tile ámbar `#D97706`,
wordmark "oído" en serif Fraunces; tagline "Personal gastronómico, ya.").

- **Backend:** FastAPI · SQLAlchemy async · monolito modular DDD/hexagonal ·
  deploy en **Render** (auto desde `main`).
- **Frontend:** Next.js · TypeScript · Tailwind · PWA · deploy en **Cloudflare
  Workers** (desde 2026-10-19; auto desde `main` con Workers Builds, ver `DEPLOY.md`).
- **Base de datos: Neon** (Postgres serverless), **ya NO** el Postgres gestionado
  de Render (ese plan free vencía a los 90 días — ver `render.yaml`, donde
  `DATABASE_URL` está comentado explícitamente como "connection string de
  Neon, se setea manual en el dashboard, nunca sobrescrita por este archivo").
  Detalle de la migración: `backend/README.md` ("Base de datos en producción:
  Neon en vez del Postgres de Render"). El switch quedó **verificado en vivo
  el 2026-07-23** (migraciones en `0015`, backend sirviendo) tras un día
  entero de backend caído por `DATABASE_URL` sin cargar — diagnóstico y
  runbook en `docs/INCIDENTE_2026-07-23_BACKEND_CAIDO.md`. Ojo: usar la
  connection string **directa** de Neon (sin `-pooler`): el repo no configura
  `statement_cache_size=0`, que el pooling en modo transacción exige con
  asyncpg.

Según `docs/planning/LAUNCH_PLAN.md`, el veredicto vigente es **lista para beta cerrada
con usuarios reales** (Palermo) — sólo faltan los pasos operativos de Julieta
listados más abajo.


## Qué existe HOY (funcionalidades vigentes, no históricas)

- **20 puestos** (desde el 2026-12-11; `WorkerSkill`): mozo/a, runner,
  personal de salón, encargado/a de salón, recepcionista, cajero/a,
  bartender, ayudante de barra, barista, sommelier, cocinero/a, ayudante de
  cocina, parrillero/a, pizzero/a, pastelero/a, panadero/a, sushiman,
  bachero/a, personal de eventos y maestranza y limpieza. El comercio elige
  uno al publicar; quien trabaja tilda y destilda los suyos en «Editar
  perfil». Un puesto nuevo aparece solo en las tres pantallas, y una novedad
  así se avisa una vez por persona con el deploy (`backend/scripts/novedades.py`).
- Alta/login con email+contraseña, **recuperación de contraseña** por email
  transaccional (Resend, flag por ausencia de `RESEND_API_KEY`).
- **Acceso con Google** (ID token de Google Identity Services, sin client
  secret) y **notificaciones push** (Web Push/VAPID) — ambos no-op sin sus env
  vars (`GOOGLE_CLIENT_ID`/`NEXT_PUBLIC_GOOGLE_CLIENT_ID`,
  `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_CONTACT_EMAIL`). Detalle y
  derivación completa en [docs/reference/ACCESO_MODERNO.md](./ACCESO_MODERNO.md).
  Passkeys (WebAuthn, "huella/PIN") queda **diseñado en detalle pero sin
  construir** (Feature 3 del mismo doc).
- **Alta de local desde el mapa** (ADR-0006): geocoder Nominatim/OSM gratis +
  pin arrastrable como fuente de verdad de lat/lng. Desde el 2026-12-28 se busca
  al tocar «Buscar» (no mientras se escribe), salen hasta tres direcciones con su
  barrio y, por ahora, sólo de Capital; fuera de CABA se usa la ubicación actual
  o la carga a mano.
- **Suscripciones Fase 1** al comercio (ADR-0005; sin plan gratis desde
  ADR-0020): planes inicial ($9.900)/básico/pro,
  pantalla "Mi plan", gating de publicación por tope mensual de **turnos
  completados** (asignados y cerrados con alguien, no publicados; ADR-0048,
  2026-12-20) — **enforcement
  OFF por default** (`subscriptions_enforced=false`: se cuenta el uso pero no
  se bloquea a nadie en la beta). **Cobro mensual con Mercado Pago**
  (ADR-0022): un pago por mes con Checkout Pro (QR en la compu, app en el
  celular, sin tarjeta de crédito), webhook firmado, vencimiento con 3 días de
  gracia y avisos, "Dar de baja" y "Arrepentirme" en Mi plan. **Apagado**
  hasta que estén `MERCADOPAGO_ACCESS_TOKEN` y `MERCADOPAGO_WEBHOOK_SECRET`.
  Desde el 2026-10-30 cada plan de la landing tiene su botón "Empezar con
  <plan>": alta de comercio con el plan, onboarding y "Mi plan" con ese plan
  resaltado y un aviso con la misma acción de las tarjetas (`lib/plan-elegido.ts`).
- **Compartir turno por WhatsApp** (deep-link `wa.me`, Web Share API con
  fallback) + **duplicar turno** desde el panel del comercio. Página pública
  de turno sin auth para compartir: se ve mientras el turno esté abierto
  (también si se reabrió); cuando ya se tomó, se canceló o pasó la hora dice
  «Este turno ya no está disponible» y ofrece una salida (2026-11-12). Desde 2026-07-23 el **trabajador también
  comparte** desde la tarjeta del feed (`OpportunityCard`), para pasarle un
  turno a un colega. (Distinto de la API de WhatsApp Business, que sigue
  bloqueada por cuenta/credenciales de Julieta.)
- **Panel del comercio agrupado por estado** (Buscando personal / En
  marcha / Terminados; sin pestañas desde el 2026-11-21, con la
  tira de días del cielo para mirar una semana o un día; desde el 2027-01-01
  cada evento es una tarjeta que se abre y los cancelados van en un renglón
  cerrado al final) con **stepper del ciclo de vida** del turno
  (`ShiftLifecycleStepper`, mapeos distintos para comercio y trabajador) y
  pantalla **"esto es lo que sigue"** al publicar un turno (timeline de los
  próximos pasos, se muestra cada vez que se publica).
- **No-show + cancelación tardía** (ADR-0007): el comercio puede marcar "no se
  presentó" (sólo desde 10 minutos después del inicio; reabre el turno,
  penaliza al trabajador) y la cancelación con el
  trabajador ya comprometido avisa y penaliza al comercio
  (`late_cancellations`) — antes no hacía ninguna de las dos cosas.
- **Cancelar un turno le avisa a quien corresponde** (2026-11-13): al
  asignado, haya confirmado o no, y a cada persona con la postulación
  pendiente; un aviso por persona, en la campanita y por push. La
  confirmación del panel le dice al comercio, antes de confirmar, si suma una
  cancelación tardía (sólo con el trabajador ya confirmado), y la cuenta se
  ve en su `/profile`.
- **Un turno ya trabajado no se cancela** (U081, 2026-11-18): con la salida
  marcada, o con la llegada marcada y el horario cumplido (ADR-0053), el panel
  no ofrece «Cancelar turno» y el servidor lo rechaza; el comercio lo finaliza y
  lo paga, y un problema va por soporte.
- **Ningún turno queda trabado esperando a alguien** (2026-12-23,
  [ADR-0053](../adr/ADR-0053-ningun-turno-queda-trabado.md)):
  - **Para confirmar hay un plazo:** 15 minutos, 1 hora o 4 horas según cuánto
    falte, con un recordatorio a la mitad. Si se cumple, el turno vuelve a buscar
    personal solo y se avisa a los dos. No afecta la reputación, y la persona se
    puede volver a postular.
  - **«Elegir a otra persona»**, en el panel y en Candidatos, mientras quien se
    eligió no haya confirmado.
  - **La salida olvidada:** terminado el horario, la persona la marca desde
    cualquier lado y el comercio también («Ya se fue»). A los 15 minutos se les
    avisa y a las 12 horas la marca Oído.
  - **Cancelado con la persona ya en el local:** ella dice si cobró lo que
    trabajó, el chat sigue abierto 30 días y el comercio puede marcar que le pagó.
  - **Elegir pregunta antes** («¿Elegís a Ana?»), y quien ya tiene un turno a esa
    hora se ve al final, con su marca y sin botón.
- **Si el comercio no lo cierra, se cierra solo** (decisión 24, 2026-11-18,
  ADR-0008): a las 24 horas de la salida se le recuerda al comercio, y a las
  72 Oído lo cierra con la puntualidad de la llegada; la persona ya puede
  calificar y el comercio, marcarlo como pagado. La persona lo ve en «Mis
  turnos» mientras espera, y el panel del comercio dice cuándo se cierra solo.
- **«Hubo un problema»** (2026-12-26,
  [ADR-0057](../adr/ADR-0057-hubo-un-problema.md)): desde que se marca la llegada
  y hasta que el turno se cierra, cualquiera de las dos partes puede avisar que
  salió mal: la persona desde «Mis turnos» y el comercio desde «Más» del turno.
  Elige un motivo y puede contar qué pasó. El turno queda **en pausa**: no se
  cierra, no se cancela y no le cambia la reputación a nadie. A la otra parte se
  le avisa (sin el motivo ni lo escrito) y tiene 48 horas para contar su versión
  por Soporte. Lo resuelve la administración en `/admin/problemas`: se trabajó,
  se trabajó una parte, la persona se fue o el comercio no la dejó trabajar; sólo
  los dos últimos cuentan en contra de alguien, y lo trabajado se paga igual. Si
  nadie lo resuelve en 7 días, se cierra solo y sin efectos. Los plazos de pago
  corren desde la resolución.
- **Llegada avisada sin ubicación** (2026-12-28,
  [ADR-0061](../adr/ADR-0061-llegada-avisada-sin-ubicacion.md)): si «Llegué» falla
  porque el teléfono no logra ubicarse, la persona puede **avisar que llegó**. El
  aviso no es una llegada: el comercio lo confirma con «Sí, llegó» (queda la hora
  del aviso y ese turno no entra en la puntualidad, ni a favor ni en contra) o
  dice «Todavía no llegó». Con un aviso sin contestar no cae la ausencia
  automática ni el comercio puede marcar «No se presentó» (primero contesta el
  aviso): a esa hora el turno pasa a la administración (`/admin/problemas` →
  «Llegadas sin confirmar»), que dice si llegó o no se presentó; si nadie lo
  resuelve en 7 días, se cierra solo y sin efectos. Después de un «Todavía no
  llegó» la persona tiene 30 minutos para marcar la llegada o avisar de nuevo, y
  en ese rato no se la puede marcar ausente. Si no quedan esos 30 minutos antes
  de la ausencia automática o del fin del turno (o ya está en revisión), el aviso
  no se borra: queda para la administración, con lo que dijo cada parte. Cada
  aviso se cuenta en la ficha de la persona, sin pesar en nada.
- **La persona dice si cobró** (2026-11-27): en un turno terminado, «¿Ya
  cobraste este turno?» con «Sí, cobré» (definitivo) y «Todavía no» (una vez;
  desde que el comercio marca «pagado», o 24 h después del fin si no marcó
  nada). Avisa al comercio y «Todavía no» abre un ticket de pagos. Sólo
  registra y avisa: no sanciona ni cambia la reputación del comercio.
- **Turno "no cubierto"** (ADR-0015): uno PUBLICADO/BUSCANDO_PERSONAL que nadie
  tomó, o uno ASIGNADO sin confirmar (desde el 2026-12-23 casi siempre vence
  antes su plazo, ver arriba), cuyo `start_at` ya pasó, se resuelve solo —
  **sin** impacto de reputación
  (nunca llegó a comprometerse). La ventana de gracia depende de `urgent`
  (30 min si el turno era urgente, 2 h si no). El feed (`list_open`) además
  deja de ofrecer algo cuyo horario ya pasó, esté o no resuelto todavía.
  Los turnos ocultos de un comercio suspendido (ADR-0024) vencen igual, pero
  sin aviso a esa cuenta y fuera de las métricas de cobertura (decisión 22,
  2026-11-18).
- **Turno que ya empezó** (2027-01-01): se ofrece y acepta postulaciones hasta cinco
  minutos después del inicio; después, a quien lo tenía guardado o abierto le dice «Este
  turno ya empezó» y le saca el botón. Si el comercio elige a alguien con el turno empezado,
  se la espera desde que confirmó: no figura tarde ni se le puede marcar «No se presentó»
  antes de los diez minutos.
- **Turno reofrecido** (U080, 2026-11-18): si la persona confirmada falta,
  cancela o rechaza con el turno ya empezado, el turno se vuelve a ofrecer
  como urgente si le quedan más de 2 horas y 15 minutos (con menos, queda «no cubierto»
  en el momento), y se ofrece hasta que le quedan menos de 2 horas. Les llega un aviso urgente a
  quienes están cerca, con el valor por hora, y uno al comercio que dice qué
  pasó. Las tarjetas dicen «Ya empezó · hasta las HH:MM» y «$X por hora»;
  quien lo toma cobra lo que resta desde que marca la llegada, y ese monto es
  el que ve en la tarjeta y en sus ganancias. A esa persona la ausencia se le
  cuenta desde que confirmó, y su puntualidad no se mueve.
- **Idempotencia** en mutaciones críticas vía header `Idempotency-Key`
  (`backend/app/core/idempotency.py`). Todas las transiciones del turno la
  usan (`confirm`, `reject`, `worker-cancel`, `check-in`, `start-working`,
  `check-out`, `no-show`, `finish`, `mark-paid`...). Del lado del cliente
  (`frontend/lib/idempotency.ts`) la key es del intento, no de la acción: se
  suelta al terminar bien o con un error definitivo (4xx, salvo 408 y 409) y
  vence sola a los 5 minutos; con «Llegué»/«Terminé» se guarda junto a la key
  la posición del primer intento, porque el servidor rechaza la misma key con
  otro cuerpo. Postularse o calificar dos veces a la vez da 409, no 500.
- **Helper de zona horaria Argentina** (`backend/app/core/tz.py`,
  `hoy_art()`/`now_art()`): usar para toda fecha de NEGOCIO (edad, "turnos de
  hoy", cortes de período); los timestamps de auditoría siguen en UTC a
  propósito. Ver el patrón completo en [docs/BUGS.md](../BUGS.md).
- **Legales**: `/terminos` y `/privacidad`, checkbox de consentimiento
  obligatorio en `/register` y en el alta con Google, exigido también por el
  backend, que guarda la constancia (versión, medio y fecha) en
  `terms_acceptances`. Si cambia el texto de cualquiera de las dos páginas, se
  sube `LEGAL_TERMS_VERSION` (backend) y `frontend/lib/legal.ts` en el mismo PR.
- **Puntualidad (ADR-0047, 2026-12-20):** un turno sin llegada marcada no
  cuenta. Al calificar un turno sin llegada marcada o con la llegada marcada
  tarde («Marcó la llegada N min tarde»), el comercio puede responder «¿Llegó
  a horario? Sí / No» (opcional) y su respuesta reemplaza al dato de la
  llegada. El porcentaje se muestra con 3 o más turnos que cuentan; antes,
  «Puntualidad: sin datos todavía», y para ordenar candidatos vale neutro.
- Reputación real derivada del ciclo del turno (puntualidad, `events_completed`,
  insignias/niveles con otorgamiento automático), visible en perfil/búsqueda/
  postulantes — entra de verdad al ranking de matching (verificado
  end-to-end en el launch-gate, #88).
- **Asistente de IA para el trabajador** (`/assistant`, pantalla propia, no un
  sheet): busca turnos en lenguaje natural. No responde por el estado de
  verificación: eso está en el perfil (U106, decisión de Julieta del
  2026-11-17). Igual que "Describí el turno" del comercio, depende de
  `GEMINI_API_KEY` y degrada con un mensaje claro si no está.
- **Los dos asistentes sólo hablan de Oído** (2026-12-18/19): lo que no es una
  acción prevista del producto (preguntas generales, cómo está hecho Oído por
  dentro, intentos de desviarlos) recibe un texto fijo del servidor y no tiene
  efectos; el pedido viaja como dato y los campos de texto libre que devuelve
  el modelo se acotan. Vacío o sólo símbolos no gasta una llamada.
- **El asistente interpreta pedidos incompletos** (2026-12-19): «a las 6» dicho a la mañana es
  18:00, el fin sale de la duración, un turno nunca queda en el pasado
  (`core/gemini_horarios.py`, en código). La hora sólo se corrige si el modelo
  declaró que era ambigua; ahí se resuelve con la hora de reloj y la hora
  actual (la próxima lectura que no pasó; antes de las 7, siempre la de la
  tarde), sin depender del día que eligió el modelo. Fechas fuera de [ayer,
  hoy + 366 días] se descartan. `parse-text` y `/assistant/query` devuelven
  `assumptions` (qué se dedujo, en frases fijas) y `missing`; en un evento,
  cada rol trae su horario, pago y faltantes. Intent `repetir_turno`: borrador
  con los datos de un turno propio (nunca uno cancelado ni un borrador) y la
  fecha nueva, sin publicar. El trabajador puede buscar por día («estoy libre
  el sábado» → `date`; el Inicio filtra por esa fecha en el teléfono, sobre lo
  ya cargado) y por la zona donde dice estar. Para medirlo con pedidos reales:
  `backend/scripts/eval_asistente.py` (a mano, gasta cupo).
- **Lo que el pedido dice con todas las letras queda cargado** (2026-12-20):
  el día («hoy», «mañana», un día de la semana), la hora («8 de la noche»,
  «8 y media», «a las 22», «de 20 a 2», «hasta las 2», «12 de la noche» = la
  madrugada siguiente), la duración («son 6 horas») y el monto («$70,000»,
  «45.000», «45 mil», «70 lucas», «pago 8000», «a 6000») se leen en código
  (`core/gemini_texto.py`); el fin sale del inicio más la duración, cruzando
  la medianoche. Criterio: el código completa lo que el modelo dejó vacío y
  corrige sólo cuando lo leído es inequívoco; ante la duda («8 y pico»,
  «turno mañana», «el 24») queda lo del modelo, y nunca borra un dato del
  modelo por no encontrarlo en el texto (lo confirma el chequeo). En un
  evento, el pago compartido pasa a cada rol sólo si el texto habla de plata
  o sale del historial.
- **Chequeo previo y doble confirmación** (2026-12-19): lo que carga el
  asistente (turno, turno repetido o evento) cae en «Revisá lo que cargó el
  asistente»: cada dato con su «Editar», «Lo que supuse» y «Falta completar».
  No se publica sin «Está todo bien» (que no se puede marcar mientras falte
  algo, y se desmarca si cambia un dato) y sin la confirmación final con el
  resumen en una línea. En «Publicar turno» también vale para «Describilo y lo
  completamos», y sobrevive a una recarga. Un turno o evento cargado a mano se
  publica como siempre. Desde el 2026-12-20 lo cargado se ve aunque el
  horario no cierre, y el recuadro «Falta completar» sale de los mismos
  renglones (`faltanDe`). «Editar» vuelve al chequeo con todo lo cargado, por
  «Volver al chequeo» (aunque el paso quede a medias) o por la flecha. Si el
  local no tiene dirección, o la tiene escrita pero sin ubicar en el mapa, el
  paso «¿Dónde es?» lo dice así y lleva al perfil.
- **Publicar para un evento, en tres pasos** (2026-12-26): los puestos se
  eligen tocando y se suman con «−» y «+», con el pago por persona al lado (no
  hay un pago sugerido: se escribe), hasta 25 personas; después cuándo y dónde;
  y al final el nombre, los opcionales y el resumen. Lo escrito queda guardado
  en la pestaña y se borra al publicar. El horario propio de un puesto se carga
  junto al del evento (mientras no se cambie, se mueve con él) y, si cae otro
  día o fuera de su horario, se avisa. Si no se sabe si se publicó (sin
  respuesta, error del servidor), se pide mirar el Panel antes de reintentar;
  «Empezar de nuevo» descarta lo cargado.
- **Reintentar al publicar** (turno y evento, 2026-12-26): el mismo pedido sale
  con la misma clave hasta 23 horas después, así que no se publica dos veces;
  si el pedido del evento cambia, sale con otra y antes pregunta. En el turno,
  si la clave sólo contesta «en curso» por más de 5 minutos, se suelta.
- **Postularse a un evento** (2027-01-01, ADR-0064): los lugares iguales («3 mozos») son una
  tarjeta en «Buscar» y una postulación en «Mis turnos»; vale para todos y «Retirar» los retira
  todos.
- **Evento con horario propio por puesto** (2026-12-19): cada puesto puede
  llevar su inicio y fin («Otro horario para este puesto»); sin eso usa el
  del evento. `POST /shifts/events` valida todos los horarios antes de crear
  el primer puesto.
- **Micrófono y avisos explican por qué no andan** (2026-12-20): en los dos asistentes, en «Publicar turno» y en Ajustes, si el dictado o los avisos no pueden funcionar en ese aparato (navegador sin dictado, permiso bloqueado, sin internet, iPhone sin la app en la pantalla de inicio o con iOS anterior a 16.4) no hay un botón apagado: hay un texto corto con el paso concreto (`frontend/lib/capacidades.ts` + `components/ComoHabilitarlo.tsx`). Los avisos en iPhone sólo llegan con Oído agregado a la pantalla de inicio (Compartir → Agregar a inicio).
- **«Te quedan N consultas hoy»** (2026-12-19): los dos asistentes muestran
  cuántas consultas le quedan a la cuenta (tope diario por cuenta, sin
  cambios: 60); en cero el campo se apaga hasta el día siguiente.
  `GET /assistant/quota` y `/assistant/worker-quota` lo leen sin gastar.
- **El chat de un turno es sólo para coordinar ese turno** (2026-12-18/19):
  mensajes de hasta 500 caracteres, sin links, sin teléfonos ni contactos
  hasta que el turno esté confirmado, y sin cierto contenido (insultos graves,
  amenazas, sexual explícito, pedidos de plata o de datos bancarios). Un
  mensaje bloqueado no se guarda y se explica junto al campo. Aviso fijo
  arriba del chat. Regla en `backend/app/modules/chat/domain/content_policy.py`;
  qué se reconoce, en `backend/app/core/filtro_de_texto.py`.
- **Los textos libres tampoco llevan un contacto** (2026-12-29): la
  vestimenta de un turno o de un evento, el nombre del evento, y la
  presentación, los idiomas y las certificaciones del perfil de quien trabaja
  no se guardan con un teléfono, un mail, un usuario de redes o un enlace; el
  mensaje dice qué texto es y que el contacto va por el chat. En el perfil
  sólo se mira lo que cambia (lo guardado antes queda hasta que se toque), y
  nombrar una red no frena el texto. Reglas en
  `backend/app/modules/shift/domain/texto_publico.py`
  (`verificar_textos_del_turno`) y
  `backend/app/modules/worker/domain/textos_del_perfil.py`.
- **Una reseña se publica cuando calificaron los dos, o a los 14 días**
  (2026-12-29, auditoría antes de la beta). Antes se le mostraba a quien la
  recibía en el momento: la leía y recién ahí escribía la suya, cuando
  quisiera. Ahora un turno se califica hasta 14 días después de que termina, y
  cada reseña queda guardada sin mostrarse hasta que la otra parte califique o
  cierre ese plazo; recién ahí aparece en el perfil y entra en el promedio.
  Quien todavía no calificó recibe «Te dejaron una reseña: calificá vos
  también para verla», sin la nota ni el comentario. La caja de calificar dice
  cuándo la va a ver la otra parte, y pasado el plazo dice que el turno quedó
  sin calificar. Las reseñas de antes de esta fecha siguen como estaban. La
  regla está en `backend/app/modules/review/domain/plazo.py`; al cierre las
  publica el planificador (`review/infrastructure/publicacion.py`).
- **El comentario de una reseña también tiene reglas** (2026-12-24): sin
  teléfonos, mails, usuarios, documentos, links ni insultos; si algo no va, se
  explica junto al campo y se puede corregir (la nota sola se manda igual).
  Quien lo recibe lo puede **reportar** desde su perfil, y la administración lo
  puede **ocultar** y volver a mostrar desde la ficha de la persona. Ocultar no
  cambia la nota ni el promedio. Las reseñas de antes no se revisaron solas.
  En «Descargar mis datos», un comentario oculto va entero para quien lo
  escribió; a quien lo recibió se le dice que está guardado, sin el texto.
- **El Panel del comercio muestra todos los turnos activos** (2026-12-24),
  tenga los que tenga; el historial llega solo al ir a semanas anteriores.
- **Quien no terminó su perfil ve qué le falta** (2026-12-24) en «Mis turnos»,
  en el detalle de un turno y al postularse, con el botón para completarlo.
- **"Va en camino"** (#320 backend + #321 frontend): el trabajador avisa que
  está viajando a un turno confirmado y el comercio lo ve llegar en un mapa.
  **Lo prende y lo apaga él**, nunca arranca solo. Modelo de privacidad
  deliberado, no un detalle de implementación: se guarda **sólo la última
  posición, nunca el recorrido**, la ventana es de 2h antes del turno, se
  borra **cuando él lo apaga** (también para el comercio, U072, 2026-11-18),
  al marcar la llegada y en las cuatro transiciones que desasignan, y
  los guards viven en el DOMINIO (`Shift.report_en_route_location`), no en la
  UI. Está reflejado en `/privacidad` — si tocás esto, esa página se actualiza
  en el mismo PR. La posición se avisa cada minuto y sólo con «Mis turnos»
  abierto: con el teléfono en el bolsillo deja de llegar. Por eso el comercio
  lee cuánto falta («~12 min») sólo si la última señal tiene menos de cinco
  minutos; pasado eso lee «Sin señal desde hace N min. Estaba a X km.», sin
  minutos (`components/employer/EnRouteMap.tsx`, 2026-12-28).
- **Dirección del local: pública** (Julieta, 2026-11-27: la dirección de un
  local ya es pública y ayuda a postularse y a Google). Un turno publicado
  **en el local** guarda `address` (`/shifts/new` manda el local elegido y su dirección, `frontend/app/shifts/new/page.tsx`)
  y **cualquiera** la ve: toda sesión (trabajador, otro comercio, invitado) en
  el detalle, el feed, «Mis turnos» y el resto de las respuestas con
  `ShiftResponse`, y también **sin sesión**: `ShiftPublicResponse`
  (`/turno/[id]`) trae `address`, con «Cómo llegar» por la dirección escrita
  (`frontend/lib/como-llegar.ts`: coordenadas si las hay, si no la dirección) y
  `jobLocation.address.streetAddress` en el JSON-LD (`lib/seo.ts`). **Límites que
  quedan:** un turno o un evento «en otra zona» (elegido a mano) NO tiene
  dirección exacta: `address: null` y, como punto, el centro del barrio (el
  servidor nunca la completa con la del local). Un **evento en el local** sí la
  lleva desde el 2026-12-27 (`armarPedido`, `frontend/lib/evento.ts`), pero la
  vista pública sigue omitiendo la de todo turno con `event_id`; y las
  **coordenadas exactas siguen fuera de la respuesta pública**. **La llegada y
  la dirección:** al radio de 300 m se le suma el error que informa el teléfono
  para esa posición, hasta 300 m más (2026-12-28: adentro de un local el
  teléfono se ubica con 50 a 200 m de error). Estar a 300 m sólo se exige si el turno tiene dirección escrita
  (`Shift.has_exact_location`); con sólo el barrio se acepta desde cualquier
  lado, porque el centro del barrio puede quedar a más de un kilómetro del lugar
  (prueba de Julieta, 2026-12-27: Plaza Serrano, 1.301 m). Tampoco se exige
  cuando el turno tiene calle escrita pero su punto es el centro de un barrio
  o de una ciudad del selector (2026-12-28): pasa con el local que cargó la
  zona con «Cargala a mano», y medir contra ese centro dejaba afuera a quien
  estaba en la puerta. La lista de centros del servidor es
  `backend/app/core/centros_de_zona.py`, copia de `frontend/lib/locations.ts`
  (una prueba las compara). Falta que «en otra zona» pida la dirección exacta. La caché del
  Worker de `/turno/[id]` (`frontend/cloudflare/turno-cache.mjs`, clave sólo la
  ruta, fresca 60 s y vigente 10 min) no cambia: no guarda nada de sesión, sólo
  hay más datos públicos (una dirección corregida tarda a lo sumo ese rato en
  verse sin sesión). Las coordenadas siguen viajando a toda sesión como antes.
- **Qué se anuncia de un turno a los buscadores** (2026-12-28): sólo los turnos
  de **comercios verificados** (ADR-0011) entran al mapa del sitio
  (`GET /shifts/public-index`) y llevan la oferta de trabajo que lee Google
  (`jobPostingDe`, `frontend/lib/seo.ts`). El turno de un comercio sin
  verificar se sigue abriendo por su enlace (`/turno/[id]`, con la vista previa
  de WhatsApp), pero su página lleva `noindex` (`robotsDelTurno`) y ninguna
  oferta: el nombre lo escribe la cuenta, y nadie comprobó que el local sea
  suyo. `ShiftPublicResponse.company_verified` dice cuál es el caso. Además,
  **los textos que escribe el comercio no salen para afuera con un contacto
  adentro**: si el nombre, la vestimenta, la dirección o la zona traen un
  teléfono, un enlace, un mail o un usuario de redes, ese dato va vacío en la
  respuesta pública (`backend/app/modules/shift/domain/texto_publico.py`, con
  el filtro que comparten el chat y las reseñas). No cambia lo que se guarda
  ni lo que ve quien tiene sesión.
- **"Disponible ahora"** (ADR-0014): el trabajador prende su posición real
  —una sola captura, no un seguimiento— para que el comercio (mapa y
  matching de un turno) mida la distancia desde ahí y no desde su domicilio.
  Desde el 2026-12-19 (ADR-0043) su Inicio y su Mapa también miden desde ahí:
  ve los turnos de donde está, no los de su domicilio. Dura 2h
  (`AVAILABLE_NOW_TTL`; eran 4 hasta el ADR-0062, 2026-12-28) o hasta
  apagarlo. Quince minutos antes de apagarse le pregunta «¿Seguís
  disponible?», con un aviso al teléfono y en la misma tarjeta del Perfil:
  «Sí, 2 horas más» toma la posición de ese momento, las veces que quiera;
  si no contesta, se apaga sola. Al vencer la posición deja de
  usarse en todos lados (aviso, recomendados, mapa del comercio y feed). El
  Inicio lo explica en una línea y, prendido, dice hasta qué hora; el
  comercio lee en Buscar y en Recomendados qué quiere decir. El pin que ve el comercio
  **nunca** es la coordenada exacta, esté o no "Disponible ahora" prendido:
  `app/core/geo.py::fuzz_point` la lleva al centro de una celda de 0,2 km y
  la desplaza con una clave del servidor, a entre 150 y ~640 m del punto
  real, redondeada a 4 decimales (TECH_DEBT.md S4; ADR-0014, actualización
  2026-11-19) — un desplazamiento determinístico (mismo trabajador en el
  mismo lugar, mismo punto en cada render), no aleatorio en cada carga.
  **Quién lo ve:** el comercio (en «Buscar personas» y en los recomendados
  de un turno) y, desde el 2026-12-29 (pedido de Abril, nota en el
  ADR-0062), la administración en «Turnos en vivo»: la lista de quienes lo
  tienen prendido (nombre, oficios, la zona de su perfil, hasta qué hora
  dura y si tienen la identidad verificada) y, en cada turno sin cubrir con
  punto, quiénes de esas personas están a menos de 3 km (`CERCA_TUYO_KM`, el
  corte de «cerca tuyo»), con su distancia y si hacen ese puesto. La
  distancia es la misma que ve el comercio (`core/geo.py::public_distance_km`:
  desde el punto desplazado, redondeada a 0,1 km) y el tablero no recibe
  coordenadas, ni exactas ni desplazadas. Sí ve hasta cuándo dura cada una, y de ahí
  se deduce cuándo lo prendió (lo mismo que el comercio ve como «hace X»).
  Entran las mismas personas que encuentra un comercio real: ni cuentas de
  prueba ni suspendidas.
- **«Urgentes» en el Inicio de quien trabaja** (2026-11-21): arriba de la
  hoja, una fila horizontal con los turnos que **empiezan en las próximas
  6 horas** (el que empieza antes primero, hasta 8) y una cuenta regresiva
  («Empieza en 1 h 40») que baja sola cada minuto. «Urgente» acá es la
  cercanía del horario, no la marca «Urgente» del comercio. Sale de los
  turnos que el Inicio ya muestra (mismo radio, sin los que ya se postuló);
  sin ninguno, la sección no aparece. Siguen estando también en «Para vos».
- **Carril urgente: «Puedo ir ya»** (2026-11-27, ADR-0034; **prendido en
  producción desde el 2026-12-28**, interruptor `URGENTE_DIRECTO`): en un turno que empieza en menos de 6 horas, postularse
  compromete. El botón dice «Puedo ir ya» y pregunta antes («¿Podés ir a este
  turno?»); si el comercio acepta a esa persona, el turno queda **confirmado**
  en el momento y ella no confirma de nuevo. La persona dice «Sí, puedo ir» y eso se guarda al postular; el cambio de horario lo borra. Siempre aceptan las dos partes:
  el comercio ve «Puede ir ya» y «Aceptar», y es él quien decide. Quien se
  postuló sin ese reconocimiento (con anticipación, con la regla apagada), o a
  quien el comercio elige desde «Recomendados», sigue confirmando como
  siempre; una pantalla vieja recibe un aviso y vuelve a preguntar. La
  pregunta aclara que, si después no puede ir, cuenta como una cancelación. Con la
  regla apagada, todo igual.
- **Orden de quienes se postulan a un turno urgente** (2026-12-28, ADR-0060):
  primero la favorita del local o quien ya trabajó ahí, después quien no tiene
  ausencias y después el historial. En el puntaje de avisos y recomendados una
  persona nueva vale neutro en calificación (antes, «cero estrellas»), y en un
  urgente pesan los turnos hechos en ese puesto en vez de los años declarados.
- **Invitar a un turno** (2026-12-20, [ADR-0046](../adr/ADR-0046-invitar-a-un-turno.md)):
  el comercio invita persona por persona desde la ficha («Invitar a un
  turno»), desde Buscar con `?turno=` y desde «Recomendados» (al lado de
  «Elegir»). Quien trabaja ve «Te invitaron» en el Inicio y la pestaña
  «Invitaciones» de «Mis turnos», y dice «Voy» (queda confirmada en el
  momento) o «No puedo». Topes: una por persona por turno, 10 vigentes por
  turno, 150 por comercio por día y 5 recibidas por persona por día; sólo a
  quien tiene «Recibo turnos» y, con la verificación obligatoria, la
  identidad verificada. Vence según lo urgente del turno (15 min, 1 h o 4 h,
  nunca después del inicio). El Panel cuenta las invitaciones («2 esperando
  · 1 dijo que no»), dice si los postulantes no se pueden elegir porque les
  falta verificar (`eligible_applicants_count`), empuja a invitar cuando
  nadie se postuló y avisa una vez si nadie aceptó. No abre el CV ni
  descuenta del plan. Eventos con varios puestos: fase 2.
- **Quién está ahora y quién es de la zona** (2026-12-28, ADR-0059): de una
  persona sólo se sabe dónde está si prendió «Disponible ahora». «Buscar
  personas» va en dos grupos: «Disponibles ahora», con su distancia, y «De la
  zona», con la zona que eligieron al registrarse y sin metros. En el mapa, un
  pin con foto es alguien que está ahí ahora; la gente de la zona va junta, en
  un círculo con cuántas son por zona, en el centro del barrio (de ella el
  servidor no manda ningún punto). En «Recomendados», «A 600 m de tu
  local» sale sólo de quien está disponible ahora; del resto, «Zona: Palermo».
  Quien no abre la app hace 14 días deja de salir y de contarse (el aviso le
  llega igual, y vuelve sola cuando entra). Al publicar, el comercio lee «Le
  avisamos a 5 personas: 1 disponible ahora y 4 de la zona».
- **A cuánta gente le llegó, y avisos que no gritan** (2026-12-24, ADR-0054): el
  comercio lee «Le avisamos a 12 personas cerca» o «Todavía no encontramos gente cerca
  para este turno» (con «Compartir el turno» y, pasado un rato, «Buscar de nuevo») al
  publicar, en el Panel y en Candidatos. La
  segunda tanda sale a los 8 minutos y el último llamado 6 horas antes; de madrugada
  espera lo que puede esperar. **Urgente** es sólo lo que marca el comercio o lo que
  empieza en menos de 6 horas. Cada aviso abre el turno del que habla. La
  administración se entera en el momento, en la app y por mail, de un «no cobré», una
  consulta a soporte, una identidad que frena un turno y un turno sin gente cerca; y
  ve «Gente por zona» en Métricas.
- **«Cerca» es un límite, no una preferencia** (2026-11-13): el aviso
  «Turno cerca tuyo» sale sólo a quien está a 25 km o menos del turno (40 km
  en las tandas que siguen), y lo mismo los recomendados que ve el comercio.
  **En el aviso y en el Inicio, «cerca tuyo» y «a la vuelta» se dicen sólo a
  menos de 3 km** (2026-12-28): más lejos, el aviso dice «a 12 km de tu zona»
  (o «de donde estás», con «Disponible ahora») y el Inicio, «Hay turno a 12
  km»; la lista de abajo se llama «Cerca tuyo» sólo si todos sus turnos lo
  están, y si no «Más turnos»; sin
  desde dónde medir, «Hay turnos abiertos». El título del Mapa («3 turnos
  cerca tuyo») sigue igual: ahí cada turno se ve en su lugar.
  El Inicio y el Mapa del trabajador muestran sólo los turnos a 40 km o
  menos de la **zona de su perfil**, o de donde está si tiene "Disponible
  ahora" prendido y vigente (ADR-0043, 2026-12-19); Buscar muestra todo. Sin
  coordenadas en alguna de las dos puntas se compara la ciudad, y un turno
  publicado sin zona se mide desde el local del comercio. "Estoy acá" y el
  GPS del mapa siguen sin salir del dispositivo (la pantalla corta desde ese
  punto). Con "Disponible ahora" el aviso y el Inicio miran el mismo lugar;
  apagado o vencido, los dos vuelven a la zona del perfil. Detalle en `docs/reference/LOCATION.md`.
- **Mapa con el pago en el pin** (#319) y **pago de referencia** (#332,
  ADR-0012): el marcador lleva el monto, el rubro es un punto de color, y el
  turno que **paga por encima de lo típico** para su puesto y ciudad se
  distingue — ése es el estado "match", ya cerrado. El mismo cálculo tiene una
  segunda cara: en el panel del comercio, un turno que paga por debajo de lo
  habitual se lo dice mientras todavía puede corregirlo (la causa más común de
  que un turno no se cubra). La referencia es la mediana del pago **por hora**
  (los turnos duran distinto) de los turnos publicados en los últimos 60 días;
  sin muestra suficiente no se muestra nada — nunca se inventa un número. Si
  tocás esto, leé el ADR antes: explica por qué NO se usa el motor de matching
  (el 70% de sus factores no varía entre turnos, así que ordenaría por
  distancia disfrazada de compatibilidad).
- **Verificación del comercio** (#334, ADR-0013): el comercio sube su
  **constancia de inscripción de AFIP** desde su perfil, un admin la revisa en
  la misma cola que los DNI de los trabajadores, y al aprobarla se enciende el
  sello "Comercio verificado" en el feed. Cierra la asimetría que había: el
  trabajador entregaba DNI y selfie, el comercio no entregaba nada — y el que
  viaja a la dirección de un desconocido y después tiene que cobrar es el
  trabajador. Tres cosas que **no** hay que cambiar sin leer el ADR: el claim
  es `negocio_verificado` y **no** `cuit_verificado` (ese nombre queda para la
  validación automática contra AFIP; acá mira una persona), **no se guarda el
  número de CUIT** (la constancia se purga al decidir, como el DNI), y un
  comercio verificado **no** sube el nivel de garantía personal de su dueño.
- **Locales del comercio** ([ADR-0063](../adr/ADR-0063-locales-validados.md),
  2027-01-01): el comercio tiene uno o varios locales (sucursales), cada uno **en
  revisión, validado o rechazado**; los valida la administración desde una cola.
  La dirección del perfil es el local principal. Un turno normal lleva su local y
  copia de ahí la dirección. **La regla dura está apagada**
  (`LOCALES_VALIDADOS_OBLIGATORIO`): prendida, un turno normal sólo sale en un
  local validado y un evento lo pide un comercio con algún local validado. No
  prenderla sin validar antes los locales que ya existen: nadie podría publicar.
  Lo ya publicado no cambia cuando cambia el local. El evento en otro lugar
  todavía no tiene revisión previa (parte C del ADR).
  **No se valida el local de un negocio sin verificar** (409; rechazar sí se
  puede): en la cola van aparte, en «Esperan la constancia», y «Tus locales» le
  dice al comercio qué falta.
- **Recordatorios de verificación** ([ADR-0065](../adr/ADR-0065-recordatorios-de-verificacion.md)):
  el comercio con el perfil creado y sin negocio verificado ni constancia en
  revisión recibe un aviso a los 3 y a los 7 días (no en los 3 días que siguen a
  un rechazo) y, cuando se prendan los mails
  (`VERIFICATION_REMINDER_EMAILS_ENABLED`, apagado), un mail dentro del tope
  diario. Las cuentas de invitado y de prueba quedan afuera. A quien trabaja sin identidad
  verificada se le recuerda sólo a mano («Recordarle» en su ficha, como mucho
  una vez cada 3 días).
- **Documentos de identidad privados y borrados al decidir** (ADR-0021): DNI,
  selfie y constancia suben a Cloudinary como `authenticated` (desde el
  2026-11-19; antes `private`, que dejaba ver sin firma las versiones
  transformadas) y la base guarda la referencia, no una URL. El admin los ve con un link que vence a los 5
  minutos (`GET /identity/evidences/{id}/link`); nadie más los puede bajar,
  ni el dueño. Al aprobar o rechazar, **los archivos se borran de
  Cloudinary** después de responder; si Cloudinary falla, quedan en una cola
  (`identity_evidence_file_deletions`) y el scheduler reintenta. Los subidos
  antes se privatizan (pendientes) o se borran (ya decididos) con
  `backend/scripts/privatize_identity_evidence.py`. **Lo que se sube y no se
  envía a revisión se borra solo a las 24 horas** (2026-12-29): el servidor
  anota cada subida de documento que firma y, si nadie la envía, la manda a
  esa misma cola. Enviar fotos de más de 23 horas pide subirlas de nuevo, y
  la tarjeta lo avisa antes («Si las subís y no las enviás, se borran solas
  al día»).
- **CV privado** (ADR-0021, actualización 2026-11-19): el CV sube
  `authenticated`, con la marca de la cuenta que lo sube en el nombre. Lo ve
  el dueño, admin o un comercio con un turno o una postulación de esa
  persona, con un link que vence a los 5 minutos
  (`GET /workers/{id}/cv-link`); el perfil no trae una URL. Al cambiarlo o
  sacarlo, el archivo viejo se borra por la misma cola. Los subidos antes se
  protegen o se borran con `backend/scripts/privatize_worker_cvs.py`.
- **Encuesta para locales** (`/encuesta`, ADR-0025): pública y sin cuenta, mide cómo usan personal eventual los locales y junta interesados en la beta. Módulo propio (no un lead), sin IP guardada, rol, nombre del local y barrio obligatorios, contacto opcional con consentimiento, guardado mientras dure la beta y el lanzamiento, que la admin borra por respuesta («Borrar contacto») o de todas con `backend/scripts/clear_survey_contacts.py` (el nombre del local queda); el resumen cuenta sólo dueños y encargados; los resultados están en `/admin/leads` → «Encuesta».
- **Descargar mis datos y eliminar mi cuenta** (2026-12-19, ley 25.326), en
  Ajustes → «Tus datos», para quien trabaja y para el comercio. La descarga es
  un archivo JSON con lo que la cuenta cargó o generó (cuenta, perfil, turnos,
  postulaciones, reseñas, los mensajes que mandó, soporte, estado de la
  verificación, avisos, plan); de otras personas trae sólo el nombre que ya
  se ve en la app, y nunca claves, links ni las fotos del documento. Tres por
  día. Eliminar pide la contraseña (o escribir `ELIMINAR` si la cuenta entra
  con Google y no tiene una) y no se puede con un turno sin terminar, ni con
  un turno trabajado sin marcar como pagado o con un «no cobré» sin resolver
  (sólo el comercio: a quien trabaja le deben, no debe), ni con
  la cuenta suspendida, ni siendo admin, ni con una cuenta compartida de
  prueba. Se borra lo que es sólo de la persona (datos del perfil, fotos, CV,
  imágenes del documento, postulaciones que no llegaron a un turno, guardados,
  favoritos, avisos, dispositivos, sesiones); los turnos que ya pasaron, las
  reseñas, los mensajes de chat y los tickets de soporte quedan a nombre de
  «Cuenta eliminada». El email queda libre y llega un mail de confirmación.
- **Sesiones abiertas** (2026-12-19), en Ajustes, para cualquier cuenta
  propia (no las invitadas ni mirando con «Ver como»): la lista de
  dispositivos donde la cuenta está abierta («Chrome en Android»), cuál es
  este, cuándo se abrió cada una y cuándo se usó por última vez, y «Cerrar
  las demás sesiones», con confirmación. Cerrar las demás corta todo en el
  acto (los otros dispositivos no esperan a que venza nada) y este sigue
  adentro; una admin conserva el paso del código. De cada sesión se guarda
  el navegador y el sistema, no la IP ni la ubicación. Las sesiones abiertas
  antes de este cambio figuran como «Dispositivo sin identificar» hasta que
  se renuevan solas (a lo sumo 15 minutos de uso).
- **Aviso de ingreso de admin desde un dispositivo nuevo** (2026-12-19):
  cuando una cuenta admin completa los dos pasos desde un navegador y
  sistema que no figuran en ninguna sesión suya de los últimos 30 días, le
  llega un mail con el dispositivo, la hora de Argentina y qué hacer si no
  fue ella. «Nuevo» mira navegador y sistema, no la versión ni la IP: otro
  equipo con el mismo navegador y sistema no avisa. Si el mail no sale, el
  ingreso sigue igual.
- **Cuentas de prueba y su arenero** (2026-12-20, ADR-0049). La admin marca
  o desmarca una cuenta de trabajador o de comercio como «de prueba» desde su
  ficha en «Personas» (con confirmación; queda en el registro), y «Personas»
  tiene el filtro «De prueba». Lo de prueba sólo se cruza con lo de prueba:
  un trabajador de prueba ve y se postula sólo a turnos de comercios de
  prueba (y uno real sólo a reales), los avisos de turno nuevo salen sólo al
  mismo arenero, y Buscar, «Recomendados», invitar y asignar sólo encuentran
  al propio arenero; cruzarlo da «no encontrado». La admin ve todo. Lo de
  prueba queda fuera de las métricas y tableros del panel, del uso del plan,
  de la referencia de pago y de la reputación de las cuentas reales (una
  reseña de una cuenta de prueba no cuenta para una real), y la app no mide
  ni graba en PostHog una sesión de cuenta de prueba. En un trabajador de
  prueba la admin puede «Marcar identidad verificada» sin documentos, para
  probar «Elegir» y «Voy»; en una cuenta real no se puede, y si se le saca
  la marca a la cuenta esa identidad se revoca. La página pública de un
  turno de prueba no existe para afuera. Las dos cuentas de
  «Ver como» nacen marcadas.
- **Panel de admin** con métricas del dashboard, estadísticas de suscripción/
  MRR y **cuentas de prueba** (trabajador/comercio) creables desde ahí.
  «Métricas» compara los últimos 7 o 30 días con el período anterior, muestra
  las altas por origen (el código del link o, sin código, la red) y rol (#650) y la **serie semanal** de lunes a domingo
  con CSV para el reporte y el deck (M7, #677). **Pedidos para ya** (2026-12-28):
  de los turnos publicados a 6 horas o menos de su inicio, cuántos quedaron
  confirmados en 10, 30 y 60 minutos y cuántos no se cubrieron; el porcentaje
  es sobre todos los pedidos, no sólo sobre los cubiertos. Las
  cuentas sintéticas se excluyen de las métricas a propósito, y de las de
  cobertura también los turnos que vencieron con la cuenta del comercio
  suspendida (ADR-0024, actualización 2026-11-18). En la ficha de
  una cuenta suspendida, **«Cerrar turno»** marca la salida o cierra un turno
  ya empezado en nombre de esa cuenta, con registro; el push sale sólo a la
  parte activa (decisión 21, ADR-0024).
- **Design system con tema explícito** (#317/#318): `lib/theme.tsx` es la
  única fuente de verdad y siempre escribe `data-theme="dark"|"light"`. **La
  app no se oscurece sola**: "Sistema" resuelve a claro, por decisión de
  identidad. El oscuro es una elección explícita del usuario, y desde v5.0
  (#345) es un **modo oscuro real**: el lienzo también se oscurece
  (`#17130f`), no sólo las tarjetas.


- **Email sin confirmar** (2026-12-19): no se borra ni se desactiva ninguna
  cuenta por no confirmar. Sin confirmar se entra, se completa el perfil y se
  mira; **no se publica** (turno ni evento) **ni se postula**: el servidor
  responde 403 `email_not_confirmed` y la app muestra el aviso con «Reenviar
  mail». Adentro de la app hay una banda arriba mientras falte confirmar. La
  regla sólo frena a quien el mail de confirmación **le salió alguna vez**
  (`users.confirmation_sent_at`): si no salió por el cupo de mails o porque el
  envío falló, la cuenta opera igual y la pasada diaria (9:00) se lo manda
  cuando hay cupo. Las cuentas anteriores al cambio quedaron sin marca: no se
  frenaron de golpe y reciben la confirmación de a pocas por día. Recordatorios
  por mail a los 3 y a los 7 días de esa confirmación, uno de cada uno, con la
  prioridad más baja del tope (`EMAIL_DAILY_LIMIT_RECORDATORIO`, 30) y un
  máximo de 20 mails por pasada. Las cuentas de Google nacen confirmadas.
  La pasada reintenta primero las confirmaciones que nunca se intentaron; una
  dirección que el proveedor rechaza (4xx de validación) pasa al final de la
  fila y al tercer fallo no se insiste más (esa cuenta sigue operando y puede
  pedir «Reenviar mail»). Un día sin cupo, o con el proveedor caído (red,
  timeout, 5xx, 429), no cuenta como fallo y corta las confirmaciones de ese
  día. Los 20 de la pasada son intentos: cuentan las confirmaciones que
  llegaron al proveedor (hayan salido o no) y los recordatorios.
- **Corregir un mail mal escrito** (2026-12-28): quien se registraba con
  `gmial.com` creaba la cuenta, el mail de confirmación salía a una dirección
  que no existe y no tenía cómo arreglarlo. Ahora hay dos cosas. En el
  registro, al salir del campo, la app sugiere el dominio bien escrito
  («¿Quisiste decir ana@gmail.com?», con «Corregir»); avisa, no frena. Y con
  la cuenta creada, **mientras el email no esté confirmado**, la dirección se
  corrige desde la banda de arriba (se toca la dirección), desde la
  bienvenida y desde el cartel que frena publicar o postularse: una hoja pide
  la dirección nueva y la contraseña, y el mail de confirmación sale a la
  nueva (`POST /auth/me/email`). Los enlaces que salieron a la dirección
  anterior dejan de confirmar: cada enlace lleva la «versión» de la dirección
  para la que salió (`users.email_version`, migración 0090). Con el email ya
  confirmado, o en una cuenta de administración, compartida o de Google, no
  se corrige desde la app (se escribe a hola@oido.com.ar). Topes: 3
  correcciones por día por cuenta, 10 intentos por hora (la contraseña no se
  prueba sin fin) y los 5 enlaces por día de siempre. Si la dirección nueva
  ya tiene una cuenta, se dice, pero sólo a quien puso bien su contraseña.
- **Quién puede buscar personas y con qué nombre las ve** (2026-12-28): antes
  alcanzaba con registrarse como comercio para listar a todas las personas
  disponibles con nombre y apellido, foto y zona. Ahora «Buscar personas»
  pide **el mail confirmado y el perfil del local creado** (con la misma
  salvedad que publicar: a quien el mail nunca le pudo salir no se la frena);
  sin el mail confirmado la pantalla lo dice y no pide la lista, y sin el
  perfil del local dice «Falta el perfil de tu local» y lleva a crearlo. Abrir la
  ficha de alguien con quien no hubo trato pide lo mismo. Y **el nombre
  completo se ve sólo cuando hubo trato**: la persona se postuló a un turno
  de ese comercio, el comercio la invitó o la tiene (o tuvo) asignada; si no,
  el nombre de pila («Ana»). Vale para «Buscar personas», la ficha,
  «Recomendados» de un turno y los favoritos; la administración ve el nombre
  completo, y otra persona que trabaja ve el de pila. Invitar y asignar los
  hace el comercio solo, pero le avisan a la persona y tienen tope por día
  (ADR-0046). Topes por cuenta: 30 búsquedas cada 10 minutos y 200 por día;
  60 fichas sin trato cada 10 minutos y 300 por día (las de quien se postuló
  no cuentan). El tope no impide recorrer la lista, que con pocas búsquedas
  se ve entera: frena a quien la pide sin parar. La búsqueda acepta hasta 50
  por pedido y 100 km de radio, que es lo que usa la pantalla.
- **El nombre del titular no está en la ficha pública del comercio**
  (2026-12-19): `GET /companies/{id}` muestra sólo el nombre del comercio. El
  nombre de la persona titular de la cuenta (`owner_full_name`, «A cargo de
  …») viaja sólo al propio comercio, a la admin y a quien trabaja y está
  **asignado o confirmado en un turno vigente** de ese comercio (desde que lo
  eligen hasta que el turno se cierra; con el turno finalizado, pagado,
  cancelado o rechazado deja de verlo). Al resto le llega nulo y la ficha no
  muestra el renglón. «Vigente» es por estado del turno, no por fecha.
  El aviso de chat «Nuevo mensaje de …» de un mensaje del comercio lleva el
  nombre del comercio, nunca el del titular. Regla en `backend/app/modules/company/api/routes.py`
  (`_sees_owner`) y `company/api/dependencies.py` (`AssignedWorkerRelation`).
- **Plazo de revisión de identidad: 48 horas hábiles** (2026-12-19). Al enviar
  DNI y selfie (y el comercio su constancia) la pantalla dice «La revisión
  tarda hasta 48 horas hábiles (de lunes a viernes)», y lo repite mientras
  está en revisión. Si el plazo pasa y sigue en revisión, la tarjeta avisa la
  demora en vez de repetirlo («Estamos tardando más de lo normal…»,
  `review_overdue` en `/identity/me`, 2026-12-29). No se promete nada más: ni
  aprobación automática ni compensación. Horas hábiles = las de lunes a viernes en hora de Argentina;
  **los feriados cuentan como hábiles** (simplificación). Única definición:
  `backend/app/modules/verification/domain/review_deadline.py`; la API la
  manda en `review_business_hours` (`/identity/me`). En la cola de la admin
  cada verificación trae `review_due_at` y `overdue`, la pantalla la marca
  «Vencida», el resumen dice cuántas son y el mail diario de las 9 también.
  El orden de la cola no cambió (primero quien ya se postuló).

## Deuda conocida viva (no reabrir sin necesidad)

Catálogo completo y priorizado en [docs/TECH_DEBT.md](../TECH_DEBT.md);
patrones de bugs ya resueltos (para no reintroducirlos) en
[docs/BUGS.md](../BUGS.md). Lo más relevante para no sorprenderse:

- **Passkeys (WebAuthn) diseñado, no construido** — ver arriba y
  `docs/reference/ACCESO_MODERNO.md` Feature 3 para el diseño completo antes de
  arrancar (entidad, endpoints, migración, tests con Virtual Authenticator).
- **Pagos reales (TECH_DEBT P4)**: la mensualidad al comercio sigue siendo un
  placeholder sin cobro real, con el enforcement apagado para la beta.

