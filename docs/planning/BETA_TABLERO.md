# Salida a beta — tablero

> **Para qué sirve:** que cualquier sesión (o persona) sepa qué está hecho, qué
> está en curso y qué falta, sin releer conversaciones ni volver sobre lo
> hecho. **Se edita en el lugar, en el mismo PR que cambia el estado de una
> fila.** El detalle de cada hallazgo (pasos para reproducirlo, capturas,
> archivo y línea) no vive en este repo, que es público: está en el tablero
> privado de la etapa 1, https://claude.ai/artifact/Fg8FYTDexBaVDi49rCZ1Rh.

**Meta:** que un comercio real publique un turno y un trabajador real lo cubra
en menos de 10 minutos, sin trabarse ni confundirse y sin que nada se vea
descuidado.

**Estados:** ✅ en `main` · 🔵 PR abierto · 🟡 diseñado, sin empezar ·
⏸️ espera una decisión de Julieta · ⚪ sin empezar.

## Etapas

| # | Etapa | Estado |
|---|---|---|
| 1 | Probar de punta a punta, sin arreglar | ✅ cerrada: 142 hallazgos (3 bloqueantes, 79 graves, 60 menores). Entorno de prueba (`tools/e2e-local/`) y estado escrito en #527 |
| 2 | Arreglar: bloqueantes, después graves | en curso (ver abajo) |
| 3 | Que nada se vea descuidado (los 60 menores y lo que salió de las revisiones) | ✅ cerrada el 2026-11-17: grupos A a N, las diez decisiones de Julieta, M6 y los pendientes de las tres tandas (ver abajo) |
| 4 | Identidad, marca e isotipo | ✅ cerrada el 2026-11-24: la app entera en la dirección suave (ADR-0028, #725) y la landing queda como está, con el relieve (decisión de Julieta). Historia de la etapa: Shrikhand y ámbar (2026-11-17), el ícono «el pinche con oído» (2026-11-18) y la landing híbrida (2026-11-18) |
| 5 | Lista de salida a beta | 🔵 escrita el 2026-11-19 (ver «Etapa 5: lista de salida a beta»): lo de código está (TypeScript 7 incluido); falta lo de Julieta para el día que abre. Detalle original: (incluye la medición de los KRs: ver «Antes de abrir: medir la beta»; y pasar a TypeScript 7, el compilador en Go: PR aparte que sube `typescript` de 6 a 7 y corre tsc, lint, build y e2e; si ESLint con tipos se traba hasta la 7.1, ESLint sigue con TypeScript 6 mientras tanto. Decidido por Julieta el 2026-11-17) |
| 6 | SEO y GEO | 🔵 base técnica hecha el 2026-11-26 (ver «Etapa 6: SEO y GEO»); falta el contenido y lo de Julieta |

## Etapa 2

### Bloqueantes (3 de 3 en `main`)

| Qué | Estado |
|---|---|
| Pago con confirmación | ✅ #531 |
| El chat es del comercio con la persona asignada | ✅ #532 |
| Volver a postularse | ✅ #533 |

### Reporte externo de pruebas (9 de 9 en `main`)

| Reporte | Qué | Estado |
|---|---|---|
| BK-8D3E8C5C491E | Reintentar «Publicar» no crea otro turno (cubre U010 y U011) | ✅ #534 |
| BK-ACA2748DAFE3 | Ganancias sin tope de 500 turnos | ✅ #535 |
| BK-670B15B8C122 | Verificación enviada dos veces | ✅ #536 |
| BK-676ABE51EF2C | Guardar una parte del perfil no pisa el resto (cubre U053) | ✅ #540 |
| BK-0C3A2D8D7EE2 | Escape cierra una sola ventana | ✅ #541 |
| BK-8E9CFE08111D | Candidatos: error de carga no es «nadie se postuló» | ✅ #542 |
| BK-9FB6E2BC2226 | Avisos al celular: son de la cuenta con la sesión abierta | ✅ #545 |
| BK-7DCC7E4AB945 | Las claves para no repetir un pedido se pierden al recargar | ✅ #584 |
| BK-898A15047291 | «Pagado hasta» queda viejo con la pestaña abierta | ✅ #570 |

### Graves, agrupados por causa (un grupo, un PR)

De 79 graves: 73 ya están en `main` (los marcados ✅ abajo, más U010, U011 y
U053, que entraron con el reporte externo); U094 y U137 quedan diferidos
(dependen del tope del plan, que está apagado en la beta). El grupo G4
(U021, U123 y uno más) entró el 2026-11-18.

Los grupos 🟡 tienen su diseño (qué se cambia, dónde, qué se prueba, en qué
orden y quién) en [`BETA_DISENO_GRAVES.md`](./BETA_DISENO_GRAVES.md), con el
mismo número de grupo (G1 a G27) que la columna «Dónde / nota».

**Tanda 1**

| Hallazgos | Qué es | Estado | Dónde / nota |
|---|---|---|---|
| U032, U033 | Un turno reabierto (por rechazo, baja o ausencia) aparece en el Inicio, pero al abrirlo o compartirlo dice… (y 1 más de la misma causa) | ✅ en `main` | #537 |
| U015 | El aviso «Turno cerca tuyo» no lleva al turno: con Inicio abierto, tocarlo no hace nada | ✅ en `main` | #538 |
| U070 | Los avisos al celular salen sin margen de espera: si el celular no tiene señal en ese instante, el aviso pu… | ✅ en `main` | #539 |
| U009 | El aviso «Completamos todo…» tapa el botón «Publicar turno» unos 3 segundos | ✅ en `main` | #544 |
| U063, U085 | Inicio, Buscar y Mapa traen los 50 turnos más recientes de todo el país, sin filtrar por distancia: con más… (y 1 más de la misma causa) | ✅ en `main` | #547 |
| U058 | Evento: se publican turnos sin zona («Ubicación a confirmar») y los trabajadores cercanos no reciben aviso | ✅ en `main` | #546 (prueba en la app hecha el 2026-11-13) |
| U013, U014, U016 | El panel del comercio y la lista de candidatos no se actualizan solos (postulante nuevo, confirmación, rech… (y 2 más de la misma causa) | ✅ en `main` | #560 (prueba en la app hecha el 2026-11-14) |
| U080 | Al reabrirse un turno por ausencia nadie recibe un aviso nuevo y, si ya empezó, tampoco vuelve al feed | ✅ escrito y revisado, rama `claude/u080-reofrecer` | se reofrece como urgente si le quedan ≥ 2 h, sale de la oferta con menos de 2 h, y se paga lo que resta desde la llegada (decisiones 4, 16, 18 y 19; ADR-0015 y ADR-0008, migración 0053) |

**Tanda 2**

| Hallazgos | Qué es | Estado | Dónde / nota |
|---|---|---|---|
| U004, U005 | Dos toques en «Llegué» marcan también «Me fui»: el turno queda terminado al llegar (y 1 más de la misma causa) | ✅ en `main` | #552 |
| U006, U007, U008 | En celular, dos toques en «Continuar» del paso de pago publican el turno sin mostrar el último paso (y 2 más de la misma causa) | ✅ en `main` | #567 (prueba en la app hecha el 2026-11-14) |

**Tanda 3**

| Hallazgos | Qué es | Estado | Dónde / nota |
|---|---|---|---|
| U019 | Marcar la llegada más de 15 min antes cuenta como impuntual: «Puntualidad 0 %» | ✅ en `main` | #549 |
| U020 | Quien todavía no tiene reseñas ni pagos aparece con «★ 0,0», «Puntualidad 0 %» o «Pago a tiempo 0 %» en rojo | ✅ en `main` | #551 |
| U079 | «No se presentó» se ofrece y se aplica sobre un turno que todavía no empezó, y penaliza al trabajador | ✅ en `main` | #550 |
| U081 | Se puede cancelar un turno cuyo trabajador ya terminó de trabajar (check-out hecho) | ✅ en `main` | #632 · con la salida marcada no se cancela: el comercio finaliza y paga ([ADR-0007](../adr/ADR-0007-no-show-y-cancelacion-tardia.md), actualización 2026-11-18) |
| U082, U089 | Ausencia automática: al trabajador le dice «El comercio marcó que no te presentaste» y al comercio «sin que… (y 1 más de la misma causa) | ✅ en `main` | #562 |
| U076, U077, U078 | Cancelar un turno con postulantes no le avisa a nadie (y 2 más de la misma causa) | ✅ en `main` | #553 |
| U021, U123 | Quien retiró, rechazó, canceló o faltó sigue en la lista de postulantes con «Asignar», sin ninguna marca (y 1 más de la misma causa) | ✅ en `main` | #629 · G4, [ADR-0026](../adr/ADR-0026-postulacion-desasignada.md): estado `desasignada` con su motivo |

**Tanda 4**

| Hallazgos | Qué es | Estado | Dónde / nota |
|---|---|---|---|
| U038 | El perfil del comercio muestra «Identidad verificada» con sólo confirmar el mail (incluso con la constancia… | ✅ en `main` | #561 |
| U090, U108 | El sello «Comercio verificado» no aparece en el feed ni en Buscar; sólo en el detalle del turno (y 1 más de la misma causa) | ✅ en `main` | #561 |
| U072 | El trabajador apaga «va en camino» y el comercio lo sigue viendo «en camino» hasta que marca la llegada | ✅ en `main` | #633 · apagar borra la posición también para el comercio ([ADR-0014](../adr/ADR-0014-ubicacion-en-tiempo-real.md), actualización 2026-11-18); texto de `/privacidad` aprobado por Julieta, versión `2026-11-18-1` |
| U023, U097, U095 | Se puede asignar a un trabajador suspendido: el turno queda «Esperando que confirme» para siempre (y 2 más de la misma causa) | ✅ en `main` | #572 (ADR-0024; revisión independiente y prueba en la app hechas el 2026-11-14) |
| U112, U096 | Con la sesión vencida a mitad de publicar sólo sale «No autorizado» y la app no lleva a ingresar (y 1 más de la misma causa) | ✅ en `main` | #559 (prueba en la app hecha el 2026-11-14) |
| U114, U115 | Si el servidor tarda en despertar al abrir la app, la persona con sesión ve la cabecera de visitante («Ingr… (y 1 más de la misma causa) | ✅ en `main` | #559 (prueba en la app hecha el 2026-11-14) |

**Tanda 5**

| Hallazgos | Qué es | Estado | Dónde / nota |
|---|---|---|---|
| U030, U031 | Los errores de validación salen como «Error inesperado» (mail sin dominio, texto corto, cantidad 51, mensaj… (y 1 más de la misma causa) | ✅ en `main` | #571 (prueba en la app hecha el 2026-11-14) |
| U028, U029 | Mensajes de error con la fecha en formato técnico y tres horas corrida («el turno empieza el 2026-11-13T16:… (y 1 más de la misma causa) | ✅ en `main` | #569 (prueba en la app hecha el 2026-11-14) |
| U138, U139 | Registrarse cuando la conexión ya llegó al límite de ingresos: la cuenta se crea, la pantalla dice «Demasia… (y 1 más de la misma causa) | ✅ en `main` | #574 (revisión independiente y prueba en la app hechas el 2026-11-14) |
| U093 | «Mi plan» con el cobro apagado: «9 de 5 turnos usados», «Alcanzaste el límite», «cambiá por $20.000/mes», a… | ✅ en `main` | #570 (prueba en la app hecha el 2026-11-14) |

**Tanda 6**

| Hallazgos | Qué es | Estado | Dónde / nota |
|---|---|---|---|
| U034, U035 | Si se corta la bienvenida (recarga, atrás, cerrar) la cuenta queda sin perfil y nada guía a completarlo; el… (y 1 más de la misma causa) | ✅ en `main` | #578 (revisión independiente y prueba en la app hechas el 2026-11-14) |
| U036 | Al elegir una dirección del buscador, la lista se vuelve a abrir y tapa el mapa y el pin | ✅ en `main` | #564 |
| U055, U056, U060 | Se puede publicar un turno con fecha pasada (queda «No cubierto» a los segundos), de 5 minutos o de 30 horas (y 2 más de la misma causa) | ✅ en `main` | #575 (revisión independiente y prueba en la app hechas el 2026-11-14) |
| U057, U135 | «Describí el turno» con la IA lenta pisa lo que la persona ya cargó a mano (y 1 más de la misma causa) | ✅ en `main` | #584 (prueba en la app hecha el 2026-11-16; cuatro revisiones independientes hechas el 2026-11-16; suite e2e completa en verde) |
| U062 | Quien llega por un link (compartido o interno) y tiene que entrar o registrarse no vuelve a donde iba | ✅ en `main` | #565 (prueba en la app hecha el 2026-11-14) |
| U054 | Con las notificaciones bloqueadas o si fallan, el interruptor de push no hace nada ni explica por qué | ✅ en `main` | #573 (revisión independiente y prueba en la app hechas el 2026-11-14; el permiso concedido no se puede probar sin pantalla) |

**Tanda 7**

| Hallazgos | Qué es | Estado | Dónde / nota |
|---|---|---|---|
| U064, U104 | En compu, en Buscar y en el Mapa no se puede abrir el detalle del turno: uno se postula sin ver la descripc… (y 1 más de la misma causa) | ✅ en `main` | #579 (revisión independiente y prueba en la app hechas el 2026-11-14) |
| U065, U024, U025 | En Matches → Postulaciones las tarjetas no dicen de qué comercio es cada turno (y 2 más de la misma causa) | ✅ en `main` | #568 (prueba en la app hecha el 2026-11-14) |
| U069 | En «Descubrir rápido», deslizar la tarjeta abre el detalle en vez de pasar al siguiente | ✅ en `main` | #583 (prueba en la app hecha el 2026-11-16; revisión independiente hecha el 2026-11-16; probado con e2e en Chromium real, gesto a 390 px) |
| U105 | Mapa en celular: la hoja de tarjetas tapa los pines; al abrir sólo asoma la punta de un pin | ✅ en `main` | #582 (prueba en la app hecha el 2026-11-16; tres revisiones independientes hechas el 2026-11-16; probado con e2e: hoja a 390 px y cruce a 1280 px) |
| U071 | Mapa «va en camino»: el encuadre no sigue al trabajador y el punto queda cortado; a más de ~3 km no se ve n… | ✅ en `main` | #581 (prueba en la app hecha el 2026-11-16; revisión independiente hecha el 2026-11-16; probado con e2e en Chromium, sin el arnés: «va en camino» necesita una ubicación que se mueva) |
| U073 | «Buscar trabajadores cerca» no parte del local: mide desde el Obelisco o desde donde esté el celular | ✅ en `main` | #585 (prueba en la app hecha el 2026-11-16; revisión independiente hecha el 2026-11-16; probado con e2e: con local, sin local, perfil en 500 y trabajador) |
| U026, U075, U124 | En celular, con un nombre largo la tarjeta de candidato se sale de la pantalla y «Asignar» queda afuera (y 2 más de la misma causa) | ✅ en `main` | #566 (prueba en la app hecha el 2026-11-14) |
| U083, U086 | El contador del evento «N/M cubiertos» no baja al cancelar y cuenta cancelados y asignados sin confirmar (y 1 más de la misma causa) | ✅ en `main` | #577 (revisión independiente y prueba en la app hechas el 2026-11-14; en el arnés las cuentas nuevas no reciben avisos de cercanía, los cubren los tests) |

**Tanda 8**

| Hallazgos | Qué es | Estado | Dónde / nota |
|---|---|---|---|
| U125, U126, U127 | «Urgentes sin cubrir» en la portada del admin cuenta urgentes de cualquier día, no sólo de hoy (y 2 más de la misma causa) | ✅ en `main` | #580 (revisión independiente y prueba en la app hechas el 2026-11-14) |
| U128 | Los tickets no se pueden reabrir, y un mensaje del admin en un ticket cerrado le llega a la persona sin que… | ✅ en `main` | #576 (revisión independiente y prueba en la app hechas el 2026-11-14) |

### Lo que salió de las revisiones y no tiene hallazgo propio

- `POST /shifts/events` no tiene clave de idempotencia: un reintento publica
  el evento dos veces (G25, #577).
- En el contador del evento, «no cubierto» sigue sumando al total (G25, #577).
- ✅ El mismo patrón «un error de carga se muestra como lista vacía» en Inicio,
  Buscar, Matches, Mapa y la bandeja del admin (`ErrorState`, PR #758).
- El alta del comercio: reentrar y «Omitir por ahora» pisa el perfil.
- El asistente cuenta turnos sobre los 200 más nuevos.
- ✅ Falta una pantalla de error general de la app (`app/error.tsx`, PR #758).
- «Compartir» no aparece en un turno reabierto.
- «Ver mis turnos» lleva a «Matches»: nombres distintos en celular y escritorio.
- A 390 px el cartel «Viendo como…» del admin no muestra el nombre.
- ✅ Avisos al celular: que el cierre de sesión borre el dispositivo en el
  servidor (cierra la sesión vencida, el token vencido y las dos pestañas).
  Hecho el 2026-11-18: baja sin sesión con reintento, borrado al suspender y
  barrido diario de las cuentas con las sesiones revocadas; Julieta aprobó
  el merge con el barrido, que borra registros de producción.
- ✅ Panel del comercio con un turno sin coordenadas: con la persona ya en
  viaje seguía diciendo «Te avisamos cuando salga para allá» y no mostraba
  nada. Ahora dice que va en camino y, sin mapa, la última señal (2026-11-18).
- Un turno suelto todavía se puede crear sin zona por la API.
- El aviso flotante queda debajo del velo de un diálogo abierto.
- PR viejo #421 (links de turnos reabiertos): quedó pisado por #537; cerrarlo
  o rescatar lo de «Compartir».
- Formulario de evento: después de tocar «Cambiar» no hay forma de volver a
  «mi local» sin recargar (prueba en la app de #546).
- Mapa del trabajador sin permiso de ubicación: mide desde el centro de
  Buenos Aires aunque el perfil sea de otra provincia; y el fondo del mapa
  queda claro en el tema oscuro (prueba en la app de #547).
- Con «Estoy acá» lejos de la zona, el subtítulo del Inicio deja un punto
  colgado.
- El pin de trabajador en el mapa del comercio usa letra blanca fija
  (`WorkerMarker.tsx`), contra la regla de diseño.
- Plurales sin singular: «1 turnos», «1 turnos publicados», «1 eventos».
- Con sesión de trabajador la app pide `/favorites` y con la de comercio
  `/applications/mine`: el servidor responde 403 (no se ve en pantalla).
- Tras abrir un diálogo de confirmación, durante 1 segundo sus botones se ven
  deshabilitados (es la guarda del toque de más, #552 y #567); un toque
  rápido ahí no hace nada.
- Grilla del Inicio a 1280 px: con un comercio de nombre largo, la cabecera
  de la tarjeta («Parrilla y Vermute… Urgente…») se encima (prueba en la app
  de #567).
- Render publica cada commit de `main` sin esperar al CI: un commit con el CI
  en rojo llega igual a producción (pasó el 2026-11-13, con el código bien y
  un test mal; #555).
- Postular y asignar: si falla el guardado del aviso, la acción queda hecha
  pero la respuesta es un error (salió de la revisión de #553).
- La puntualidad ya guardada de quien llegó temprano antes de #549 no se
  recalculó (es un promedio guardado; tocar datos de producción se pregunta).
- Evento: no existe cancelar varios turnos a la vez; quien se postuló a tres
  recibe tres avisos de cancelación.
- El comercio no recibe ningún aviso cuando el trabajador marca la llegada:
  el panel lo muestra recién con la consulta de «va en camino» (cada 30 s;
  23 s en la prueba en la app de #568). Sumar el aviso es decidir quién
  recibe qué.
- «Mis turnos» con el cartel «¡Turno confirmado!» abierto no se actualiza
  hasta cerrarlo (a propósito, para no pisar un diálogo): si el comercio
  cancela justo ahí, debajo queda «Llegué» hasta tocar «Entendido».
- Campanita: si el WebSocket se cae dos veces en menos de 30 segundos, la
  segunda reconexión no vuelve a pedir las pantallas (tope contra el bucle
  de recargas; salió de la revisión de #560).
- Al pasar del registro al ingreso y volver («Ingresá» / «Creá una») se
  pierden el rol y el plan que venían en la dirección (ya pasaba; la vuelta
  `next` sí se conserva desde #565).
- A 320 px (prueba en la app de #566): en candidatos la pestaña activa
  «Recomendados (10)» sobresale ~9 px de su carril, y en «Turnos en vivo» el
  selector corta «Escalad…» (se puede deslizar). La página no se ensancha.
- ✅ El comercio no recibe un aviso propio cuando una persona confirmada falta:
  se entera por el panel, o por el aviso de «no cubierto» si no consigue
  reemplazo (salió de #562; sumarlo es decidir quién recibe qué, va con U080).
  Resuelto con U080: el aviso de reapertura le dice qué pasó y qué hizo la
  app con el turno.
- ✅ Un turno con la salida marcada que el comercio nunca cierra queda «en
  marcha» para siempre: la persona ve «Esperando que el comercio cierre el
  turno» y no puede calificar ni verlo en sus ganancias. No hay recordatorio
  ni cierre automático (salió de la revisión de U081; antes pasaba igual, y
  cancelar no era una salida buena). Decidido el 2026-11-18 (decisión 24:
  recordatorio a las 24 horas y cierre automático a las 72). Hecho: el
  scheduler le recuerda al comercio a las 24 h y lo cierra solo a las 72 con
  la puntualidad de la llegada (ADR-0008, act. 2026-11-18).
- El detalle de un turno cancelado por la suspensión del comercio dice «El
  comercio canceló este turno.» (el aviso sí es neutro; #572).
- «Descubrir rápido»: el toque y el arrastre de la tarjeta sólo se cubren con
  e2e; no hay test unitario del gesto (jsdom no dispara los de motion; salió
  de la revisión de #583).
- Asistente de publicar (#584): el formulario de evento (`/shifts/new-event`)
  todavía no guarda el borrador ni el paso; y el botón «Atrás» de la
  pantalla agrega una entrada al historial, así que «Atrás» del navegador
  después de usarlo vuelve al paso que se dejó.
- Mapa del trabajador: si la hoja cambia de altura mientras la cámara se
  mueve, el encuadre se acomoda de golpe al terminar el movimiento (no se
  desliza); y los grupos de pines cuentan con `getBounds()`, que no descuenta
  la hoja (salió de #582).
- Admin: la tarjeta «Urgentes sin cubrir» cuenta los urgentes abiertos que
  empiezan hoy (día argentino), pero la lista a la que lleva
  (`/admin/en-vivo?filtro=urgentes`) muestra también asignados y de otros
  días: los números pueden no coincidir (salió de la revisión de #580).

- G15 (#584), visto en la prueba en la app: si la persona pone el inicio a
  mano y la IA lenta propone otro día, la IA completa sólo el fin y queda
  antes del inicio. La pantalla lo marca («El fin tiene que ser después del
  inicio») y no deja seguir, así que no se publica nada roto.
- «Buscar trabajadores cerca» (#585) en celular, comercio sin local: con la
  hoja baja, el botón «Completar ubicación» del cuerpo queda detrás de la
  barra inferior. El link del encabezado sí se alcanza.
- Mapa del trabajador (#582): con la hoja estirada al máximo, tapa los pines.
  Es lo esperable al agrandarla a propósito; se anota por si molesta.

### Hallazgos nuevos de la prueba en la app (2026-11-14)

- ✅ **Grave: el pago con coma se multiplicaba por 100** (#590). «15000,50»
  publicaba $1.500.050. Ahora el monto es en pesos enteros: campo de texto
  con teclado numérico, el punto separa miles, la coma es decimal y se
  redondea al peso, y al salir se ve «15.001» (`lib/pesos.ts`,
  `components/ui/PesosInput.tsx`, en publicar y en el evento). Falta mirarlo
  en un celular real con teclado en castellano.
- **Menor: la distancia de «Llegué» sale en metros crudos** («estás a 274732
  metros»): conviene kilómetros arriba de 1000 m (#569).
- **Menor: en «Editar perfil», «años de experiencia» mayor a 80** frena con el
  aviso nativo del navegador (en inglés en algunos), no con uno propio.

### Para revisar con Fable (anotado el 2026-11-14)

La sesión del 2026-11-14 siguió con Opus 5.5 cuando se acabó el cupo de
Fable. Lo que sigue quedó para hacerlo o revisarlo con Fable, porque cambia
el modelo del dominio, un ADR vigente o un texto legal:

- ✅ **G4** (U021, U123): estado nuevo `desasignada` de la postulación, con
  migración (0051). Hecho el 2026-11-18 (#629,
  [ADR-0026](../adr/ADR-0026-postulacion-desasignada.md)).
- **U080, U081 y U072** (decisiones 2, 3, 4 y 16). Al 2026-11-18:
  - ✅ **U081** en `main` (#632, ADR-0007 actualizado).
  - ✅ **U072** en `main` (#633; migración 0052, ADR-0014 actualizado,
    versión legal `2026-11-18-1`; Julieta aprobó el texto, decisión 20).
  - ✅ **U080** en `main` (#647; ADR-0015 y ADR-0008 actualizados,
    migración 0053; se reofrece con más de 2 horas y 15 minutos de horario;
    un turno común confirmado tarde se sigue midiendo desde el inicio). El diseño: marca
    `reoffered_at` en el turno; el Inicio, la página pública y postularse lo
    aceptan mientras le queden 2 horas de horario (decisión 19, subida a 2
    horas el mismo día); «no cubierto» pasa a cuando le quedan menos de 2
    horas; aviso urgente a quienes están cerca y aviso al comercio cuando
    falta alguien confirmado; para quien lo toma ya empezado, recordatorio,
    ausencia y puntualidad se miden desde que confirmó, no desde el inicio;
    el pago se prorratea desde la llegada (valor por hora en el aviso, monto
    fijo al llegar, y las ganancias del trabajador usan ese monto). Cambia
    el ADR-0008 y el ADR-0015. La próxima migración libre es la 0065.
- **Decisiones 21, 22 y 24** (2026-11-18): tres reglas nuevas, un PR cada
  una, con su ADR.
  - ✅ **21** (cerrar turno desde el admin): hecho el 2026-11-18 (ADR-0024
    actualizado, migración 0058). La ficha de la cuenta suspendida muestra
    «Cerrar turno» en sus turnos empezados; a la cuenta suspendida el aviso
    le queda guardado en la app, sin push, como el resto.
  - ✅ **22** (los turnos ocultos vencen sin aviso y fuera de las métricas de
    cobertura): en `main` (#649; ADR-0024 y ADR-0015 actualizados).
    Para que lo sepa Julieta: la marca toma el estado de la cuenta **cuando
    el turno vence**; un turno que estuvo a la vista sin cubrirse y cuyo
    comercio se suspende ya empezado también sale de las métricas (caso raro).
  - ✅ **24** (recordatorio a las 24 h y cierre automático a las 72): #651
    (ADR-0008 actualizado, migración 0056). Marcar pagado después del cierre
    automático sigue contando como pago tardío, y los avisos lo dicen antes
    (Julieta, 2026-11-18).
- **P1 a P5**, las mejoras de producto aprobadas. Sin empezar: van en una
  sesión nueva, en el orden del tablero.
- ✅ **Una segunda mirada a G6** (cuentas suspendidas, ADR-0024), hecha el
  2026-11-18: 2 graves y 7 menores verificados, nada bloqueante. Seis
  arreglados en #636 (los postulantes que quedaban rechazados para siempre
  si fallaba la reapertura; `/assign` dejaba averiguar si alguien está
  suspendido; el socket de avisos y los push seguían saliendo; «Mis
  postulaciones» mostraba el turno oculto; el asistente de IA encontraba al
  postulante suspendido; se le podía escribir por chat, decisión 23) y uno
  en #629 (el aviso «N postulantes» contaba a los suspendidos). La decisión
  21 quedó hecha el 2026-11-18; la 22, en su PR.
- **Pasada por clase de error**: hecha la auditoría el 2026-11-19; los
  hallazgos verificados y su estado, en la sección siguiente.
- **«Mi plan» con el cobro prendido y el tope apagado** (una configuración
  intermedia que la beta no usa): la tarjeta dice «Durante la beta no hay
  tope» y el subtítulo de los planes habla del cobro (salió de la revisión de
  #570).

### Pasada por clase de error (2026-11-19)

Un agente por clase sobre turno, postulación, sesión, pagos y avisos; cada
hallazgo lo intentó refutar otro agente antes de entrar acá, y casi todos
tienen un test que fallaba con el código de ese día. El detalle (escenario,
archivo y línea, test) no vive en este repo, que es público. Los arreglos van
agrupados por causa, un PR por grupo. Prefijos: CON concurrencia e
idempotencia, PRI privacidad entre roles, VIE estado viejo con la pestaña
abierta, SES sesión, ESC escrituras que pisan otros datos, FEC fechas y zona
horaria.

| Grupo (causa) | Hallazgos | Severidad | Estado |
|---|---|---|---|
| Datos de otra persona en la vista del trabajador | PRI-01 (la ausencia de quien tuvo el turno antes), PRI-05 (cuándo se le pagó a otra persona) | menor | ✅ #661 |
| Pin desplazado del trabajador (se podía deshacer conociendo un punto real de la persona) | PRI-02 | grave | ✅ #665 |
| CV del trabajador y documentos de identidad (archivos con acceso que no vencía) | PRI-03 | grave | ✅ #669; scripts corridos el 2026-12-11 (0 documentos y 0 CV por proteger, 2 archivos viejos borrados); **prueba de los 6 minutos aprobada el 2026-12-11** en producción (el link del CV venció a los 5 minutos; `PENDIENTE_OPERATIVO` 5c). Cerrado |
| Renovación de la sesión sin ventana de gracia ni coordinación entre pestañas | CON-02, CON-03, SES-01 | grave | ✅ #668 |
| Pedidos repetidos (idempotencia de las acciones del turno, duplicados que dan 500) | CON-01, CON-05, CON-12, CON-14 | menor | ✅ #667 |
| Postulación con el estado viejo | VIE-01, CON-04, CON-11 | menor | ✅ #671 |
| Socket y lista de avisos | PRI-04, VIE-04, CON-10, ESC-04 | menor | ✅ #670 |
| Pantallas sin reloj ni relectura | VIE-02, VIE-03, VIE-05 | menor | ✅ #673 |
| Escrituras enteras sin versión (backend) | ESC-01, CON-13, CON-08 | menor | ✅ #674 |
| Formularios que mandan la copia de cuando se abrieron | ESC-02, ESC-03 | menor | ✅ #675 |
| Cobro con Mercado Pago (latente: está apagado) | CON-06, CON-07, CON-09 | menor | ⚪ próxima sesión, antes de prender el cobro |
| Borradores y datos al cambiar de sesión | SES-02, SES-03, SES-04 | menor | ✅ #672 |
| Hora sin zona leída en la zona del celular (borrador de la IA) | FEC-02 | menor | ✅ #673 |
| Decididas el 2026-11-24 (ver «Decisiones tomadas el 2026-11-24») | PRI-06 (queda así en la beta), PRI-07 (corregir `/privacidad`), PRI-09 («Ver como» sólo para mirar) | menor | 🔵 PRI-07 en el PR de textos del 2026-11-27; PRI-09 hecha el 2026-11-27 (sólo lectura en el servidor; falta guardar el registro de usos en una tabla) |
| Configuración, sin código | PRI-08: la cuenta invitada es una sola para todos los que tienen el PIN; se cierra vaciando `GUEST_ACCESS_PIN` (decisión 5) | menor | ⏸️ |

Refutados: VIE-06 (los diálogos «No se presentó» y «¿Ya le pagaste?» no
releen el turno; el dominio impide que la acción caiga sobre otra persona),
FEC-01 (fechas fijas en tests: un fixture congela el reloj del horario) y
FEC-03 («ausencias de hoy» cuenta las marcadas hoy, a propósito).

**Tests de contrato:** ✅ #666. Los mocks de los e2e se arman con
respuestas reales del backend (`frontend/e2e/contrato/`): un test del backend
guarda la forma de cada respuesta y falla si cambia; los specs no pueden
inventar campos. Al migrar 16 specs aparecieron 8 mocks que mandaban cosas
que el backend no manda (un 409 que es 400, `status: "activo"` que es
`"active"`, un tipo de aviso con otro nombre, entre otros).

**Para la próxima sesión** (anotado el 2026-11-19, al cerrar la pasada):

- El cobro latente (CON-06, CON-07, CON-09), antes de prender el cobro: el
  reclamo y la acreditación de un pago en transacciones separadas, un pago
  rechazado y otro aprobado del mismo checkout a la vez, y el arrepentimiento
  que no se reanuda si falla a mitad (el #674 ya cubre el caso de la
  suscripción que pierde la carrera). Y antes de exigir el tope del plan:
  «Rehacer» cancela un turno para publicar otro, así que tiene que mirar primero
  si el plan deja publicarlo ([ADR-0056](../adr/ADR-0056-lo-acordado-no-cambia.md)).
- Seguimientos que dejaron las revisiones, ninguno bloqueante:
  - un access token sigue valiendo hasta 15 minutos después de una
    revocación (también reconecta el socket); atarlo a la sesión es un ADR;
  - un candado por cuenta en la rotación, la ventana de gracia y
    `revoke_all_for_user` cerraría el límite conocido del ADR-0002;
  - el candado de confirmar (CON-11) no cubre asignar ni la reasignación;
  - `workers/[id]`, `companies/[id]`, favoritos y admin siguen sin
    `useLiveRefresh`; el auto-retiro de U123 no refresca la lista del
    comercio;
  - el texto de «Arrepentirme» cuando quedó a medias (caso latente y raro);
  - el PUT del comercio en `/bienvenida` no se revisó contra la copia vieja.
- ✅ El e2e `admin-grupo-m.spec.ts` («Ver como») que fallaba a veces (PR #747 y
  PR #750): la prueba respondía `[]` a `/admin/stats`, «Hoy» hacía
  `undefined.toFixed` y la pantalla caía en el error genérico; pasaba o no según
  qué llegara primero. Ahora responde cifras vacías con su forma real (96
  repeticiones en verde). El `Error: Forbidden` del log no era la causa.
- `/privacidad`: el texto sobre el CV (quién lo ve, cuánto se guarda) está
  propuesto en el ADR-0021; va junto con PRI-07, con una sola subida de la
  versión legal.

### Criterio de Julieta para decidir (2026-11-13)

«Sí a todo lo que sea seguro y mejor para el sistema y su lógica.» Cada
decisión tiene que servir para **cubrir un puesto rápido**, sobre todo en los
turnos urgentes; en los programados con anticipación se puede buscar con más
tiempo el perfil que mejor calza, no sólo el más cercano. El local necesita
estar seguro de que alguien llega en horario.

### Decisiones tomadas el 2026-11-13

Julieta aceptó las recomendaciones de quien coordina. Las que cambian una
regla ya escrita (2, 3, 4 y 10) llevan su ADR antes del código.

- **1.** `/privacidad` suma que el identificador del dispositivo se borra también
   «al cerrar sesión en ese dispositivo». Sube la versión; va junto con el
   texto que salga de la 3, para pedir que se acepte una sola vez.
- **2.** U081: un turno ya trabajado no se cancela. Con la salida marcada, el
   comercio finaliza y paga; un problema va por soporte.
- **3.** U072: «va en camino» se apaga al instante también para el comercio, que
   vuelve a ver «Confirmado».
- **4.** U080: un turno reabierto que ya empezó se reofrece como urgente hasta que
   termine su horario.
- **5.** El ingreso de invitado se apaga en la beta (vaciar `GUEST_ACCESS_PIN` en
   Render: lo hace Julieta o lo pide).
- **6.** #527 se mergea: resolver el conflicto con `main` y marcar el aviso de
   GitGuardian como dato de prueba sin reescribir el historial, después de
   confirmar que el valor no es una clave real.
- **10.** Cuenta suspendida (G6). Comercio: sus turnos abiertos dejan de verse y de
    aceptar postulaciones; los que tienen a alguien asignado o confirmado y
    no empezaron se cancelan con aviso, sin penalidad. Trabajador: sus turnos
    confirmados se reabren y se le avisa al comercio.
- **11.** «Mi plan» mientras no se cobra (G11): el uso sin alarma y «Durante la
    beta no hay tope de turnos»; sin «Alcanzaste el límite» ni la oferta.
- **12.** El trabajador ve en su propio perfil sus cancelaciones y ausencias
    (U089); un mensaje del admin reabre el ticket cerrado (U128); al ingresar
    con la cuenta suspendida se dice a quién escribir, sin el motivo (U095).
- **13.** Quien rechazó, canceló o faltó queda al final de los postulantes, con su
    marca, y se puede volver a asignar; quien retiró su postulación no
    aparece (G4).
- **14.** Avisos: uno al trabajador cuando la app le retira postulaciones por
    confirmar otro turno del mismo horario (U123), y uno solo por evento en
    vez de uno por puesto (U086).
- **15.** Un turno dura entre 1 y 16 horas (G14).
- **7.** Quien marcó la llegada temprano y se tiene que ir antes del inicio puede
   cancelar desde «llegada marcada»; cuenta como cancelación y el turno se
   reofrece.
- **8.** Las cancelaciones tardías de un comercio dejan de viajar a los demás
   usuarios (ninguna pantalla las mostraba). Las sigue viendo el propio
   comercio en su perfil.
- **9.** A los 2 trabajadores de producción sin zona se les avisa con el cartel de
   G12 y un mail.
- **16.** Un turno reofrecido que ya empezó se paga por lo que resta, y el aviso lo
    dice.
- **17.** Puntualidad real (propuesta, §4): puntual es estar a la hora de inicio,
    con 5 minutos de margen sólo para marcar; avisos 10 minutos antes, a la
    hora y a los 5 minutos; si la persona no marcó, el comercio decide («Ya
    llegó», a horario o tarde, o «No llegó»); «No se presentó» desde los 10
    minutos.

Julieta, el mismo día, sobre estas cinco y sobre la propuesta: «Confío en tu
criterio y recomendación con la visión de negocio y producto». Se tomaron las
recomendaciones de quien coordina.

### Decisiones tomadas el 2026-11-18

Julieta aceptó las recomendaciones de quien coordina («todo ok a lo que
recomendaste»). Cada una lleva su ADR, nuevo o actualizado, en el PR que la
implemente.

- **18.** U080, «se paga lo que resta»: se cuenta **desde que el reemplazo
  marca la llegada**. El aviso muestra el valor por hora y el monto queda
  fijo al llegar.
- **19.** U080: un turno reabierto que ya empezó se reofrece sólo si le quedan
  **al menos 2 horas** de horario; con menos, pasa a «no cubierto» (Julieta
  lo subió de 1 a 2 horas el mismo día: nadie toma un turno reabierto por una
  sola hora; también sale de la oferta cuando le quedan menos de 2 horas).
  En el código se reofrece con más de 2 horas y 15 minutos, para que quede a
  la vista al menos un cuarto de hora (sin ese margen, una reapertura justo
  en el límite mandaba avisos urgentes por un turno que se ofrecía segundos).
- **20.** U072: el texto nuevo de `/privacidad` (versión `2026-11-18-1`),
  aprobado: al apagar «va en camino» se borra la posición y el comercio deja
  de verla; «desde dos horas antes»; el identificador del dispositivo se
  borra también al cerrar sesión en ese dispositivo.
- **21.** Un turno ya empezado de una cuenta suspendida: acción de admin
  **«cerrar turno»** (marca la salida y finaliza en nombre de la parte
  suspendida), con registro. Actualiza el ADR-0024.
- **22.** Los turnos ocultos de un comercio suspendido **vencen igual** («no
  cubierto», su horario pasó), pero sin aviso a la cuenta suspendida y fuera
  de las métricas de cobertura. Actualiza el ADR-0024 y el ADR-0015.
- **23.** No se le puede escribir por chat a una cuenta suspendida: el
  mensaje nuevo se rechaza como un chat ajeno; lo ya escrito se puede leer
  (#636).
- **24.** Un turno con la salida marcada que el comercio no cierra:
  **recordatorio al comercio a las 24 horas y cierre automático a las 72**,
  con la puntualidad que ya quedó registrada. Cambia el ADR-0008.

### Decisiones tomadas el 2026-11-24 (las que esperaban a Julieta)

Criterio de Julieta: «siempre lo mejor para el negocio y la seguridad».

- **PRI-06 → se deja así en la beta.** El registro sigue diciendo qué emails
  ya tienen cuenta: Turnstile y el límite de intentos ya frenan la consulta
  masiva, y cambiar sólo el registro agrega fricción sin cerrar la consulta
  (el ingreso y «olvidé mi contraseña» también la permiten). Se revisa todo
  junto con las passkeys.
- **PRI-07 → se corrige el texto (aprobado expresamente, toca lo legal).**
  `/privacidad` dice que, mientras la persona va en camino y lo activa, el
  comercio ve su ubicación en vivo hasta que llega. Va junto con el texto
  del CV (ADR-0021), con una sola subida de `LEGAL_TERMS_VERSION` y
  `frontend/lib/legal.ts`. La función no cambia.
- **PRI-09 → «Ver como» pasa a ser sólo para mirar.** No escribe, no se
  postula, no publica ni marca nada como visto; muestra una franja «Sólo
  lectura» y cada uso queda registrado (quién miró a quién y cuándo).

Sin hacer todavía: van en una sesión nueva, un PR para PRI-07 y otro para
PRI-09.

Las de antes (la segunda mirada a G6, U081, U080 y U072) se tomaron el
2026-11-18: ver «Decisiones tomadas el 2026-11-18». El ingreso de invitado (decisión 5) se apaga al abrir
la beta, en la lista de salida (etapa 5): hasta entonces sirve para mostrar y
probar la app.

### Mejoras de producto aprobadas (2026-11-13)

De [`PROPUESTA_URGENTE_Y_PROGRAMADO.md`](./PROPUESTA_URGENTE_Y_PROGRAMADO.md).
Cada una lleva su ADR antes del código y es un PR aparte de los graves.

| # | Qué | Cuándo | Estado |
|---|---|---|---|
| P1 | Puntualidad real (§4, sin marcar por ubicación). Cambia el ADR-0008 y `REPUTATION.md` | Antes de la beta | ✅ #749 (2026-11-26): 5 minutos de margen, tres recordatorios, «Ya llegó» del comercio y «No se presentó» desde los 10 minutos ([historial](../historial/2026-11-26-puntualidad-real.md)) |
| P2 | Orden de los postulantes en turnos programados: local y favoritos, experiencia comprobada, cumplimiento, calificación; la distancia sólo filtra (§3) | Antes de la beta | ✅ #745 (2026-11-26): el orden en el backend, el sello «Nuevo en Oído · identidad verificada» y los recomendados de programados sin premio a la cercanía ([historial](../historial/2026-11-26-orden-de-postulantes-p2.md)) |
| P3 | Reconfirmación 24 y 3 horas antes (§3 y §5) | Antes de la beta si entra | ✅ #746 (2026-11-26): construida y apagada (`RECONFIRMACION_ENABLED`); se prende cuando la asesoría apruebe los textos del final del ADR-0031 ([historial](../historial/2026-11-26-reconfirmacion-p3.md)) |
| P4 | Tomar el turno urgente con un toque (§2) | Primer cambio después de los graves | ✅ prendido en producción el 2026-12-28 (Abril; `URGENTE_DIRECTO=true`, [historial](../historial/2026-12-28-carril-urgente-prendido.md)). Construido en el PR `#766` (2026-11-27): «Puedo ir ya» y confirmación directa al ser aceptada; no es «gana el primero» ([ADR-0034](../adr/ADR-0034-carril-urgente.md), [historial](../historial/2026-11-27-carril-urgente.md)). Los Términos lo dicen desde `2026-11-28-1` |
| P5 | Agenda del trabajador: días, franjas, barrios y rubros; el comercio filtra por fecha, horario, rubro y zona (§3.1). Pedido expreso de Julieta | Paso A apenas cierren los graves; B y C con la beta andando | ⚪ sin empezar |

Referencias verificadas, «Traé a tu equipo» y los suplentes de eventos
quedan para cuando la beta esté andando.
Antes de P3 y P4 conviene la opinión de la asesoría de Julieta (propuesta,
§7).

### Pedidos de producto de Julieta (2026-11-13), fuera de la etapa 2

No son arreglos: cada uno necesita su propuesta antes de construir nada. La
primera propuesta, con opciones, recomendación y orden, está en
[`PROPUESTA_URGENTE_Y_PROGRAMADO.md`](./PROPUESTA_URGENTE_Y_PROGRAMADO.md)
(aprobada en parte, ver la tabla de arriba; el seguro y el cobro quedan
afuera).

- **Urgente y programado no se buscan igual.** El urgente, por cercanía y
  velocidad; el programado, con tiempo, por el perfil que mejor calza
  (experiencia, reputación), no sólo por distancia. Va con
  [`PROPUESTA_COBERTURA_URGENTE.md`](./PROPUESTA_COBERTURA_URGENTE.md).
- **Base de trabajadores con experiencia y referencias reales** para que la
  beta arranque con calidad: cómo captarlos, cómo se cargan y verifican las
  referencias de comercios, y tener esa base como respaldo.
- **Eventos masivos sin bajas el día del evento:** confirmación la víspera y
  el mismo día, suplentes, y qué pasa con quien se baja a último momento.
- **Seguro:** quién lo tramita y quién asegura a la persona (el comercio, el
  grupo gastronómico, ella misma). Es una consulta legal y laboral: necesita
  a la asesoría de Julieta antes de escribir nada en la app o en los
  términos.
- **Cobro de la suscripción sin comisión o con la más baja:** evaluar un QR
  de cobro propio por comercio o una transferencia con alias contra Mercado
  Pago y otras integraciones (hoy: ADR-0022, Checkout Pro, apagado).

### Pruebas que tiene que hacer una persona

- Que un aviso llegue a un celular real con la pantalla apagada, sin señal o
  en modo avión, y después (#539).
- Instalar la app en un celular y recibir un aviso con la app cerrada.
- Un pago real de punta a punta.
- La ubicación real de un celular en la calle («Disponible ahora», «Va en
  camino», el Mapa).
- La landing nueva en un celular modesto: que el movimiento no se trabe.

## Etapa 3

Triaje completo (estado, tipo, evidencia en el código y archivos de cada
grupo) en [`BETA_ETAPA3_TRIAJE.md`](./BETA_ETAPA3_TRIAJE.md). De los 60
menores: 5 ya resueltos por los arreglos de la etapa 2 (U059, U116, U117,
U121, U087), 2 parciales (U130, U133), 10 esperan una decisión de Julieta y
2 quedan fuera (U141 va con el tope del plan, apagado en la beta; U102 se
cierra al apagar el ingreso de invitado, decisión 5).

**Arreglos, un PR por grupo** (tandas 1 a 4 en `main` el 2026-11-17, con
revisión independiente de cada PR; el resto ⚪ sin empezar):

| Grupo | Hallazgos | Tanda | Estado |
|---|---|---|---|
| A · Perfil del comercio | U119, U136 | 1 | ✅ #596 |
| B · Dirección, zona y mapa | U037, U040, U048, U049, U107 | 1 | ✅ #594 |
| C · Alta y verificación de mail | U041, U042, U043, U122 | 1 | ✅ #597 |
| F · Chat y soporte | U012, U017, U092, U099, U130 (U110 aparte: lleva migración) | 1 | ✅ #595 (U110 ✅ #623) |
| G · Candidatos, perfil y Buscar | U022, U027, U074 | 1 | ✅ #598 |
| I · Subidas de archivos y perfil del trabajador | U051, U052, U091 | 1 | ✅ #599 |
| K · Detalles sueltos de pantalla | U044, U046, U047, U061 | 1 | ✅ #600 |
| D · Mensajes de error y de límites | U113, U144 | 2 | ✅ #606 |
| L · Backend: robustez y privacidad menor | U100, U103, U118 | 2 | ✅ #604 |
| M · Admin: en vivo, ficha y «Ver como» | U129, U131, U132, U134 | 2 | ✅ #605 |
| H · Matches del trabajador | U066, U068, U088 | 3 | ✅ #609 |
| N · Guardas de rol y 2FA de admin | U098, U133 | 3 | ✅ #608, #611 |
| E · Textos y formatos unificados | U050, U067 | 4 (al final: toca muchas pantallas) | ✅ #620 |

**Pendientes de las tandas 1, 2 y 3: cerrados el 2026-11-17.**

- U110 (soporte: reportar un turno o un comercio) ✅ #623.
- `danger-text` en claro (#c22f2f, ≥ 4,5:1 sobre las superficies claras),
  «Garantía Oído» oculta con el turno cerrado y recorte de títulos y mensajes
  de aviso en un solo lugar ✅ #621.
- Textos de «sin conexión» y de límite unificados ✅ #620 (con el grupo E).
- Indicador de etapas en azul (un solo ámbar), deshabilitado legible, guardas
  de rol en `/feed` y `/search` y el e2e intermitente de «Descubrir rápido»
  ✅ #624.
- Un solo indicador de foco por campo (reporte de Julieta del 2026-11-18:
  bordes «verde y ámbar» encimados al tocar un campo) ✅ #627.

Quedan, a propósito, sin código:

- Zonas ya guardadas como «Mi ubicación actual» quedan sin selector
  precargado hasta que la persona elige una; no se migran (#594).
- Inputs a 16 px en celular (#600): mirar en un iPhone real que ningún
  formulario quede apretado (prueba de persona, etapa 5).
- Ficha de persona (admin): si dos personas faltan al mismo turno, sólo queda
  la última; un registro propio de ausencias lo resolvería, hoy no hace falta.
- «Turnos en vivo» con más de 200: lo que queda afuera es lo más viejo (y el
  aviso lo dice).
- Recordatorios enviados antes de #609 abren Matches sin resaltar el turno.

Los grupos de una misma tanda no comparten archivos; entre tandas sí (ver el
triaje). Los menores nuevos de la prueba en la app (sección de la etapa 2)
entran a la etapa 3 con estos.

**Decisiones de Julieta (2026-11-17)** sobre los que esperaban (preguntas
con opciones en el triaje; implementar sin repreguntar):

| Hallazgo | Decisión |
|---|---|
| U018 · aviso al trabajador al finalizar el turno | Sí, aviso nuevo en la campanita y por push: «Cerró tu turno · Calificalo» · ✅ #618 |
| U039 · Google sobre una cuenta con mail sin confirmar | Sigue reclamándola, más un mail de aviso al mail de la cuenta · ✅ #615 |
| U084 · cancelar un evento entero | Sí, un botón, con los mismos avisos y la misma penalidad por cancelación tardía que cancelar cada puesto · ✅ #617 |
| U101 · edad | Pedir fecha de nacimiento y bloquear a menores de 18 en el alta (cambia el flujo y sube la versión legal) · ✅ #616 (versión legal `2026-11-17-2`, con el «sí» de Julieta) |
| U106 · asistente y verificación | Se corrige la documentación: el asistente no responde por la verificación (Julieta sin preferencia; se tomó la recomendada) · ✅ `QUE_EXISTE_HOY.md`, en el cierre de la etapa |
| U109 · dorso del DNI | No: sigue frente y selfie |
| U111 · calificación | Definitiva; la pantalla lo avisa antes de enviar · ✅ #618 |
| U140, U142, U143 · tope del plan | Diferidos hasta encender el cobro, junto con U094 y U137 (ver la regla de cambio de plan, abajo) |

**Regla de cambio de plan (Julieta, 2026-11-17), para implementar antes de
encender el cobro**, junto con U140, U142 y U143. Es la práctica de la mayoría
de las suscripciones mensuales:

- **Subir de plan:** inmediato, pagando la diferencia entre los dos planes por
  los días que quedan del mes pago (un pago suelto más de Checkout Pro); la
  fecha de renovación no cambia.
- **Bajar de plan:** rige al vencer el mes pago, sin reembolso; hasta ese día
  sigue el plan actual.
- **El contador de turnos no se reinicia al cambiar:** lo usado en el mes
  cuenta contra el tope del plan nuevo (cierra U140).
- Hoy, con el cobro prendido, pagar otro plan a mitad de mes cobra el precio
  entero, suma los días y reinicia el contador: eso es lo que cambia.
- Pasarela: Mercado Pago. Stripe no abre cuentas a negocios de Argentina
  (sólo vía una empresa en EE. UU.); se revisa si Oído sale del país.

**Otras decisiones de la sesión (2026-11-17):** el plan elegido en la landing
se guarda sólo al terminar el alta (no en cualquier visita a «Mi plan»); la
pantalla `/shifts` del comercio se llama «Panel» en todos lados (#620); un
trabajador puede atar a un ticket de soporte cualquier comercio cuyo perfil
público ve (#623).

## Antes de abrir: medir la beta (anotado el 2026-11-17)

Los KRs del trimestre (objetivo 1: «demostrar que Oído funciona con locales
reales») alimentan la lámina de tracción del deck. Se revisó qué registra hoy
la app y qué muestra `/admin/metricas`. Son ítems para hacer antes de abrir la
beta, porque lo que no se mide desde el primer turno no se recupera después.
**M1 a M6 están hechos (2026-11-17); M7, el 2026-11-19.** La columna
«Qué hay hoy» describe cómo estaba antes de este cambio.

| KR | Qué hay hoy | Qué falta | Estado |
|---|---|---|---|
| Todos | Los conteos de **usuarios** excluyen las cuentas de prueba y las invitadas (`AdminService.get_stats`) | M1 · Las métricas de **turnos y comercios** no las excluyen: `count_period_stats`, `list_recently_filled`, `count_publication_stats` (`shift/infrastructure/repositories.py`) y `count_engagement_stats` (`company/`). Un turno publicado con «Ver como» o con la cuenta invitada del PIN cuenta como real. Excluirlas en las cuatro consultas | ✅ |
| Locales activos | «Comercios activos» = con al menos un turno publicado **en toda la historia**; «Comercios» = todos los que tienen perfil | M2 · Comercios distintos que publicaron en los últimos 7/30 días (y cuántos con al menos un turno cubierto), con el período anterior al lado, en `period-metrics` | ✅ |
| Turnos cubiertos | Sí, por 7/30 días (`period-metrics`) | M3 · «Cubierto» hoy es `first_assigned_at`: **el comercio eligió a alguien**, no que la persona confirmó ni que fue. Un turno rechazado o con ausencia queda contado como cubierto. Guardar cuándo confirma la persona (`Shift.confirm` no guarda la hora) y contar como cubierto el turno **confirmado**. Sumar **cumplido** = hubo check-in en el local (`Shift.check_in`, ya con ubicación), mostrado como % de los cubiertos. «Elegido por el comercio» queda como dato interno del embudo (ver la definición abajo) | ✅ |
| Tiempo de publicar a cubrir | Promedio y % en menos de 10 min por 7/30 días, medido de `published_at` a `first_assigned_at` | M4 · (a) medirlo de `published_at` a la **primera confirmación** (depende de M3); (b) separar los turnos para hoy o urgentes de los publicados con días de anticipación: uno publicado el lunes para el sábado no puede «cubrirse en 10 minutos» y mezclarlos ensucia la promesa; (c) mostrar la mediana además del promedio, que un solo turno lento mueve mucho | ✅ |
| Locales que repiten | «Comercios que repiten» = 2 o más turnos **publicados** / 1 o más, sin período (`events_published`) | M5 · Repetir después de que funcionó: de los comercios con un turno cubierto, cuántos publican otro dentro de los 30 días. Por período | ✅ |
| Locales que pagan o se comprometen | «Ingreso mensual recurrente» muestra 0 con el cobro apagado y aparte «Potencial si se cobrara». Con el cobro apagado toda suscripción se crea `activa` (`SubscriptionService`, línea 115), así que el potencial cuenta a todos los comercios | M6 · (a) El plan que el comercio elige en la landing vive sólo en el navegador (`lib/plan-elegido.ts`) y se borra al llegar a «Mi plan»: guardarlo en el servidor al darse de alta. (b) El compromiso de pago («precio fundador») no se registra en ningún lado: sumar un estado en Crecimiento (`lead`, hoy nuevo → … → alta) o un campo en la suscripción. (c) Al prender Mercado Pago, contar como «pagan» sólo los comercios con un pago aprobado | ✅ #619 |
| Para el deck | `period-metrics` sólo compara 7/30 días contra el período anterior; el ingreso es una foto sin historia | M7 · Una serie semanal desde el día 1 de la beta (o un CSV desde el admin) para la lámina de tracción. Puede esperar a después de M1-M6 | ✅ |

**Hecho (2026-11-19), M7.** Métricas → «Semana por semana»: las últimas 8,
12 o 26 semanas (lunes a domingo, hora argentina; la de hoy marcada «en
curso») con publicados, cubiertos, cumplidos, mediana hasta confirmar,
locales activos y altas por rol, y debajo las altas de cada semana por
origen (trabajadores · comercios). «CSV» baja la serie de la más vieja a la
más nueva, con una columna por origen y rol, para el gráfico del deck y el
reporte de los lunes. Mismas definiciones que el período (cada turno en la
semana en que se publicó; sin cuentas de prueba ni invitadas):
`GET /admin/weekly-metrics?weeks=1..52`, `AdminService.get_weekly_metrics`,
`ShiftRepository.count_window_stats` (una consulta para todas las semanas;
`period-metrics` usa la misma).
[Historial](../historial/2026-11-19-serie-semanal-m7.md).

**Hecho (2026-11-17), M1 a M5.**
[Historial](../historial/2026-11-17-medicion-beta-confirmado.md).

- **M1.** `count_period_stats`, `list_recently_filled`,
  `count_publication_stats` y la nueva `count_return_stats` reciben las
  cuentas de prueba e invitadas (`exclude_company_emails`) y las excluyen por
  el email del comercio. `count_engagement_stats` de comercios se eliminó.
- **M2.** `period-metrics` trae `active_companies` y `companies_with_covered`.
- **M3.** `shifts.first_confirmed_at` (migración 0046, sin backfill):
  `Shift.confirm()` la guarda sólo la primera vez. Cubierto = confirmado;
  cumplido = cubierto con `check_in_at`. El check-in no se borra al reabrir:
  el no-show sólo es posible antes de la llegada.
- **M4.** La promesa se mide de `published_at` a `first_confirmed_at`, en el
  período y en el total; mediana además del promedio; «con menos de 24 h de
  aviso» = `start_at - published_at <= 24 h`.
- **M5.** «Comercios que vuelven a publicar (30 días)» (`employer_return_30d_*`,
  reemplaza a `employer_repeat_*`): de los comercios con un turno cubierto,
  los que publican otro con `published_at` dentro de los 30 días siguientes a
  su primera confirmación. Sólo en la sección general, no por período.
- **Sin backfill:** lo confirmado antes de la migración 0046 no tiene hora de
  confirmación y no entra en las métricas de cobertura.

**Qué cuenta como cubierto (Julieta, 2026-11-17).** Un turno no está cubierto
porque el comercio eligió a alguien: falta que la otra parte acepte y vaya.
Se mide en dos pasos:

1. **Cubierto = la persona confirmó.** El tiempo de la promesa («menos de 10
   minutos») va de que se publica a la primera confirmación. No se mide
   hasta la llegada porque depende de la hora del turno (uno publicado a las
   18 para las 21 no puede «llegar» en 10 minutos).
2. **Cumplido = hizo check-in en el local.** Es la prueba de que el turno se
   hizo; se muestra como % de los cubiertos.

«Va en camino» no sirve de criterio porque es opcional (lo prende la
persona). «Elegido por el comercio» queda como dato interno, para ver dónde
se traba el embudo (elegir rápido y confirmar lento es un problema del lado
de quien trabaja).

## Etapa 5: lista de salida a beta (escrita el 2026-11-19)

Lo que tiene que estar antes de abrir la beta a comercios y trabajadores
reales (fecha de la fase 0 del plan de crecimiento: 12/12, movida del 13 por Julieta el 22/11). Lo de código va
con su PR; lo operativo lo hace Julieta, o lo pide.

**Código**

| Ítem | Estado |
|---|---|
| Serie semanal M7 en Métricas, con las altas de cada semana por origen y rol (ver «Antes de abrir: medir la beta») | ✅ |
| Datos de demostración apagados: la siembra demo no corre en producción aunque `SEED_DEMO_DATA` quede prendido, y el ingreso muestra «Explorar sin cuenta» sólo si hay `GUEST_ACCESS_PIN` (`GET /auth/guest`) ([historial](../historial/2026-11-19-apagar-datos-de-demostracion.md)) | ✅ |
| TypeScript 7 (decidido el 2026-11-17): chequea los tipos en CI (`npm run typecheck`, unas 6 veces más rápido); ESLint y el chequeo de `next build` siguen con la 6 hasta que typescript-eslint acepte la 7 ([historial](../historial/2026-11-19-typescript-7.md)) | ✅ |

**Datos de producción (mirados el 2026-11-19, sin tocar nada).** No quedan
cuentas demo (`@staffya.com`): se purgaron el 2026-10-22. Las cuatro cuentas
compartidas (invitado y prueba, de comercio y de trabajador) tienen 8 turnos
de agosto y septiembre, ninguno futuro ni abierto, y ya no cuentan en las
métricas (M1). No hace falta borrarlas: «Ver como» sigue usando las de
prueba, y las invitadas quedan sin entrada al vaciar el PIN.

**El día que abre (Julieta)**

- [ ] Vaciar `GUEST_ACCESS_PIN` en Render (decisión 5): el recuadro «Explorar
  sin cuenta» desaparece solo y `POST /auth/guest` responde 404.
- [x] Confirmar en Render `ENVIRONMENT=production` y `SEED_DEMO_DATA=false`
  (mirado el 2026-11-27).
- [ ] Backend en Render Starter (decidido el 2026-11-18), para que el
  scheduler no se duerma. **Julieta lo prende el 20/12** (dicho el
  2026-12-09; mirado ese día: sigue en Free). **Urgente desde el 2026-11-27:** el servicio sigue
  en Free, y dormido no salen los recordatorios de llegada (#749) ni la
  pregunta de disponibilidad, que ya están prendidos. Lo hace Julieta (es un
  gasto).
- [x] Verificación en dos pasos de la cuenta admin activada (Julieta,
  2026-11-26). Confirmar que los códigos de recuperación están guardados
  fuera del celular.
- [x] Clave de Gemini rotada: ya estaba hecha desde el 2026-10-22
  (comprobado el 2026-12-10, no hizo falta crear otra). En AI Studio la única
  clave del proyecto `staffya` es del 22/10, posterior a la exposición del
  20/10; ese día hay dos despliegues manuales de Julieta en Render; y el uso
  de esa clave (18, 19, 20 y 27/11) incluye el pedido de producción del 20/11
  que quedó en Sentry como `STAFFYA-BACKEND-P`. No queda ninguna clave
  anterior al 22/10 en esa cuenta.
- [x] El error viejo `STAFFYA-BACKEND-7` ya no está en Sentry (mirado el
  2026-12-10: el issue no existe y no hay ninguno con `generativelanguage`).
  El único que nombra a Gemini es `STAFFYA-BACKEND-P` (una respuesta cortada
  el 20/11, manejada, sin clave a la vista).
- [x] Un restore de Neon ensayado (2026-12-10): rama `ensayo-restauracion`
  tomada de la principal a un punto de 3 horas antes (14:00 de Argentina);
  `users` 13 y `shifts` 9, iguales a la principal en ese momento. Sólo
  lecturas; la rama de ensayo se borra al terminar. Mirado el 2026-11-27: la base de
  producción es el proyecto `staffya-us-east` (organización personal; la
  organización «Vercel: …» está vacía, la creó la integración). El plan es
  el gratuito y **el historial para restaurar es de 6 horas**: el ensayo va
  sobre una rama nueva a un punto de hace 3 horas, nunca sobre la principal.
- [x] Copia diaria automática de la base, gratis (decidido por Julieta el
  2026-11-27, en vez del plan pago de Neon por ahora): receta en
  [`reference/RESPALDO_DIARIO.md`](../reference/RESPALDO_DIARIO.md).
  **Instalada el 2026-11-27** en el repositorio privado `oido-respaldos`: la
  primera copia salió bien (32 tablas, cifrada). **No corre sola hasta el
  1/12:** el cupo de minutos de GitHub para repositorios privados de noviembre
  se agotó (lo gastó otro repositorio que fue privado parte del mes) y el
  límite de gasto está en $0. Desde diciembre gasta unos 30 minutos de 2.000.
  **Mirado el 2026-12-10:** desde el 1/12 hubo 7 corridas (#6 a #12), las 7
  en verde; la última, el 9/12; las rojas #3 a #5 son del 28 al 30/11, con
  el cupo agotado. **No es diaria de verdad:** está programada a las 03:17 de
  Argentina y GitHub la arranca entre 1 y 20 horas tarde; en diez días se
  salteó dos (las del 2/12 y el 7/12), sin avisar. **Cerrado el
  2026-12-11** (`oido-respaldos` #1 y #2): corre dos veces por día (03:17 y
  17:17, después de la cena y del almuerzo) y hay un «Ensayo de
  restauración» mensual y a mano, que baja la última copia, la descifra, la
  restaura en una base descartable y cuenta; el primero salió bien (32
  tablas de 32, migración 0067). Queda de Julieta: tener la clave de cifrado
  guardada también fuera de GitHub (si sólo está ahí y se pierde la cuenta,
  las copias no se abren). Ojo: `staffing-gastro` usa unos 23.000 minutos por mes, gratis por
  ser público; si alguna vez se hace privado, eso pasa a cobrarse.
- [ ] Base inscripta en el Registro Nacional de Bases de Datos (AAIP) y la
  consulta legal hecha (pestaña «Lanzamiento de beta» del plan).
  **Requisitos relevados el 2026-12-10** (sitio de la AAIP): son dos trámites
  gratuitos y la inscripción no vence. Primero «Inscripción del Responsable»,
  con clave fiscal nivel 2 (si es una sociedad, con estatuto o contrato
  social); devuelve por mail un código de responsable. Después, en TAD,
  «Inscripción de bases de datos privadas» con ese código; hay que declarar
  los países a los que se exportan datos (la base y el servidor están fuera
  del país). Falta hacer los dos trámites y la consulta legal.
- [ ] **Antes de abrir a gente de afuera** (fuera del grupo de prueba que dio
  su consentimiento): `/privacidad` describe la medición de uso y la
  grabación de sesiones de PostHog (qué se graba, qué no, id interno,
  proveedor en la UE, `localStorage`), sube la versión de los términos
  (`LEGAL_TERMS_VERSION` y `frontend/lib/legal.ts`), y la inscripción en la
  AAIP de arriba declara ese tratamiento y el proveedor. Decisión de Julieta
  (2026-12-19): el texto va al final, después de la revisión general.
  Condición del [ADR-0044](../adr/ADR-0044-posthog-medicion-y-grabacion.md);
  si no se llega, se apaga borrando `NEXT_PUBLIC_POSTHOG_KEY`.
- [ ] PostHog prendido para el grupo de prueba: el proyecto quedó configurado
  y la clave cargada en Cloudflare el 2026-12-19
  ([`PENDIENTE_OPERATIVO.md`](../reference/PENDIENTE_OPERATIVO.md)); falta
  mergear el PR #907 y comprobar que llegan los eventos y la grabación.
- [ ] Las pruebas de persona de arriba («Pruebas que tiene que hacer una
  persona»).
- [x] Reconfirmación antes del turno: `RECONFIRMACION_ENABLED=true` en Render
  desde el 2026-11-27 (ADR-0031).
- [x] Verificación de identidad obligatoria para ser asignado:
  `VERIFICACION_OBLIGATORIA=true` en Render desde el 2026-11-27, con los
  Términos `2026-11-27-1` publicados (#755). Hay que revisar la cola de
  verificaciones al menos una vez por día: quien no está verificado no puede
  tomar un turno.
- **El repositorio sigue público durante la beta** (decisión del 2026-11-27):
  las pruebas automáticas gastan unos 23.000 minutos por mes, gratis por ser
  público; privado alcanzan 2.000. Se revisa cuando Oído facture. Lo que lo
  hace sostenible: ninguna clave en el código, los tres controles de
  seguridad de cada PR y la estrategia fuera del repositorio.
- **GitHub sin gasto posible:** la cuenta no tiene medio de pago y todos los
  límites de gasto están en $0; al agotarse el cupo privado las tareas se
  frenan, no se cobran. El único repositorio privado con tareas es
  `oido-respaldos`.
- [ ] En Render, `api.oido.com.ar` figura «Waiting for DNS» y su certificado
  «Waiting for Verification» (visto el 2026-11-27 y de nuevo el 2026-12-10,
  sin cambios). La API responde bien por Cloudflare (`/health` 200 el
  2026-12-10). Diagnóstico del 2026-12-10, mirando los dos paneles: el
  `CNAME api → staffya-backend.onrender.com` es el que pide Render y los
  registros CAA permiten a sus emisores; lo que le impide verificar es el
  proxy de Cloudflare, que quedó prendido antes de que Render dijera
  *Verified* (el orden de `DEPLOY.md` era al revés). Lleva así al menos desde
  el 27/11 sin fallas. Arreglarlo exige sacar el proxy un rato, y en ese rato
  la app no anda: sin el proxy no llega `X-Oido-Edge` y el backend responde
  403. Decisión de Julieta (2026-12-10): no tocarlo hasta después de abrir; cuando se haga, es un
  corte planificado (vaciar `EDGE_SHARED_SECRET`, pasar a «DNS only»,
  esperar *Verified* y el certificado, y volver atrás en orden inverso).
- [ ] Repositorio privado y minutos de GitHub Actions (decisión de Julieta,
  2026-12-11: no quiere el código ni las auditorías a la vista). En privado
  el plan gratis da 2.000 minutos por mes y la semana del 4 al 10/12 se
  usaron 2.198. Hecho en el código: las pruebas completas corren una vez por
  PR (al marcarlo listo para revisión) y no se repiten sobre `main`; los
  cuatro controles de seguridad van en una sola máquina, siguen en cada
  subida y suman una corrida semanal; Dependabot agrupa las actualizaciones
  de versión en un PR por área (#816). Comprobado en ese PR: en borrador
  corren sólo «Detectar cambios» y Seguridad (96 s en una máquina), y
  marcarlo listo para revisión dispara la corrida completa. Comprobado en
  Render (2026-12-11, sólo mirando): entra por su app de GitHub, ya lee
  repos privados de la cuenta y `staffya-backend` despliega desde `main`,
  así que privatizar no debería cortar los despliegues. **Orden decidido por
  Julieta (2026-12-11): privatizar al final**, después de cerrar los
  documentos y CV viejos (PRI-03), la seguridad del ingreso (PR 2 y PR 3,
  ya publicados: #820 y #823),
  los PR de Dependabot y la copia diaria, para que ese trabajo pesado corra
  mientras las pruebas no gastan cupo. Los 10 PR sueltos de Dependabot
  (#804 a #813) los cerró el mismo Dependabot al agrupar (#816): quedaron
  dos, **#817 (backend) y #819 (frontend)**; el estado y lo que falta están
  más abajo, en «Actualizaciones de librerías». Ojo: la tarea de `oido-respaldos` que corre los scripts de PRI-03 baja
  el código de este repositorio sin clave; al privatizarlo va a necesitar
  una de sólo lectura. Falta: anotar el consumo de minutos
  el día que se privatice, pasar a privado `staffing-gastro`,
  `turnos-whatsapp`, `conciliacion-bancaria` y `laboratorio-rea` desde el
  panel (lo hace Julieta), comprobar el primer despliegue de Render y de
  Cloudflare, y medir la primera semana. Si no alcanza, lo siguiente es
  acortar las pruebas (pytest en paralelo, E2E por área).
  **Medido el 2026-12-24:** 1.079 minutos en los primeros tres días y medio.
  Las corridas repetidas ya no prenden una máquina, y falta darle a la copia de
  la base su propio cupo
  ([ADR-0055](../adr/ADR-0055-corridas-repetidas-y-cupo-de-la-copia.md)).
- [ ] **La copia de la base, a una organización gratis de GitHub** (10 minutos,
  lo hace una persona; auditoría del 2026-12-23, punto 15): pasos en
  [`RESPALDO_DIARIO.md`](../reference/RESPALDO_DIARIO.md), «Pasar la copia a un
  cupo propio». Hasta que esté, mirar una vez por semana en Settings → Billing
  cuánto queda del mes.
- [ ] **Lo que queda de la auditoría del 2026-12-23**, en fases: orden y estado en
  [`docs/STATUS.md`](../STATUS.md), «Auditoría antes de la beta».
- [ ] **Abrir por tandas de invitados, de hasta 40 altas por día** (auditoría del
  2026-12-23, punto 16). El plan gratis de mails da 100 por día y la app corta
  antes, por prioridad: a los 50 deja de salir la bienvenida; a los 75, los de
  confirmar la cuenta, la identidad revisada y el turno aceptado; lo último queda
  para recuperar la contraseña. Son unas 50 altas con email por día (el contador
  vuelve a cero a las 21:00 de Argentina). Para cada tanda:
  - Invitar a 40 y esperar al día siguiente para la próxima. Quien entra con
    **Google** no necesita el mail de confirmar: conviene recomendarlo en la
    invitación.
  - Mirar «Mails de hoy» en Administración → Servicios. Avisa solo al empezar a
    recortar.
  - Pasarse un día **no traba a nadie**: a quien no le salió la confirmación, la app
    lo deja postularse y publicar igual, y se la manda a la mañana siguiente (a las
    9, hasta 15 por día); recién desde ahí se la pide. Lo que se pierde ese día es
    enterarse por mail.
- [ ] Dejar privados los artefactos de Claude compartidos con la
  organización (anotado el 2026-12-11): hay cuatro, y se cambia desde la
  página de cada uno (lo hace Julieta; desde una sesión no se puede). La
  lista está en el documento privado.
- [x] Avisos de caída para el dominio de la API y para la web (2026-12-10):
  dos monitores nuevos en UptimeRobot, `https://api.oido.com.ar/health` y
  `https://www.oido.com.ar/`, además del de `onrender.com`, que no veía
  fallas del dominio propio. Los tres en verde. Avisan por mail; Julieta
  instaló la app de UptimeRobot en el celular (falta confirmar que el aviso
  push llegue). Detalle en
  [`OBSERVABILITY.md`](../reference/OBSERVABILITY.md).
- [x] Alertas de Dependabot activadas en el repositorio (2026-12-10; antes
  GitHub no avisaba de vulnerabilidades conocidas). Las actualizaciones
  automáticas de seguridad («Dependabot security updates») quedaron
  prendidas el mismo día desde el panel: cada alerta con parche abre su PR,
  que no se fusiona solo. Primer resultado: 4 alertas, todas
  en `marketing/remotion/package-lock.json` (la herramienta de los videos, que
  no se despliega); `frontend/` ya tiene esas versiones corregidas.
- [x] `cross-spawn` y `ws` subidos en `marketing/remotion` (2026-12-10):
  `cross-spawn` 7.1.2 y, para `ws` 8.23.0, Remotion de 4.0.545 a 4.0.549.
  `npm audit` da 0; los tipos pasan y un video de prueba sigue saliendo
  igual. Las alertas se cierran solas al llegar a `main`.
- [x] Dependabot deja de proponer eslint 10 (regla en
  `.github/dependabot.yml`, 2026-12-10): tres complementos del frontend
  todavía no lo aceptan. El PR #695 quedó cerrado. Sacar la regla cuando lo
  acepten.
- [x] Versión mínima de TLS de `oido.com.ar` en Cloudflare subida de 1.0 a
  1.2 (2026-12-10).
- **Actualizaciones de librerías (Dependabot), mirado el 2026-12-11.** Los
  dos PR agrupados no se podían fusionar como venían
  ([historial](../historial/2026-12-11-dependabot-frenar-sentry-3-y-motion-15.md)):
  - [x] `.github/dependabot.yml` frena la versión mayor de `sentry-sdk` (3)
    y de `motion` (15). Con Sentry 3 el servidor quedaba sin avisos de
    errores, con las pruebas en verde; con `motion` 15 un doble toque sobre
    el aviso cerraba el asistente de publicar y se perdía lo cargado.
  - [x] Con la regla en `main` (#822), Dependabot cerró solo #817 y #819 y
    abrió dos PR agrupados nuevos, sin Sentry 3 ni `motion` 15: **#825
    (backend, 10 actualizaciones) y #826 (frontend, 15)**. Comprobados y
    fusionados el 2026-12-11 con el «sí» de Julieta
    ([historial](../historial/2026-12-11-dependabot-825-y-826-fusionados.md)):
    con las versiones del #825 Sentry enciende con un DSN de prueba
    (`sentry-sdk` 2.77.0); con las del #826,
    `e2e/aviso-no-tapa-botones.spec.ts` pasó 18 de 18 y la corrida completa
    quedó en verde.
  - [ ] **Pasar a Sentry 3 (backend), tarea aparte y con revisión de
    privacidad.** `send_default_pii=False` ya no existe: hay que escribir
    `data_collection` de modo que no salga nada personal (identidad,
    cookies, encabezados, cuerpos, parámetros de la dirección, variables de
    las trazas), comprobar que `scrub_sentry_event` sigue recibiendo los
    eventos con la misma forma, y agregar una prueba que falle si
    `setup_sentry` no deja a Sentry encendido (hoy ese error se traga a
    propósito y ninguna prueba lo ve). Después, sacar la regla.
  - [ ] **Pasar a `motion` 15 (frontend), tarea aparte.** Adaptar la salida
    del aviso con «reducir movimiento» (`components/ui/Toast.tsx`, hoy
    `transition: { duration: 0.3 }` en `exit`), mirar `Sheet.tsx` y las
    otras piezas que usan `useReducedMotion`, correr el E2E completo y mirar
    las animaciones en claro y oscuro. Después, sacar la regla.
  - Siguen frenadas de antes, cada una con su motivo en el archivo:
    `eslint` 10, `typescript` 6.1/7 y `@types/node` mayor.
- [ ] El cobro sigue apagado: los comercios fundadores no pagan hasta el 28/2
  (STATUS, ítem 6).

## Crecimiento y producto después de la beta (anotado el 2026-11-22)

Nada de esto va antes del 12/12, salvo las cuentas.
Detalle en el documento privado de crecimiento (pestaña Horarios del equipo) y
en `../STATUS.md` («Crecimiento en redes y propuesta de horarios»).

| Ítem | Cuándo | Estado |
|---|---|---|
| Cuentas @oidoapp y @turnosgastro, prelanzamiento con tips desde el 1/12 | 1/12 | ⚪ Julieta crea las cuentas |
| Links etiquetados por cuenta y pieza (origen de cada alta) | antes del 12/12 | ✅ ya existe (`origen_alta.py`); falta usar la convención `utm_source=<cuenta>&utm_campaign=<pieza>` en los links |
| Entrevistas a 5 a 10 encargados con la maqueta de horarios | diciembre | ⚪ |
| Calculadora de personal (pública, termina en publicar turnos) | enero | ⚪ |
| Favoritos más visibles en el comercio | enero | ⚪ |
| Horarios del equipo (vista Equipo del Panel, marcas, resumen): ADR primero | si las entrevistas validan | ⚪ propuesta |

## Cómo se trabaja (acordado con Julieta el 2026-11-13)

Está en [`CLAUDE.md`](../../CLAUDE.md), secciones «Ahorro de tokens» y «Git y
cierre de PR»: una conversación por etapa o por tanda, quien coordina diseña
y decide, los arreglos y las revisiones de pantalla van en un modelo más
barato, y un arreglo con CI y Security en verde, revisión independiente
aprobada y prueba en la app se mergea y se avisa después.

## Etapa 6: SEO y GEO (arrancada el 2026-11-26)

Que buscadores y asistentes de IA encuentren a Oído y lo describan bien.
Auditoría del 2026-11-26: la base ya estaba (robots, mapa del sitio, metadatos
generales, `Organization` y `FAQPage` en la portada, landing renderizada en el
servidor con un solo `h1`).

| Ítem | Estado |
|---|---|
| Cada turno público como oferta de trabajo (`JobPosting`, `frontend/lib/seo.ts`) y con dirección canónica | ✅ |
| Pantallas de la app fuera de buscadores (`app/robots.ts`) | ✅ |
| Dirección canónica y título propios en Términos, Privacidad, ingreso y registro; el `og:url` fijo a la portada ya no se hereda | ✅ |
| `llms.txt` (qué es Oído, para quién, dónde, páginas) | ✅ |
| Mapa del sitio sin fecha inventada; `lang="es-AR"` | ✅ |
| Turnos abiertos en el mapa del sitio (`GET /shifts/public-index`: sólo `id` y `published_at`; `app/sitemap.ts`) | ✅ en la rama `local/sitemap`, PR #760 |
| Páginas de contenido: para comercios, para trabajar, por puesto | ✅ (#865); contenido propio por puesto, respuesta directa arriba y `llms.txt`/`llms-full.txt` generados el 2026-12-17 |
| `WebSite` y `Organization` en la portada, con descripción propia («nexo tecnológico», no agencia ni empleador; `organizacionOido` y `sitioWebOido` en `lib/seo.ts`) | ✅ en la rama `local/sitemap`, PR #760; `Service` queda sin hacer |
| Textos alternativos en las fotos de la landing | ⚪ |
| `*.workers.dev` con `X-Robots-Tag: noindex` (`frontend/cloudflare/noindex-workers-dev.mjs`, en la entrada del Worker) | ✅ en la rama `local/sitemap`, PR #760; falta mirarlo en la dirección real tras el deploy |

**De Julieta:**
- [x] `oido.com.ar` dado de alta en Google Search Console como propiedad de
  dominio, con la cuenta de Oído; mapa del sitio enviado y leído (5 páginas) e
  indexación de la portada pedida (2026-11-27).
- [x] Cuenta personal sumada como segunda propietaria en Search Console
  (2026-12-10); la cuenta de Oído sigue como propietaria verificada.
- [x] Medición de visitas desde el día uno (pedido de Julieta, 2026-12-10):
  Cloudflare Web Analytics, gratis y sin cookies, midiendo desde el
  2026-12-10. Estaba prendida en el panel hacía dos meses con 0 visitas:
  Cloudflare insertaba el script pero la CSP lo bloqueaba. Con el #814
  (CSP, `/privacidad` y versión de términos `2026-12-10-1`) el script carga
  y el envío a `/cdn-cgi/rum` responde 204 en `/` y `/privacidad`, sin
  errores en la consola. Usa la inserción automática, así que
  `NEXT_PUBLIC_CF_ANALYTICS_TOKEN` queda sin cargar. En el panel está en
  «excluyendo visitantes de la UE». La descripción del sitio pasó a 146
  caracteres (LinkedIn avisaba que tenía menos de 100).
- [x] Perfil de empresa en Google creado con la cuenta de Oído (2026-11-27):
  categorías «Compañía de software» y «Reclutador» (ninguna con «agencia» ni
  «temporal»: Oído no es empleador), sin dirección ni teléfono públicos, zona
  CABA, logo y portada subidos.
- [ ] Verificar ese perfil: Google pide un video o una videollamada desde el
  celular. Hasta entonces no es visible. No bloquea la beta.
- [x] Horario «Abierto las 24 horas», los 7 días, cargado en el perfil
  (2026-12-10). No se ve en Búsqueda ni en Maps hasta verificar el perfil.
- [ ] **Cómo se ve Oído en Google (pedido de Julieta, 2026-12-11).** Hoy,
  al buscar la marca, el resultado dice «oído — Personal gastronómico, ya.»
  y debajo muestra un recorte de la tabla de precios con las palabras
  pegadas («Inicial$9.900 por mes…»): Google no usa la descripción del
  sitio y arma una con lo que encuentra en la portada. Lo que se busca: que
  el resultado se entienda solo, nombrando lo que se puede pedir
  (bartender, cocinero, bachero, mozo…), y que debajo aparezcan enlaces a
  secciones del sitio. Para eso hacen falta: un título y una descripción que
  digan qué es y para quién; que los planes de la portada se lean bien como
  texto corrido; y páginas públicas propias, cada una con su título y su
  descripción (cómo funciona, para comercios, para quien trabaja, precios,
  una por puesto y quizá por zona). Los enlaces de abajo los decide Google:
  no se piden, aparecen cuando el sitio tiene secciones claras. Hoy el mapa
  del sitio lista la portada, el alta, el ingreso y los turnos abiertos. La
  referencia que mostró Julieta y la comparación van en el documento
  privado. Es contenido de la etapa 6: plan y ok antes de tocar la portada.
  - [x] Título y descripción propios de la portada, y la carta de precios
    fuera del recorte (`data-nosnippet`) y legible como texto
    ([historial](../historial/2026-12-11-resultado-de-google-portada.md)).
    Después del deploy, Julieta pide de nuevo la indexación de la portada
    en Search Console.
  - [x] Páginas públicas: cómo funciona, puestos (una por puesto), para
    comercios, para trabajar, precios y Buenos Aires; enlazadas desde el pie
    y en el mapa del sitio. Textos aprobados por Julieta el 2026-12-13
    ([historial](../historial/2026-12-13-paginas-publicas.md)). Después del
    deploy, Julieta manda de nuevo el mapa del sitio en Search Console.
  - [x] «Bachero» y nueve puestos más sumados a la app (de 10 a 20), con
    un aviso «Sumamos puestos nuevos» que sale solo con el deploy
    ([historial](../historial/2026-12-11-puestos-nuevos.md)). Las páginas
    por puesto incluyen los nuevos.
  - [x] La portada sin montos de planes: la carta dice que los planes para
    el local se anuncian pronto, sin comisión por turno y gratis para quien
    trabaja; el botón lleva al alta de comercio
    ([historial](../historial/2026-12-12-portada-sin-precios.md)).
- [ ] Probar una página de turno abierto en la prueba de resultados
  enriquecidos de Google (pide un turno publicado en ese momento).
- [x] Los turnos abiertos van al mapa del sitio: **sí** (Julieta,
  2026-11-27). Por hacer; prever que un comercio pueda excluir un turno.

**Ensayo general (✅ #761, 2026-11-27):** `node
tools/e2e-local/ensayo/ensayo.mjs` recorre la app real en local con usuarios
simulados, en diez escenarios (camino feliz, verificación, cancelaciones,
ausencia, urgente, permisos, admin y soporte, Términos, fallas de terceros y
recorrido visual), con informe y capturas fuera del repo. Primera corrida:
235 pasos bien, 4 fallas (ninguna grave) y 2 sin cubrir; las reglas de fondo
cumplen. Las cuatro fallas se arreglan aparte: el turno publicado por la
pantalla no guardaba la dirección del local, el aviso de mail al registrarse
afirmaba un envío que pudo fallar, Candidatos de un turno ajeno parecía un
turno vacío, y «Volver a admin» desde un chat dejaba errores. Para mirar
después: con Términos viejos sin aceptar el bloqueo es sólo de pantalla (el
servidor informa pero deja operar). Conviene correrlo antes de cada tanda
grande y el día anterior a abrir.

## Asistente y soporte con IA (decidido el 2026-11-27)

- **«Pedilo como lo dirías» se queda** (es la marca de la portada): el pedido
  en una línea sólo precarga el turno, lo publica la persona. Sigue con
  Gemini mientras sea gratis.
- **El soporte recuerda** (✅ #757): las sugerencias de respuesta se apoyan en
  los casos ya resueltos de la misma categoría.
- **Lo que sigue, después de abrir:** el parte del día para la admin
  (verificaciones, tickets, turnos sin postulantes, ausencias); que la
  sugerencia mire el caso (el turno y lo que quedó registrado); el asistente
  conversacional pasa de cargar turnos a responder dudas.
- **Claude para lo que pide criterio** (soporte y dudas), en el modelo
  económico y con tope mensual. Pide tres cosas antes: la clave en Render, el
  tope de gasto (ADR-0030) y sumar al proveedor en `/privacidad` (texto legal,
  con el sí de Julieta y subida de versión).
- **Nunca ejecuta sobre una persona:** propone, y decide la admin.

## Tanda del 2026-11-27 (tarde)

- ✅ El comercio ve de entrada a quién todavía no puede elegir por no haber
  verificado su identidad (#759,
  [historial](../historial/2026-11-27-quien-falta-verificar-a-la-vista.md)).
- ⚪ Avisarle a la persona cuando un comercio quiso elegirla y no pudo por
  falta de verificación (acción propia y tope para no repetir el aviso).
- ✅ P4, carril urgente: en un turno que empieza en menos de 6 horas,
  postularse es «Puedo ir ya» (con una pregunta antes) y, si el comercio
  acepta, el turno queda confirmado en el momento. Detrás de
  `URGENTE_DIRECTO`, prendido en producción desde el 2026-12-28 (PR `#766`,
  [ADR-0034](../adr/ADR-0034-carril-urgente.md),
  [historial](../historial/2026-11-27-carril-urgente.md)).
- ✅ Términos con la frase del carril urgente (versión legal `2026-11-28-1`). `URGENTE_DIRECTO` se prendió en producción el 2026-12-28 (Abril), con el orden nuevo de los postulantes ya publicado ([ADR-0060](../adr/ADR-0060-orden-del-urgente-y-persona-nueva.md)).

## Tanda del 2026-11-28

- ✅ El aviso de turno cerca llega a 20 (40 en la escalada), con una cuarta
  parte del cupo para gente nueva verificada (#762,
  [historial](../historial/2026-11-28-cupo-de-avisos-con-lugar-para-nuevos.md)).
- ✅ La persona confirma si cobró el turno («Sí, cobré» / «Todavía no cobré»),
  con aviso al comercio y ticket de pagos (#765,
  [historial](../historial/2026-11-27-la-persona-confirma-el-cobro.md)).
- ⚪ Que lo que dice la persona del cobro entre en la reputación «pago a
  tiempo» del comercio (decisión pendiente).

## Sesión propia de seguridad (pedida por Julieta para el jueves 2026-12-03)

Va con el modelo más capaz y antes de abrir. Toca el ingreso, la renovación
de sesión, el chat en vivo y «Ver como». Plan aprobado por Julieta el
2026-12-08: [ADR-0035](../adr/ADR-0035-sesion-en-cookies.md), en tres PRs
porque el servidor y la app se publican por separado.

| PR | Qué | Estado |
|---|---|---|
| 1 | Servidor, compatible con lo viejo y lo nuevo: las dos cookies, la marca de la app y el origen, el pase de un solo uso del chat, el freno de términos ([historial](../historial/2026-12-08-sesion-en-cookies-servidor.md)) | ✅ #798, publicado el 2026-12-09 |
| 2 | App: deja de guardar y de mandar el pase corto, manda la marca y la cuenta, abre el chat con el pase, y recarga las pantallas al aceptar los términos ([historial](../historial/2026-12-11-sesion-en-cookies-app.md)) | ✅ #820, publicado el 2026-12-11 |
| 3 | Servidor, cierre: el pase corto deja de viajar en la respuesta, `?token=` deja de abrir el chat, renovar pide la marca de la app, y el freno de términos queda prendido siempre, con soporte, la baja y el arrepentimiento abiertos ([historial](../historial/2026-12-11-sesion-en-cookies-cierre.md)) | ✅ #823, publicado el 2026-12-11 |

- Red de seguridad: el ensayo general (`tools/e2e-local/ensayo/`) recorre el
  ingreso de los tres roles, el chat y «Ver como»; correrlo antes y después
  de cada PR.
- ✅ El guion del ensayo, al día (2026-12-09, en el PR #798). El 2026-12-08
  daba 7 pasos en rojo, los mismos contra `main`: eran textos y pantallas
  que cambiaron después de #761 (el mail «Te eligieron», la ficha de
  Candidatos sin «Elegir a…» para quien no verificó, las tarjetas del panel,
  el tope de avisos que pasó de 10 a 20, la dirección del local en la página
  pública). Corrida completa con el guion nuevo: 239 pasos bien, 0 en rojo,
  2 sin cubrir. Ningún hallazgo real de la app. Para mirar: el «sin cubrir»
  del pago puede pasar a ser un paso, porque desde #765 la persona dice si
  cobró.
- ✅ Decidido el 2026-12-09: el freno de términos del servidor sale
  **construido y apagado** (`FRENO_TERMINOS_ENABLED`) y se prende en el PR 3
  (hecho: desde el PR 3 está prendido siempre y el interruptor no existe).
  Probado el 2026-12-08 con la app de hoy: prendido, quien entra con
  términos sin aceptar ve el cartel, pero la pantalla de atrás ya pidió sus
  datos, recibió el rechazo y queda en «No pudimos cargar · Reintentar»,
  también después de «Acepto».
- ✅ Decidido por Julieta el 2026-12-11, para el PR 3: quien no aceptó los
  términos nuevos puede, además de aceptar o salir, **darse de baja, usar
  «Arrepentirme» y escribir a soporte**. Hoy el cartel sólo ofrece aceptar o
  salir, y con el freno prendido el servidor tampoco deja lo demás
  (ADR-0035, punto 6): el PR 3 tiene que abrir esas tres cosas en el
  servidor y en el cartel. Queda para confirmar en la consulta legal.
- Con el PR 3: una pestaña que quedó abierta con la app anterior al PR 2
  renueva sin la marca y el servidor la rechaza: ve «Tu sesión venció» y, al
  ir al ingreso, la app se recarga sola con la versión nueva. Con la beta
  cerrada (Julieta y sus invitados) alcanza con recargar la app.
- Con el PR 3, lo que no es un navegador (las pruebas del backend, el arnés
  `tools/e2e-local/`, un script) ya no encuentra el `access_token` en el
  cuerpo: lo saca de la cookie `staffya_access`.
- Después del PR 3: publicar una versión nueva de los Términos
  (`LEGAL_TERMS_VERSION`) frena de verdad a quien no la aceptó. Antes de
  subirla, mirar el cartel y las tres salidas (soporte, baja,
  arrepentimiento) con una cuenta de prueba.
- Con el PR 2 publicado, el backend no puede volver a una versión anterior
  al PR 1: la app ya no sabe entrar sin las cookies.
- Para decidir: `CORS_ORIGINS` todavía lista
  `oido-frontend.julietaarrazate.workers.dev`, y desde ahí ya no se puede
  ingresar (las cookies sólo valen dentro de `oido.com.ar`).

## Etapa 7: recorrida previa a la beta (2026-12-19)

Pedido: Julieta. Trabajador, comercio y admin, en 390 y 1280, claro y oscuro; voz y push
revisados por código y provocando cada caso. Cada hallazgo lo encontró un agente y lo
confirmó otro: 47 hallazgos, 3 refutados, 44 quedan. El detalle (capturas, pasos,
archivo y línea) está en el tablero privado: https://claude.ai/artifact/DVobNaFpgxhcuKaj52fi81. Ninguno rompía el
flujo central (registro, publicar, postularse, confirmar, chat, «va en camino», baja).

**Antes de la beta**
- ✅ La admin no veía el DNI ni la selfie en Verificación: la CSP bloqueaba `api.cloudinary.com` (#915).
- ✅ Mapa de Buscar: abría en zoom fijo y, con pocos turnos, vacío; ahora encuadra a la persona y los tres más cercanos (#915).
- ✅ «Mi plan» con el cobro apagado decía «por $20.000/mes»; ahora dice que en la beta no se cobra (#915).
- ✅ «Acepta propinas» venía tildado y el asistente lo marcaba solo; ahora sólo si el comercio las nombra (#915).
- ⏸️ `/privacidad` (PostHog con grabación, baja y exportación) con versión de términos nueva: va último, por decisión de Julieta.

**Primera semana** (⚪ todos)
- Admin (✅ #917, 2026-12-20): ~~«Turnos en vivo» sin acción~~ (la tarjeta lleva a la ficha del comercio); ~~«Cargar vencimiento» con el servicio tipeado~~ (lista del catálogo + «Otro»); ~~«Traer comercios del barrio» siempre falla~~ (se sacó; ahora «Agregar comercio a mano»); ~~«Revisar identidad» lleva a la cola entera~~ (`?persona=`); ~~«Ver como» desde Herramientas entra a una cuenta vacía~~ (lo explica y lleva a Personas; la ficha dice «Ver como esta persona»). Además: «Compartir la encuesta» (copiar link y WhatsApp) en la pestaña Encuesta.
- ✅ Acceso: sin conexión, login, registro y restablecer dicen «no se pudo» como con una clave mala; ahora dicen que no hay conexión (#916).
- ✅ Comercio (#916): el dueño ve «ya no está disponible» en su propio turno cubierto (ahora va a su turno); más de un tomate en panel y candidatos, y el del turno urgente no (ahora lo lleva el turno terminado sin cobrar); `/buscar` abierta al comercio con 403 (va a `/search`); «check-in», «Dress code» y «c/u» en español; «Marchando» pasa a «Buscando personal» y el aviso dice «Para elegir». Resto de la línea, sin hacer: publicar; «Marchando» sin explicar; panel y Ajustes estirados en la compu; pines que tapan el filtro de distancia.
- ✅ (#918) ~~Los dos roles: `/assistant` fuera de la estética «Pase» y con poco contraste en oscuro; dictado sin aviso cuando el navegador no lo soporta y sin «cómo habilitarlo» con el permiso denegado~~: cabecera negra, «Enviar», contador sólo con 20 consultas o menos, letra blanca sobre el tomate; micrófono apagado con aviso sin soporte y permiso con el paso a paso.
- ✅ (#918) ~~Trabajador: «Disponible» con dos nombres; «Voy en camino» a un scroll y «Llegué» apagado sin razón; avatar de la bienvenida con «T» fija~~: el chip del Inicio dice «Recibo turnos» (la ubicación sigue siendo «Estoy disponible ahora»); «Voy en camino» arriba entre 2 h y 30 min antes y «Llegué» dice cuándo se habilita; el avatar usa la inicial del nombre. «Notificaciones push» pasó a «Avisos en el teléfono».
- ✅ (#918) Lo que vio Julieta en el teléfono: «Algo salió mal» tras un deploy (recarga sola si la versión servida es otra, con cualquier error); el fin pasa al día siguiente en «Cuándo»; «Eliminar mi cuenta» pregunta «¿Seguro…?» con «Cancelar»; logo tomate también en oscuro.

**Más adelante:** página propia sin conexión (el service worker sólo hace push), detalles del admin y de la landing, chat en oscuro, tarjeta «Nuevo en Oído» vacía, íconos que parecen filtros, estados vacíos sin salida, «Notificaciones push» como jerga.

**Arnés `tools/e2e-local`:** el simulado de Gemini no aceptaba el modelo desde #909 (arreglado en #915); los tokens del Google simulado no pasan desde #891 y el smoke da por fallida la captación, que está apagada a propósito (⚪).
