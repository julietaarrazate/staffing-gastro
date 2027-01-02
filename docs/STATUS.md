# STATUS.md — Estado vigente de Oído

> **Este archivo es corto a propósito y se edita en el lugar.** Dice qué está
> abierto hoy, nada más. Lo que pasó (qué se hizo, por qué, con qué PR) va en
> [`historial/`](./historial/README.md), **un archivo por cambio**. Antes del
> 2026-10-03 todo vivía acá en un solo archivo de 5.000 líneas: "Qué sigue"
> estaba en la línea 4.400, las sesiones gastaban de 4 a 9 llamadas en
> encontrarla, y el encabezado "Última actualización", que todos los PRs
> reescribían, chocaba en casi todos los merges. Ese archivo quedó congelado
> en [`historial/ARCHIVO-2026-07-a-2026-10-03.md`](./historial/ARCHIVO-2026-07-a-2026-10-03.md).
Si un comentario del código o un doc dice "ver `docs/STATUS.md` <fecha>",
esa entrada está en ese archivo: buscala por la fecha o el número de PR.

**Cómo se mantiene (en el mismo PR del cambio):**

1. Agregá `docs/historial/AAAA-MM-DD-tema.md` con lo que hiciste y por qué
   (plantilla en [`historial/README.md`](./historial/README.md)).
2. Si tu cambio abre o cierra un ítem de abajo, editá ese ítem. Lo resuelto
   **se borra** de esta lista (queda en el historial), no se tacha.
3. No agregues fechas de "última actualización" ni resúmenes de lo hecho a
   este archivo: eso es lo que hacía que dos PRs chocaran siempre.

---

## Quién está en qué

Una línea por PR abierto: quién, área, PR. Se agrega al abrir el PR y se borra en el
mismo PR que se mergea (`CLAUDE.md` → «Dos cuentas, un repo»). Si vas a tocar un área
de esta lista que no es tuya, avisá primero.

- **Abril** · Auditoría antes de la beta: lo que Julieta encontró probando el 27/12 y la lista de arreglos (fila 9 de la tabla de abajo y las que sigan). Sin PR abierto (del #981 al #986, del #989 al #993, el #998 y el #999 ya están en producción). Lo que viene toca «Publicar un turno» y el perfil del comercio, con la dirección exacta: avisar antes de tocar esas pantallas.
- **Abril** · «Publicar un turno» (`/shifts/new`) en dos pantallas, el chequeo del asistente y el borrador del turno. PR #1004.

---

## Auditoría antes de la beta (2026-12-23): por dónde va

Otra revisión, distinta de la del 2026-12-16 (abajo): recorrió la app de punta a punta con
datos reales de prueba y buscó dónde se traba. El informe completo está en una página privada
(«Auditoría antes de la beta»), en la cuenta de quien la pidió. Julieta dio el ok para seguir con
todas (2026-12-24); **cada paso a producción lleva su «sí»**. Cuando no quedan, se borra esta sección.

| Tanda | Qué cubre | Estado |
|---|---|---|
| 1a | El reloj interno no se para, el monitor avisa si se para, se puede volver a una versión anterior aunque haya cambiado la base, y las pruebas del servidor corren contra Postgres ([historial](./historial/2026-12-23-reloj-interno-y-volver-atras.md)) | ✅ En producción (#950) |
| 1b | Ningún turno queda trabado: salida sin marcar, cancelar un turno ya trabajado, persona elegida que no contesta, persona ocupada en ese horario ([historial](./historial/2026-12-23-ningun-turno-queda-trabado.md), [ADR-0053](./adr/ADR-0053-ningun-turno-queda-trabado.md)) | ✅ En producción (#953) |
| 2 | Que los avisos lleguen y digan la verdad: a cuántas personas se les avisó, qué es urgente, lo que la administración tiene que saber en el momento, y que cada aviso abra el turno del que habla ([historial](./historial/2026-12-24-avisos-que-dicen-la-verdad.md), [ADR-0054](./adr/ADR-0054-avisos-que-dicen-la-verdad.md)) | ✅ En producción (#955) |
| 3 | Que la pantalla no esconda ni prometa de más: los turnos que faltan en el panel, terminar el perfil, reseñas con insultos o teléfonos, y dos frases, una de la landing y otra de Candidatos ([historial](./historial/2026-12-24-nada-escondido-ni-prometido-de-mas.md)) | ✅ En producción (#956) |
| 4 | Que producción aguante la apertura: el cupo de pruebas y copias en GitHub, y abrir por tandas de invitados ([historial](./historial/2026-12-24-minutos-de-github.md), [ADR-0055](./adr/ADR-0055-corridas-repetidas-y-cupo-de-la-copia.md)) | ✅ En producción (#954). Queda un paso a mano: pasar la copia de la base a su propio cupo ([pasos](./reference/RESPALDO_DIARIO.md)) |
| 5 | Lo acordado no cambia: el pago de un turno publicado sólo sube, y «Voy», «Confirmar» y «Puedo ir ya» valen para lo que la persona vio ([historial](./historial/2026-12-24-lo-acordado-no-cambia.md), [ADR-0056](./adr/ADR-0056-lo-acordado-no-cambia.md)) | ✅ En producción (#960) |
| 6 | Un chat abierto no ocupa la base, cada imagen es de la cuenta que la subió, y el título «Así lo van a ver» se lee en claro ([historial](./historial/2026-12-24-chats-imagenes-y-un-titulo.md)) | ✅ En producción (#963) |
| 7 | «Hubo un problema»: cualquiera de las dos partes avisa que un turno salió mal antes de que se cierre solo; el turno queda en pausa y lo resuelve la administración ([historial](./historial/2026-12-26-hubo-un-problema.md), [ADR-0057](./adr/ADR-0057-hubo-un-problema.md)) | ✅ En producción (#964) |
| 8 | «Publicar turno» no cambia un turno que ya está publicado: antes de tocar un turno que ya existía mira que siga siendo un borrador, y el Panel suelta el borrador de la pestaña ([historial](./historial/2026-12-26-publicar-turno-no-pisa-el-publicado.md)) | ✅ En producción (#967) |
| Fase 1 | No perder lo que uno escribe: editar un turno, los chats y Soporte, el motivo cuando falla una postulación y el aviso del teléfono ([historial](./historial/2026-12-26-no-perder-lo-escrito.md)) | ✅ En producción (#966) |
| 9 | Lo que Julieta encontró probando en su teléfono (27/12), primera parte: la llegada no se rechaza por distancia cuando el turno sólo tiene el barrio, las cuentas invitadas nacen de prueba, el evento en el local lleva su dirección, «Mañana» entre los horarios, y dos detalles del último paso del evento ([historial](./historial/2026-12-27-llegada-sin-direccion-exacta-e-invitadas-de-prueba.md)) | ✅ En producción (#981) |
| 10 | Auditoría antes de la beta, segunda parte: lo que encontraron los repasos y no necesitaba una decisión de producto. Acceso («Reenviar mail» dice la verdad y tiene tope, el enlace vencido dice qué hacer, el control de robot avisa si no carga), comercio (un evento no se duplica, «Pedir más turnos» no repite puestos, el perfil espera a la imagen), administración (una cuenta eliminada no rompe «Personas»), reseñas públicas sin autor, el asistente no se graba, Soporte sin «Nuevo» mientras carga, un carácter nulo ya no da error del servidor, y el ensayo general al día (entradas del 2026-12-27 y 2026-12-28 en [historial](./historial/)) | ✅ En producción (#982) |
| 11 | Geolocalización antes de la beta, lo que no necesitaba una decisión: quien está en la puerta marca la llegada aunque el punto del local sea el centro del barrio ([historial](./historial/2026-12-28-en-la-puerta-y-con-el-centro-del-barrio.md)); «Va en camino» no promete minutos con una señal de más de cinco minutos ([historial](./historial/2026-12-28-va-en-camino-sin-minutos-con-senal-vieja.md)); si el teléfono no logra ubicarse, se prueba de nuevo y se dice qué pasó ([historial](./historial/2026-12-28-el-gps-que-falla-dice-la-verdad.md)) | ✅ En producción (#983) |
| 12 | «Buscar personas» en dos grupos ([ADR-0059](./adr/ADR-0059-quien-esta-ahora-y-quien-es-de-la-zona.md)): «Disponibles ahora» con su distancia y un pin, «De la zona» con su zona y un círculo con el número en el mapa; quien no abre la app hace 14 días no figura ni se cuenta; al publicar, «Le avisamos a 5 personas: 1 disponible ahora y 4 de la zona» ([historial](./historial/2026-12-28-quien-esta-ahora-y-quien-es-de-la-zona.md)). | ✅ En producción (#984) |
| 13 | «Cerca» sólo si es cerca: «Hay turno a la vuelta» y «cerca tuyo» sólo a menos de 3 km, más lejos «a N km»; la llegada suma al radio el margen de error que informa el teléfono, hasta 300 m; el mapa de «Buscar personas» abre mostrando a todas ([historial](./historial/2026-12-28-cerca-solo-si-es-cerca.md)). La llegada sin GPS, «Disponible ahora» de dos horas y el buscador de direcciones son las filas 15 y 16 | ✅ En producción (#985) |
| 14 | Turno urgente ([ADR-0060](./adr/ADR-0060-orden-del-urgente-y-persona-nueva.md)): en la lista de postulantes va primero la gente que el local conoce y después quien nunca faltó; una persona nueva vale neutro en calificación, no «cero estrellas»; en el urgente pesan los turnos hechos en el puesto en vez de los años declarados ([historial](./historial/2026-12-28-orden-del-urgente-y-persona-nueva.md)). Métricas cuenta los pedidos para ya sobre todos, también los que nadie tomó ([historial](./historial/2026-12-28-pedidos-para-ya-en-metricas.md)). El carril urgente («Puedo ir ya») está **prendido en producción desde el 28/12** (Abril; `URGENTE_DIRECTO=true` en Render, [historial](./historial/2026-12-28-carril-urgente-prendido.md)) | ✅ En producción (#986) |
| 15 | Llegada sin ubicación ([ADR-0061](./adr/ADR-0061-llegada-avisada-sin-ubicacion.md)): si el teléfono no logra ubicarse, la persona avisa que llegó y el comercio lo confirma con «Sí, llegó» (queda la hora del aviso, sin mover la puntualidad) o dice «Todavía no llegó»; con un aviso sin contestar no cae la ausencia automática ni el «No se presentó» del comercio, y a las dos horas decide la administración en «Problemas» → «Llegadas sin confirmar» ([historial](./historial/2026-12-28-llegada-avisada-sin-ubicacion.md)) | ✅ En producción (#989) |
| 16 | «Disponible ahora» dura dos horas y, quince minutos antes de apagarse, pregunta «¿Seguís disponible?» ([ADR-0062](./adr/ADR-0062-disponible-ahora-dos-horas.md), [historial](./historial/2026-12-28-disponible-ahora-dos-horas.md)); el buscador de direcciones busca al tocar «Buscar», muestra el barrio y sólo ofrece direcciones de la Ciudad de Buenos Aires ([historial](./historial/2026-12-28-buscador-de-direcciones-con-boton.md)); la consulta de Soporte sale hacia la IA sin mails ni números largos, con ejemplos de 90 días y nunca de cuentas eliminadas ([historial](./historial/2026-12-28-soporte-la-consulta-sale-sin-datos-personales.md)); la landing ya no dice que lo que se ve es de ejemplo ([historial](./historial/2026-12-28-landing-sin-el-aviso-de-ejemplos.md)). Quedan para la versión legal: renovar la posición al abrir la app y pasar el buscador al servicio del Estado (Georef) | ✅ En producción (#990) |
| 17 | Quién puede buscar personas: «Buscar personas» y la ficha de alguien con quien no hubo trato piden el mail confirmado y el perfil del local, con tope por cuenta, y el apellido se ve sólo si hubo trato ([historial](./historial/2026-12-28-quien-puede-buscar-personas.md)); la página pública de un turno se anuncia a Google sólo si el comercio está verificado y no muestra contactos en la vestimenta ni en la zona ([historial](./historial/2026-12-28-avisos-falsos-pagina-publica-del-turno.md)); un mail mal escrito se corrige antes de confirmarlo, con la contraseña, y los enlaces que salieron a la dirección vieja dejan de servir ([historial](./historial/2026-12-28-corregir-un-mail-mal-escrito.md)); `/historia` sin planes ni precios ([historial](./historial/2026-12-28-historia-sin-planes.md)). Límite conocido: un comercio verificado puede cambiarse el nombre y sigue anunciándose | ✅ En producción (#991) |
| 18 | Tanda del 29/12, lo chico: la vestimenta de un turno y la presentación, los idiomas y las certificaciones del perfil no se guardan con un teléfono, un mail, un usuario de redes o un enlace ([historial](./historial/2026-12-29-sin-contacto-en-perfil-y-vestimenta.md)); `/historia` sin «10 minutos», la promesa de zona sin día, a quien navega sin sesión no se lo graba, y la verificación avisa cuando se demora ([historial](./historial/2026-12-29-promesas-medicion-y-demora.md)) | ✅ En producción (#992) |
| 19 | Tanda del 29/12, reseñas y documentos: una reseña se publica cuando calificaron los dos o a los 14 días de terminado el turno, y «Descargar mis datos» no la adelanta ([historial](./historial/2026-12-29-resenas-que-se-publican-juntas.md)); las fotos de documento que se suben y no se envían a revisión se borran solas al día ([historial](./historial/2026-12-29-documentos-sin-enviar-se-borran-solos.md)) | ✅ En producción (#993) |
| 20 | Tanda del 29/12, lo que quedaba: arreglos chicos del servidor y de pantallas ([historial](./historial/2026-12-29-arreglos-chicos-del-servidor.md), [historial](./historial/2026-12-29-arreglos-chicos-de-pantallas.md)); acceso con hoja blanca y piezas grises ([historial](./historial/2026-12-29-acceso-hoja-blanca.md)); en administración, quién está activo ahora y «Personas» con color por sector ([historial](./historial/2026-12-29-admin-activo-ahora-y-personas.md)) | ✅ En producción (#998) |
| 21 | Locales validados ([ADR-0063](./adr/ADR-0063-locales-validados.md), [historial](./historial/2027-01-01-locales-validados-servidor.md)): el comercio tiene locales que valida la administración y el turno normal lleva su local; la regla dura entra apagada (`LOCALES_VALIDADOS_OBLIGATORIO`). Con sus pantallas: «Tus locales» en el perfil del comercio y «Para validar» en administración. Pedir un puesto ya son dos pantallas con el local elegido de la lista (parte B, [historial](./historial/2027-01-01-pedir-un-puesto-en-dos-pantallas.md)). Faltan: prenderla (antes, validar los locales que ya existen) y el evento en otro lugar con revisión (parte C) | 🟡 La primera parte está en producción desde el 2027-01-01 (PR #999), con la regla apagada. Faltan prenderla y las partes B y C |
| 22 | Un turno que ya empezó ([historial](./historial/2027-01-01-turno-que-ya-empezo.md), [ADR-0015](./adr/ADR-0015-turno-no-cubierto.md) y [ADR-0008](./adr/ADR-0008-asistencia-simplificada-y-no-show-automatico.md), actualizaciones del 2027-01-01): nadie se postula ni recibe una invitación pasados cinco minutos del inicio, y a quien eligen con el turno ya empezado se la espera desde que confirmó, sin que ese turno le mueva la puntualidad. Decidido por delegación de Abril con lo que recomendaba la auditoría (hallazgos A1 y A2) | ✅ En producción desde el 2027-01-01 (PR #999) |

El 2026-12-24 se repasó lo que ya estaba en producción (nada para volver atrás) y se evaluaron
los 39 puntos más chicos que quedaban: por qué cada cosa está así, quién lo decidió y si el
cambio choca con una regla. El veredicto de cada uno y lo que falta corregir están en la misma
página privada; cada tanda espera el ok de Julieta antes de programarse.

El estado al cierre del 2026-12-26 está en el [relevo](./planning/RELEVO_2026-12-26.md). Las
decisiones de Julieta de ese día, con el detalle, pasaron al repositorio privado cuando este
se hizo público.

**Para retomarla se empieza por acá**, una tanda por sesión y un PR por tanda, en este orden:

1. **Fase 1, no perder lo que uno escribe:** editar un turno, los chats, el motivo cuando falla
   una postulación y el aviso del teléfono. Hecha (#966, fila «Fase 1» de la tabla). Su
   segundo repaso dejó un hallazgo **para antes de abrir**: «Publicar turno» podía retomar
   un borrador que ya se había publicado desde el Panel y pisarlo. Hecho (#967, fila 8).
2. **Fase 2, servidor y datos.** Suma tres hallazgos del 2026-12-26 (sección 11 de las notas).
   La primera parte está hecha (#967, junto con «Publicar turno», para que las pruebas de
   GitHub corrieran una sola vez; [historial](./historial/2026-12-26-fase-2-servidor-y-datos.md),
   que dice qué quedó para otra tanda).
3. **Fase 3, publicar más rápido**, y el ensayo general (`tools/e2e-local/`) al día. Suma dos
   hallazgos del 2026-12-26 que llevan decisión de Julieta (misma sección).
4. **Fase 4, textos legales:** en una sola versión nueva, al final
   ([ADR-0044](./adr/ADR-0044-posthog-medicion-y-grabacion.md)). Incluye describir «hubo un
   problema» en los Términos (ADR-0057).
5. **Después de abrir:** los detalles.

El 2026-12-26, al retomarla, se buscó qué había quedado sin revisar. Lo que se encontró y las
partes que todavía no miró nadie están en la sección 11 de `notas/pendientes.md`; se revisan de
a una, con la fase que las toca.

En la página, el archivo `notas/pendientes.md` dice de cada punto por qué está así, dónde se toca,
qué rompe y qué se decidió no hacer. Las decisiones que faltan están en «Para decidir».

---

## Revisión previa a la beta (2026-12-16): por dónde va

Pedido de Abril. Revisión general antes de abrir la beta, en tandas, un PR por tanda. **Para
retomarla se empieza por acá.** No hay un documento aparte: la lista salió de la sesión
«Auditoría previa a beta» de Abril (2026-12-16), que la mandó el 2026-12-18.
Cuando una tanda se mergea, su PR actualiza su fila; cuando no quedan tandas, se borra esta
sección y queda la bitácora.

| Tanda | Qué cubre | Estado |
|---|---|---|
| 1 | El alta aguanta una tanda de gente sin trabar el resto ([ADR-0040](./adr/ADR-0040-alta-con-sesion-y-tope-de-hashes.md)) | ✅ En producción (#873, 2026-12-17) |
| 2 | Generación de sesiones por cuenta ([ADR-0041](./adr/ADR-0041-generacion-de-sesiones.md)): cierra el pendiente P1 de la renovación de sesión con candado por cuenta | ✅ En producción (#875, 2026-12-17) |
| 3 | Validaciones: dirección de los avisos push, datos dentro de los mails, tope de subidas por cuenta | ✅ En producción (#876, 2026-12-17), mergeado con GitGuardian en rojo por decisión de Abril. Falta que Julieta marque los dos avisos como falso positivo (primer ítem de «Qué sigue») |
| 4 | Textos de la verificación de identidad y de los avisos | ✅ En producción (#881, 2026-12-17). Queda: `docs/TRUST_SYSTEM.md` todavía dice que la verificación es opcional ([historial](./historial/2026-12-17-textos-de-la-verificacion.md)) |
| 5 | Identidad: el nombre verificado queda fijo (lo cambia la admin, con motivo); cola de verificación con páginas, filtros y prioridad a quien tiene postulación o turno; mail diario a la admin con el tamaño de la cola | ✅ En producción (#890, 2026-12-18) |
| 6 | Ingreso y recuperación de contraseña más firmes; dos altas simultáneas con Google o invitado sin error interno | ✅ En producción (#891, 2026-12-18) |
| 7 | Abuso entre usuarios: topes diarios por comercio para publicar y asignar, «Reportar» en el chat y otros límites de contenido | ✅ En producción (#892, 2026-12-18) |
| 8a | Mails: tope propio por día y por prioridad, debajo del cupo gratis del proveedor, con aviso a la admin ([historial](./historial/2026-12-18-tope-diario-de-mails.md)) | ✅ En producción (#887, 2026-12-18) |
| 8b | Carga: la lista de disponibles se recorta por zona en la base, el límite del alta cuenta por red (30 cada 10 minutos, IPv6 por bloque), búsqueda por email con índice, reconexión del chat escalonada ([historial](./historial/2026-12-18-carga-del-pico.md)) | ✅ En producción (#889, 2026-12-18) |
| 9 | Panel de admin y datos: registro consultable de las acciones de admin; el monitoreo de errores sin datos personales | ✅ En producción (#893) |
| 10a | Accesibilidad y entrada: título de pestaña por pantalla, foco del menú del celular, borde de los campos, etiqueta de «Años de experiencia», foto del acceso pedida desde el HTML ([historial](./historial/2026-12-18-accesibilidad-y-entrada.md)) | ✅ En producción (#893) |
| 10b | Orden: docs que se contradicen (incluido `TRUST_SYSTEM.md`); pruebas con fecha vencida; acciones de GitHub fijadas por SHA; CORS; topes de Gemini debajo del cupo | ✅ En producción (#893) |
| 11 | Avisos de cupo: mail a la admin al 80 % y al 95 % del cupo de Gemini, Cloudinary y Neon; pasos a mano para Cloudflare, GitHub y Sentry ([historial](./historial/2026-12-18-avisos-de-cupo.md)) | ✅ En producción (#896) |
| 12 | Endurecimiento final: imágenes de perfil sólo de la subida propia, topes de subida más bajos, límites del chat en vivo y del asistente por cuenta, quitar el rol de admin, turnos sin pago de $0, fotos de identidad achicadas en el navegador, token fuera de la barra de direcciones, `/admin` fuera de los buscadores, guía de incidentes ([backend](./historial/2026-12-18-endurecimiento-backend.md), [navegador](./historial/2026-12-18-endurecimiento-navegador.md)) | ✅ En producción (#899) |
| 13 | Chat del turno y asistente acotados: mensajes de hasta 500 caracteres, sin links, sin teléfonos hasta que el turno está confirmado, sin pedidos de códigos ni de plata por afuera; el asistente sólo responde sobre Oído y nunca sobre lo interno ([historial](./historial/2026-12-18-chat-y-asistente-acotados.md)). Pendiente: pausa del chat por reportes (necesita guardar a quién se reporta) | ✅ En producción (#900) |
| 14 | Ubicación del momento: con «Disponible ahora» prendido, Inicio, Mapa y Buscar miden desde donde está la persona y no desde el domicilio; textos en el onboarding y del lado del comercio; `/privacidad` actualizada ([historial](./historial/2026-12-19-ubicacion-del-momento.md)) | ✅ En producción (#902) |
| 15 | Asistente intérprete: resuelve horas ambiguas con el reloj, calcula el fin por duración, deja un pre-chequeo con doble confirmación en turno, evento y turno repetido, horario y pago por puesto en eventos, «estoy libre el sábado» para el trabajador y el cupo a la vista ([historial](./historial/2026-12-19-asistente-interprete.md)) | ✅ En producción (#903) |
| 16 | Email sin confirmar (se puede entrar y mirar, no publicar ni postularse; recordatorios a los 3 y 7 días), nombre del titular fuera de la ficha pública del comercio y plazo de 48 horas hábiles de revisión de identidad a la vista ([historial](./historial/2026-12-19-email-sin-confirmar.md)) | ✅ En producción (#904) |
| 17 | Pantalla «Servicios» del panel de admin: uso y cupo de cada servicio con semáforo, los que se miran a mano con su plan, vencimientos cargados a mano y mail 30 y 7 días antes; ADR-0030 corregido (Cloudflare es pago) ([historial](./historial/2026-12-19-pantalla-servicios.md)) | ✅ En producción (#906) |
| 17b | «Servicios»: los vencimientos pasan a ser un almanaque que dice cuánto hay que pagar cada mes (importe, pesos o dólares, y si se repite todos los meses o todos los años); en «Hoy», los pendientes y las secciones llevan la esquina del botón ([historial](./historial/2026-12-26-almanaque-de-vencimientos.md)) | ✅ En producción (#969) |
| 17c | «Servicios»: la hoja del almanaque se pasa también con el dedo (las flechas quedan) y lleva el ícono aunque el servicio esté escrito distinto. Los enlaces de las páginas públicas y la barra de arriba de Administración, sin píldora ([ADR-0058](./adr/ADR-0058-barra-de-arriba-sin-pildora.md)). Regla nueva: [«hecha a mano, no una planilla»](./design-system/hecha-a-mano.md) ([historial](./historial/2026-12-26-almanaque-deslizar.md)) | ✅ En producción (#971) |
| 17d | «Servicios» en el teléfono: el almanaque es más bajo y «Próximos» se ve sin deslizar (a 390 × 844, el mes entero y dos cobros); íconos de Google, Linear y Claude; con la página agrandada el gesto no pasa de mes; fondo propio al pasar el mouse por la barra de arriba ([historial](./historial/2026-12-26-almanaque-compacto.md)) | ✅ En producción (#972) |
| 17e | Pantallas «hechas a mano» ([regla](./design-system/hecha-a-mano.md)): en el teléfono, «Uso y cupo» de «Servicios» en fichas con el estado en palabras ([historial](./historial/2026-12-26-uso-y-cupo-en-fichas.md)) y «Cargar vencimiento» en una hoja que sube ([historial](./historial/2026-12-26-cargar-vencimiento-en-hoja.md)); «Publicar para un evento» en tres pasos, con el día de cada puesto a la vista y aviso si no se sabe si se publicó ([historial](./historial/2026-12-26-evento-en-pasos.md)); «Editar perfil» por partes que se guardan solas ([historial](./historial/2026-12-26-editar-perfil-por-partes.md)) | ✅ En producción (#973). Lo que sigue (la segunda vuelta del evento y del perfil y el resto de las pantallas) está en «Qué sigue»; el evento en dos pasos ([historial](./historial/2026-12-27-evento-hecho-a-mano.md)), el perfil como ficha ([historial](./historial/2026-12-27-editar-perfil-hecho-a-mano.md)) y el puesto con su ícono ([historial](./historial/2026-12-27-publicar-turno-puesto.md)) son del 2026-12-27 |
| 17f | Administración en el teléfono y la tablet: un solo bloque negro arriba y abajo todo claro, con tarjetas y botones del mismo gris; la compu no cambia ([historial](./historial/2026-12-27-administracion-un-solo-negro.md)). En toda la app los botones se hunden al tocarlos ([historial](./historial/2026-12-27-el-boton-contesta.md)) | ✅ En producción (#976) |
| 17g | Administración en la compu con el mismo estilo claro y usando toda la pantalla (a 1440 y 1920 px entran más tarjetas por fila); en el teléfono, la cabecera que se achica, tirar para actualizar (Turnos en vivo y Soporte) y los minutos que suben ([historial](./historial/2026-12-27-administracion-en-la-compu.md)) | ✅ En producción (#977) |
| 18 | PostHog con medición completa ([ADR-0044](./adr/ADR-0044-posthog-medicion-y-grabacion.md)): grabación de sesiones con los campos tapados, clics, mapas de calor y el embudo; identifica sólo con el id interno y el rol; la admin, `/admin`, «Ver como», el chat, la verificación de identidad y de comercio y el CV quedan afuera; `localStorage` sin cookies, servidores en la UE, empaquetado con la app (ningún `script-src` nuevo), topes propios; apagado sin `NEXT_PUBLIC_POSTHOG_KEY`. **El texto de `/privacidad` no cambia en este PR** ([historial](./historial/2026-12-19-posthog.md)) | ✅ En producción (#907), prendido desde el build del merge (2026-12-19): el proyecto de PostHog está configurado y la clave cargada en Cloudflare; mide, sólo en `oido.com.ar` (las vistas previas no miden) ([estado](./reference/PENDIENTE_OPERATIVO.md)). **Antes de abrir la beta a gente fuera del grupo de prueba:** `/privacidad` + versión de términos y la declaración en la AAIP (condición del ADR-0044) |
| 19 | Baja de cuenta y exportación de los datos propios desde Ajustes → «Tus datos»: descarga en JSON y baja con contraseña; se rechaza con turnos sin terminar, con turnos trabajados sin pagar, para admin y para cuentas suspendidas; la cuenta queda anonimizada y el email libre ([historial](./historial/2026-12-19-baja-y-exportacion.md)) | ✅ En producción (#908, 2026-12-19), mergeado con GitGuardian en rojo por decisión de Julieta: era un valor de prueba. El texto de `/privacidad` sobre la baja va con el paso legal final |
| 20 | Gemini: la tabla del nivel gratuito de AI Studio (2026-12-19) no lista `gemini-3.5-flash`, el modelo por defecto; figuran «3.5 Flash Lite» (500 pedidos por día), «3.6 Flash» (20) y «3 Flash» (20). Los topes propios suman 200 | ✅ En producción (#909, 2026-12-19): `gemini-3.5-flash-lite` con reserva y topes por persona. Medido con «Medir el asistente»: 37 de 40 casos enteros (124 de 128 campos). El día nombrado («el jueves», «mañana») lo calcula el servidor, no el modelo |
| 21 | Recorrida previa a la beta (punto 6): trabajador, comercio y admin, 390 y 1280, claro y oscuro, voz y push por código; 44 hallazgos confirmados por un segundo agente ([historial](./historial/2026-12-19-recorrida-previa-beta.md), lista en [BETA_TABLERO](./planning/BETA_TABLERO.md) → «Etapa 7») | 🔵 Arreglos «antes de la beta» en este PR: la admin vuelve a ver el DNI y la selfie (CSP), el mapa de Buscar encuadra los turnos al abrir, «Mi plan» dice que en la beta no se cobra y las propinas arrancan sin tildar. Falta: la tanda «primera semana» y, al final, `/privacidad` con términos nuevos (Julieta: lo legal va último) |

**Lo que sigue después de la fila 18, en orden (aprobado el 2026-12-19):** (3) baja de cuenta y exportación de datos desde el perfil; (4) resto del dashboard en un solo PR: embudo en «Métricas», clientes y comercios inactivos en «Personas», resumen en «Hoy» y la marca de email confirmado; (5) dejar Claude preparado y apagado como alternativa a Gemini (Gemini sigue siendo el proveedor; el juego de 40 casos de `backend/scripts/eval_asistente.py` no se corre sin el «sí»); (6) revisión completa de funcionalidad y experiencia, renderizada, con lista priorizada. **Forma de trabajo acordada:** pocos PRs, la suite de pantalla completa se corre en la sesión antes de marcar un PR listo, pocos agentes a la vez. **Sin plan todavía:** pausar el chat cuando hay un reporte y la accesibilidad grande. **A recordar en cada cierre de tanda:** la inscripción de la base en la AAIP, antes de la beta; y, antes de abrirla a gente fuera del grupo de prueba con consentimiento, el texto de `/privacidad` con la grabación de sesiones de PostHog y la versión nueva de los términos (condición del [ADR-0044](./adr/ADR-0044-posthog-medicion-y-grabacion.md)): va al final, después de la revisión general.

**Estado al 2026-12-20 a la noche (para la sesión que siga, también si retoma Abril; pedido: Julieta).** Leer esto primero; el párrafo de abajo es el de la mañana.

- **En producción hoy** (todo con CI completa en verde y squash): #915 a #917 (recorrida, tandas 1 y 2), #918 (tanda 3: asistente «Pase», recarga sola tras un deploy), #919 (puntualidad y uso del plan, ADR-0047/0048), #920 (invitar a un turno, ADR-0046, y Buscar del comercio sin local desde donde estás), #921 y #922 (tanda 5: sin conexión, admin, acceso, pantallas; chat en oscuro con globo propio en tomate y el ajeno en blanco), #923 (versión de la app en Sentry, sin ruido de versiones viejas), #924 (micrófono y avisos: un solo módulo de capacidades y cartel «cómo habilitarlo»), #925 (cuentas de prueba, ADR-0049, migración 0080), #926 (guardián de diseño: una prueba que recorre todas las pantallas), #927 (recarga por versión determinista), #928 (CI con cupo de minutos, ADR-0050), #929 (estados vacíos que dicen qué hacer y botones apagados que dicen por qué), #930 (glosario sin jerga ni inglés, con prueba) y #931 (mapa con un solo criterio para dónde abre, y «Sin conexión» que se recupera aunque la red vuelva mientras recarga).
- **El repo es privado** desde el 2026-12-20. Regla de minutos (ADR-0050, ADR-0055 y `CLAUDE.md`): en borrador sólo corre Seguridad; al marcar «listo para revisión» corre pytest (si se tocó el backend) y la E2E esencial (`frontend/e2e/ESENCIALES.txt`); la E2E completa con la etiqueta `e2e-completa`, los jueves y a mano. Suites completas en la sesión antes de marcar listo; si el cambio es sólo de la landing, la corta (ADR-0051). Guía para los otros repos de Julieta: `docs/reference/CI_MINUTOS.md`.
- **Este PR (#932):** pytest en paralelo en CI (`-n auto`, la mitad de los minutos del backend) y dos ajustes chicos de «Sin conexión».
- **Asistente al publicar (#933):** Julieta dictó «Necesito un mozo para hoy son 6 horas pago $70,000 a partir de las 8 de la noche» y sólo se cargó el puesto. Arreglado: el servidor lee del texto día, hora, duración y monto (completa o corrige sin duda, nunca borra lo del modelo), una sola lista de «qué falta», «Editar» vuelve al chequeo, y aviso claro si el local no tiene dirección. Si #933 no está mergeado, terminarlo antes que lo demás.
- **Sigue, en este orden:** (1) monitores de Sentry de la web y la API (gratis); (2) tanda 4: comercios por barrio con Overture Maps (antes confirmar que es gratis y su cupo); (3) lo que queda de «más adelante» en la Etapa 7 del [tablero](./planning/BETA_TABLERO.md); (4) **al final**, `/privacidad` y términos con versión nueva, después de que Julieta los vea con legales (no empezar antes), con la lista de servicios que reciben datos.
- **Precios:** Julieta fijó los de cuando se cobre (ver «4. Precios y planes» más abajo); hoy no se cambia nada en la app.
- **De Julieta:** inscribir la base en la AAIP (PostHog con grabación, proveedor en la UE); copiar los precios en su documento privado; en Personas, marcar «De prueba» sus cuentas, las de Abril y los comercios inventados, y corregir a mano los números de prueba en cuentas reales (el 0% de puntualidad de Abril); probar en un teléfono de verdad el micrófono, los avisos (iPhone con la app instalada), el alta con Google, el mapa, un turno completo con invitación y la página sin conexión; aprobar rápido las verificaciones en la beta; decidir si da las credenciales gratis de Cloudflare (versiones viejas que no se rompen al publicar) y de Sentry (línea exacta de cada error); mirar en GitHub → Settings → Billing el consumo de minutos de Oído y Cuadra a fin de mes.
- **Cómo se trabajó:** cada arreglo con plan corto, revisado por otro agente que intenta romperlo, suites completas en la sesión, PR listo, CI completa en verde y squash. Las capturas de la recorrida no van al repo.

**Estado al 2026-12-20 (para la sesión que siga, también si retoma Abril; pedido: Julieta).** Hecho el punto (6): la recorrida previa a la beta (47 hallazgos, 44 confirmados por un segundo agente). La lista con capturas está en una página privada de Julieta (link en [el tablero](./planning/BETA_TABLERO.md), «Etapa 7»); las capturas no van al repo (es público). En producción: #915 (DNI y selfie visibles en Verificación, mapa encuadrado, «Mi plan» sin cobro, propinas sin tildar), #916 (tanda 1: comercio y acceso) y #917 (tanda 2: admin). **En este PR (tanda 3):** asistente con estética «Pase», avisos del dictado, «Voy en camino» arriba, «Recibo turnos», «Avisos en el teléfono», y lo que Julieta vio en el teléfono: la app se recarga sola si quedó abierta de antes de un deploy (era el «Algo salió mal» en todas las pantallas), la fecha de fin pasa sola al día siguiente, «¿Seguro que querés eliminar tu cuenta?» con «Cancelar», y el logo en tomate también en oscuro. **Siguen, decididos por Julieta, en este orden (un PR cada uno):**
1. **Invitar a un turno** (ADR-0046). El comercio invita a mano, desde la ficha, `/search` o «Recomendados», a personas verificadas y con «Recibo turnos» prendido: una invitación por persona y turno, como máximo 10 vigentes por turno, 150 por comercio por día y 5 recibidas por persona por día. Vence según la urgencia (empieza en menos de 3 h: 15 min; en menos de 24 h: 1 h; si no, 4 h; nunca después del inicio); las vencidas o rechazadas liberan el lugar. Aceptar («Voy») confirma directo si el turno sigue libre (el primero que acepta; sin sobre-asignar, por el bloqueo optimista del turno); tarde = «Ya se cubrió». Tabla aparte `shift_invitations` (migración 0079); no da acceso al CV; no descuenta del plan. El panel empuja «Nadie se postuló todavía: invitá a gente cerca» pasado el mismo tiempo, y muestra «le falta verificar su identidad» / «Ver postulantes» cuando ningún postulante es elegible (`eligible_applicants_count` en `GET /shifts/me`). Medición en PostHog (enviadas, aceptadas, rechazadas, vencidas, cubierto por invitación o por postulación). Fase 2: eventos con varios puestos; mostrar si la persona «suele responder»; mezclar gente nueva en «Recomendados».
2. **Puntualidad y uso del plan** (ADR-0047 y ADR-0048, migración 0078). Puntualidad: un turno sin llegada marcada no cuenta; el porcentaje se muestra desde 3 turnos que cuentan (antes, «sin datos todavía»); al dejar la reseña, si no hubo llegada marcada, el comercio responde «¿Llegó a horario? Sí / No» y eso cuenta; se recalcula lo existente (había trabajadores con 0% injusto). Uso del plan: un turno cuenta cuando se asignó y se completó, no al publicar (modifica ADR-0005); hoy no se cobra, sólo queda registrado.
3. Tanda 4: volver a traer comercios por barrio con Overture Maps (gratis; antes confirmar el cupo). Tanda 5: los «más adelante» de la Etapa 7.
4. Al final: `/privacidad` y términos con versión nueva (Julieta lo dejó para el final porque puede cambiar).

Si el trabajo de los puntos 1 y 2 no llegó a un PR (vivía en ramas locales de una sesión en la nube), se rehace desde estas reglas. **De Julieta:** inscribir la base en la AAIP (declarando PostHog con grabación, proveedor en la UE); probar en un teléfono el micrófono, un aviso push, el alta con Google y el mapa; para probar «elegir» de punta a punta, la cuenta de prueba del trabajador tiene que subir DNI y selfie y la admin aprobarla en Verificación.

**Estado al 2026-12-19 a la noche (para la sesión que siga; pedido: Julieta).** En producción hoy: «Servicios» (#906), PostHog con grabación (#907), baja y exportación (#908), Gemini gratis con reserva y topes por persona (#909), dashboard (#910), Claude preparado y apagado (#911, ADR-0045), sesiones abiertas con «Cerrar las demás» y mail a la admin por dispositivo nuevo (#912, migración 0076), panel de admin en el teléfono (#913) y el dictado de los asistentes con texto en vivo y aviso de error (#914). **Gemini:** `gemini-3.5-flash-lite` con reserva; tres mediciones de 40 casos (36, 35 y 37 enteros), las tres con el «sí» de Julieta; no correr otra sin preguntarle. La medición es la corrida manual «Medir el asistente» (`.github/workflows/medir-asistente.yml`, secreto `GEMINI_API_KEY` del repo). **Sigue, en este orden:** (6) la recorrida completa de funcionalidad y experiencia (trabajador, comercio y admin; teléfono y escritorio; claro y oscuro; voz y push incluidos), con capturas y la lista en «antes de la beta», «primera semana» y «más adelante», en una sesión nueva; los arreglos «antes de la beta» que salgan; y el paso legal final: `/privacidad` (PostHog con grabación y `localStorage`, baja y exportación y qué se conserva) con versión de términos nueva, antes de abrir a gente de afuera. Además, dejar consistente en los docs que el repo es público. **De Julieta:** marcar como falso positivo el incidente 43589968 de GitGuardian; probar en el teléfono una sesión grabada en PostHog (cuenta que no sea admin, en `oido.com.ar`, sin bloqueador), el micrófono y un aviso push; mirar la tarjeta de Neon y cargar los vencimientos en `/admin/servicios`; decidir cuándo pasar el repo a privado (la regla «Proteger main» deja de aplicarse en privado con plan gratis); **inscribir la base en la AAIP**, declarando la medición y grabación con PostHog (proveedor en la UE). Criterio de Julieta para el panel: «lo más simple para quien administre». Cada PR va en una rama nueva `claude/<tema>-<número>`.

Las tandas 5 a 10 son la propuesta del 2026-12-18. **Orden aprobado ese día:** primero lo que
frena una tanda grande de altas (8a, 8b), después la 5 y el resto como están; un PR cada una, con
plan aprobado antes de editar. **Presupuesto (2026-12-18):** todo en plan gratis hasta ver la
reacción a la beta; Render pasa a Starter el 2026-12-31 y cualquier otro plan pago se decide sobre
la marcha. El detalle vive en la sesión
«Auditoría previa a beta» (2026-12-16) de Abril; acá va solo el tema, porque el repo es público.

**Necesitan una decisión de producto antes de entrar en una tanda:** el plazo de revisión de
identidad que se pueda prometer; hasta cuándo vive el chat después del turno; qué ve quien se
registra fuera de Buenos Aires (aviso o lista de espera); un recordatorio a quien dejó el alta a
medias; las métricas del embudo (perfil completo, identidad enviada y verificada, primera
postulación, primer turno); y el procedimiento escrito para la baja y la supresión de datos.

**Pendientes de panel o de una persona:** marcar los dos falsos positivos de GitGuardian
(primer ítem de «Qué sigue»); proteger `main` en GitHub; DMARC más estricto; vaciar
`GUEST_ACCESS_PIN` el día que abre; Render a Starter (2026-12-31); mirar planes y cupos de
Neon, Cloudinary y Resend; probar en celulares de verdad (instalar la app, avisos en iOS, GPS
del check-in); decidir quién opera la cola de verificación, el soporte y las alertas; lo legal
(AAIP, que ahora tiene que declarar también la grabación de sesiones y a PostHog como
proveedor en la UE, y el texto de `/privacidad` que la describa: condición del ADR-0044).

**Lo que la revisión deja abierto** (detalle en los ítems de «Qué sigue»):

- 🟠 Dos altas simultáneas con Google del mismo email: una termina en error interno. Sin
  decidir si se arregla.
- 🟠 Probar que el mail del monitor de `/health/db` llega con una caída real.
- 🟠 Trámite del 2026-12-31: Render a Starter (`reference/PENDIENTE_OPERATIVO.md`, punto 4).
- 🟢 Los topes de intentos y de subidas viven en la memoria de cada proceso
  (`core/rate_limit.py`): con más de una instancia de Render cada una cuenta por separado.
  Hoy hay una sola; revisar antes de escalar.

**Otros pendientes de seguridad que siguen abiertos de revisiones anteriores:** tope global
diario de Gemini y email verificado para usar la IA, y la CSP con `unsafe-inline` (ítem 11
de «Qué sigue»); el cobro con Mercado Pago (CON-06, CON-07, CON-09) y PRI-07 y PRI-09, antes
de prender el cobro (tablero de la beta).

---

## Qué sigue (estado vigente)

Si arrancás una sesión sin otra instrucción, esto es lo que hay, en orden.

- **Recordatorios de verificación: los mails están apagados (2027-01-02).** Desde el cambio de
  la cola de locales ([ADR-0065](./adr/ADR-0065-recordatorios-de-verificacion.md)) el comercio sin
  constancia recibe un aviso en la app a los 3 y a los 7 días, y administración tiene «Recordarle»
  en la ficha de quien trabaja. El mail de esos recordatorios sale sólo con
  `VERIFICATION_REMINDER_EMAILS_ENABLED`, que nace apagado: `/privacidad` enumera los mails que
  manda la app y éstos no figuran. Se prende cuando el texto los nombre (va con la revisión legal,
  con la versión de los términos subida en el mismo cambio). Pedido: Abril.
- **Pantallas «hechas a mano»: lo que sigue (pedido de Julieta, 2026-12-26).** La regla está
  en [`design-system/hecha-a-mano.md`](./design-system/hecha-a-mano.md). Hechas: «Servicios»
  en el teléfono, Administración entera (#976 y #977), el Panel del comercio (#979) y, desde el
  2026-12-27, «Publicar un turno» (el puesto con su ícono), «Publicar para un evento» en dos pasos y
  «Editar perfil» de quien trabaja como ficha: íconos en gris y el elegido en tomate.
  Sigue el resto del comercio y de quien trabaja, de a una pantalla, cada una con su dibujo «hoy /
  propuesta» antes de programar. El tablero
  de pantallas, los dibujos y las instrucciones para seguir están en el repositorio privado
  (`pantallas/TABLERO_HECHA_A_MANO.md` y `relevo/PARA_SEGUIR_PANTALLAS.md`). Del #973 quedó
  anotado: en los carteles de confirmación, en claro, el botón secundario se lee como texto
  (el servidor ya dice «hasta 25 personas en total», igual que la web, desde el 2026-12-29).
- **Relevo del 2026-12-26 (empezá por acá).** Qué pasó a producción ese día y por dónde
  seguir: [`planning/RELEVO_2026-12-26.md`](./planning/RELEVO_2026-12-26.md). El relevo entero
  (decisiones de Julieta, lo aprobado sin programar y lo dibujado sin empezar) está en el
  repositorio privado `julietaarrazate/oido-privado`: **este repositorio es público desde el
  26/12 a la noche**.
- **Landing «/»: lo que quedó de la tanda del 2026-12-21** (PR #935). Las cuatro fotos de
  squareup.com del fondo ya no están: el PR #940 puso fotos propias, y con él corrió la E2E completa.
  Julieta decidió el 2026-12-27 que el pie diga que las personas, los locales y los pagos son de
  ejemplo ([historial](./historial/2026-12-27-landing-ejemplos-y-promesas.md)). Falta mirar
  la landing en un iPhone real. Detalle en
  `docs/historial/2026-12-21-landing-tarjetas-que-pasan.md` y
  `docs/historial/2026-12-22-inicio-fotos-propias-y-comanda.md`.
- 🔴 **Antes de abrir la beta: marcar en producción las cuentas de prueba** (ADR-0049, lo hace
  la admin desde «Personas» → ficha → «Cuenta de prueba»; no se hizo desde el código). Ya
  quedan marcadas solas, por la migración 0080, las dos de «Ver como» (`prueba.trabajador` y
  `prueba.comercio`). Las que **parecen** de prueba y hay que revisar una por una antes de
  marcar: las cuentas de trabajador y de comercio con las que Julieta y Abril probaron la app
  (entre ellas la de trabajador de Abril, cuyo 0 % de puntualidad salió de turnos de prueba), y
  los comercios inventados para publicar turnos de prueba (buscarlos en «Personas» por nombre y
  en los turnos recientes de esas fichas). Las invitadas (`invitado.*`) no se marcan: son la
  puerta «Explorar sin cuenta» y ya están fuera de las métricas. Ojo: lo que esos turnos ya
  sumaron a la puntualidad, turnos completados o cancelaciones de una cuenta **real** no se
  recalcula (las reseñas sí); si alguna cuenta real quedó con números de prueba, avisar para
  corregirla a mano. Después de marcar, probar «Elegir» y «Voy» con «Marcar identidad
  verificada» en el trabajador de prueba.
- 🟡 **Para Julieta: dos avisos de GitGuardian para marcar como falso positivo** (incidentes
  43428416 y 43434015, «Generic High Entropy Secret» en
  `backend/tests/test_push_direccion_y_envio.py`). Eran direcciones de ejemplo inventadas en un
  test, en commits intermedios del #876; el código que llegó a `main` ya no las tiene. El #876 se
  mergeó con ese check en rojo por decisión de Abril (2026-12-17). Se resuelve en el panel de
  GitGuardian: cada incidente → «Ignore» → «False positive».
- 🟡 **Para Julieta: otros dos avisos de GitGuardian para marcar como falso positivo**
  (incidentes 44323700 y 44323699, «Generic Password»). Eran dos contraseñas inventadas de
  cuentas de prueba, en la primera subida del PR #968, que se cerró sin mergear: su contenido
  entró por el #967 y el código de `main` no las agrega. Mismo camino en el panel.
- 🟠 **Dos altas simultáneas con Google del mismo email** (o la primera cuenta invitada pedida
  dos veces a la vez) terminan en error interno para una de las dos; la otra entra. El alta por
  mail ya contesta 409 (ADR-0040). Sin decidir si se arregla y cómo.
- 🟠 **Capacidad del alta: lo que falta fuera del código** (ADR-0040). Los valores del tope
  para el plan Free, el monitor de `/health/db` (en Sentry) y la regla de Cloudflare quedaron
  hechos el 2026-12-17 (Abril). Falta: **probar que el mail del monitor llega** con una caída
  real, y el **trámite del 2026-12-31**, acordado con Abril el 2026-12-17 y paso a paso en
  [`PENDIENTE_OPERATIVO.md`](./reference/PENDIENTE_OPERATIVO.md) (punto 4): Render pasa a
  Starter; en el mismo paso se borran las dos variables del plan Free (un solo reinicio); el
  «spend limit» de compilaciones va en USD 0; un PR cambia `plan: free` en `render.yaml`; y
  desde enero se mira el ancho de banda una vez por mes. El tope de `/health/db` (5 s) y el
  monitor cada 30 minutos no cambian. Mientras Render siga en Free, el backend usa casi todas
  las 750 horas gratis del workspace: si se pasan, queda suspendido hasta el mes siguiente
  ([ADR-0030](./adr/ADR-0030-cupo-gratis-y-topes-de-gasto.md), notas de Render).
- 🟢 **Evals de los agentes: casos más difíciles** ([ADR-0042](./adr/ADR-0042-evals-de-agentes.md),
  [guía](./reference/EVALS_AGENTES.md)). La referencia del revisor dio 10 de 10: con estos casos se ve si
  un cambio de `CLAUDE.md` o del agente lo empeora, no si lo mejora. Cada falla real que el revisor deje pasar
  (o cada falso positivo) se suma como caso, ya corregida. Antes de comparar dos versiones por un caso de
  diferencia, subir a 3 repeticiones de los 20 casos (60 corridas, con el «sí» de Abril o de Julieta).
  **Próxima tanda, acordada con Abril (2026-12-17), en un PR y una sesión nuevos:** (1) correr los 10 casos
  que no están en la referencia y (2) los 20 con Haiku, que no llega al techo (40 corridas en total, con
  `--max-corridas 40`); con eso, (3) escribir 6 a 8 casos más difíciles (falla escondida entre cambios
  correctos, falla que se ve leyendo otro archivo, descripción del autor que cita algo que no existe,
  controles que parecen sospechosos) y elegir una referencia nueva que deje ver mejoras.
- 🔵 **Identidad visual de la app, más parecida a la landing «Pase»** (2026-12-13): la lleva
  Abril desde su cuenta, con autorización de Julieta para todo el repo; su ok y su «sí» valen
  como los de Julieta (`CLAUDE.md` → «Quién autoriza»). La landing es negra con tomate y
  tiza (`docs/design-system/marca-hoy.md`).
  **Primer paso (2026-12-14):** las cinco pantallas de acceso ya llevan la estética de la
  landing ([ADR-0038](./adr/ADR-0038-acceso-pase.md),
  [historial](./historial/2026-12-14-acceso-pase.md)). **Segundo paso (2026-12-14):** todo
  el adentro de la app, de una vez ([ADR-0039](./adr/ADR-0039-adentro-pase.md),
  [historial](./historial/2026-12-14-adentro-pase.md)). **Tercer paso (2026-12-14):** los
  nueve mails, con el encabezado negro, el «oído» escrito a mano y el botón tomate
  ([historial](./historial/2026-12-14-mails-pase.md)). **Lo que sigue:** un repaso pantalla
  por pantalla de lo que la revisión dejó fuera (acciones repetidas en el panel, huecos en la compu, botones
  de texto de menos de 44 px).
  **Revisión completa (2026-12-14, pedido de Abril):** ensayo de punta a punta contra el
  servidor de verdad, los tres roles; todos los recorridos terminan bien. Corregido: una admin
  con los Términos pendientes no podía aceptarlos, y los mapas chicos tenían una franja negra
  ([historial](./historial/2026-12-14-revision-completa.md)). Seis de los pendientes que dejó
  ya están corregidos ([historial](./historial/2026-12-14-pendientes-de-la-revision.md)): el
  turno de la semana pasada que todavía pide algo se ve hoy, la tabla de Métricas en el
  celular, «Chats» lista el chat apenas hay alguien elegido, las reseñas en la página pública
  del comercio, email e identidad por separado en la ficha de admin, y tres textos. **Queda
  abierto:** un comercio que escribe `/map`, `/profile` sin sesión y el contador de «Mi plan».
  La barra y los encabezados de la app ya llevan el «oído» escrito a mano
  ([historial](./historial/2026-12-14-oido-firma-en-la-app.md)), tomate en la versión clara y
  blanco en la oscura ([historial](./historial/2026-12-14-oido-tomate-en-claro.md)); la silueta de los vacíos y
  los avisos sigue siendo la geométrica. En la compu, la landing ya no lleva la pastilla
  blanca de secciones: van en el menú, que entra por el costado
  ([historial](./historial/2026-12-14-landing-menu-al-costado.md)), y arriba lleva «Ingresar»
  y «Crear cuenta» en lugar de repetir los dos botones del inicio
  ([historial](./historial/2026-12-14-landing-ingresar-y-crear-cuenta.md)). El mapa, en la
  versión clara, pasa a gris claro con calles blancas y plazas verdes
  ([historial](./historial/2026-12-14-mapa-claro.md)). Las direcciones de los íconos llevan la
  versión del dibujo, para que la pestaña suelte el celeste viejo
  ([historial](./historial/2026-12-14-icono-de-la-pestana.md)).
  **Pedido de revisión para Abril (Julieta, 2026-12-13), después de la landing «Pase»:**
  1. ✅ **SEO y GEO** (hecho, [historial](./historial/2026-12-13-seo-geo-pase.md)): título y descripción de la home (`frontend/app/page.tsx`, `layout.tsx`)
     alineados con la landing nueva; datos estructurados (`frontend/lib/seo.ts`: logo tomate,
     preguntas frecuentes, redes); `frontend/public/llms.txt` al día; barra del celular
     (`theme_color`) negra en la landing, hoy queda blanca sobre negro.
  2. **Banners y portadas para redes** con el estilo «Pase» (Facebook 1640×624, LinkedIn
     1584×396, X 1500×500, YouTube 2560×1440, historias y destacadas de Instagram 1080×1920),
     junto a las fotos de perfil ya hechas en `catalogo-motionsites/miniaturas-app/redes/`.
  3. ✅ **Aclarar la regla de diseño de `CLAUDE.md`** (hecho, mismo historial) («celeste y blanco, un solo ámbar»): vale
     para la app; la landing va negra con tomate (ADR-0037).
- ✅ **La landing es «Pase» desde el 2026-12-13 por la noche** (ADR-0037): negra, con el título
  en tiza y la foto del riel de comandas; la azul «tinta» queda guardada y se vuelve a ella desde
  `frontend/components/landing/vigente.ts` ([historial](./historial/2026-12-13-landing-pase.md)).
  Lo que sigue, sobre la crítica del 2026-12-12 y sus tandas, habla de la landing azul: si se
  retoma, primero hay que decidir sobre cuál de las dos.
- 🔜 **Landing: la crítica de diseño del 2026-12-12, en dos tandas.** La tanda 1 (arreglos chicos:
  la línea bajo el título, el aviso de Palermo, los rótulos «Así se ve en la app», la pizarra sin
  palitos, 44 px, textos a 12, dos preguntas nuevas y `/register` que pregunta el rol) está en su
  PR ([historial](./historial/2026-12-12-landing-critica-tanda-1.md)). **Falta la tanda 2**, en
  otro PR y con plan aprobado por Julieta antes de editar: el inicio nuevo (un solo movimiento),
  la sección de quien trabaja antes de los precios y el hueco celeste debajo del inicio en el
  celular. No se fija contenido al scroll ni se prometen tiempos. El 2026-12-13 Julieta decidió
  seguir con la landing de producción y traer partes sueltas: «Para trabajar» con tres caras y la
  lista de turnos, sin el aviso de Palermo ni los rótulos
  ([historial](./historial/2026-12-13-landing-para-trabajar.md)). El PR #835 (la tanda 2 entera)
  queda en pausa como banco de pruebas.

- ✅ **La compu en tarjetas ([ADR-0033](./adr/ADR-0033-la-compu-en-tarjetas.md), pedido de Julieta
  del 2026-12-01), terminada el 2026-12-08.** Desde 1024 px todas las pantallas de los tres roles
  son un lienzo con tarjetas, encabezado de una fila y una tarjeta protagonista con el cielo
  difuminado; celular y tablet no cambian. En producción: Panel (#778), Publicar turno y evento
  (#779), Candidatos (#780), Mi plan (#784), Mi comercio (#785), Favoritos y Buscar del comercio
  (#787), ficha pública y Mi perfil de quien trabaja (#788), Mis turnos (#789), Detalle del turno
  (#791), Buscar unificado (#792; en la compu `/map` lleva a `/buscar`), Inicio de quien trabaja
  (#793), Chats, Editar perfil, Ajustes, Asistente y Soporte (#794), Ingreso, legales y encuesta
  (#795) y la administración (#796). Quedan afuera, a propósito, la landing y `/historia`. El
  estado por pantalla está en `planning/ESCRITORIO_PANTALLAS.md`. Anotado, sin tocar: en la ficha
  de Candidatos las estrellas de las reseñas son ámbar (desde el 2026-11-28) y conviven con
  «Elegir a <nombre>».
- 🟢 **Lo próximo (dejado por la sesión del 2026-11-24/25, en este orden).**
  1. **Orden acordado con Julieta el 2026-11-26** (el porqué está en el documento privado de
     crecimiento): P2 ✅ y P3 ✅ (la reconfirmación está construida y **apagada**: falta que la
     asesoría apruebe los textos del final del
     [ADR-0031](./adr/ADR-0031-orden-de-postulantes-y-reconfirmacion.md) y prender
     `RECONFIRMACION_ENABLED` en Render). Editar un turno sin nadie asignado ✅. Puntualidad real (P1) ✅.
     La app en la compu a todo el ancho ✅ (2026-11-30,
     [ADR-0032](./adr/ADR-0032-la-app-en-la-compu-a-todo-el-ancho.md), #772 a #776: todas las
     pantallas de los tres roles en la grilla; queda chico en «Queda abierto» del ADR).
     **Sigue, en este orden:** proponer un cambio de horario a quien ya está asignado
     (la persona acepta o no con un toque; ADR propio) →
     «Mi equipo» (sumar a favoritos al calificar, y que se vea al publicar) → oferta directa
     (el urgente de un toque, P4, y los suplentes; un solo ADR, apagada hasta la opinión de la
     asesoría; incluye «Buscar reemplazo» de P3) → PRI-07 y PRI-09. **Decidido el 2026-11-26:**
     el aviso «Turno cerca tuyo» de un turno programado deja de premiar la cercanía, pero se
     cambia junto con la oferta directa, no antes. (Lo de «subir el ancho a unos 1200 px después de la beta»
     queda dentro del ADR-0032, 2026-11-30.)
  3. ~~Panel del comercio vacío, en la compu~~: hecho con la revisión del 2026-11-30 (#777) y el
     Panel en tarjetas (#778).
  4. **Precios y planes:** análisis en la pestaña «Precios y planes» del documento privado de
     crecimiento (propuesta, sin decidir: contar turnos cubiertos y no publicados, una opción sin
     abono, precios nuevos, cobrar a 35 días en Mercado Pago). Julieta lo valida con fundadores y
     con su contador; hasta su «sí» no se toca el código de planes. Lo fiscal (inscribirse antes
     del 28/2) está en la misma pestaña.
     **2026-12-20:** Julieta fijó los precios de los tres planes para el día que se empiece a
     cobrar; los números van en esa misma pestaña, no acá. Hasta entonces la app sigue mostrando
     los de hoy. Al cambiarlos: un solo lugar del servidor
     (`backend/app/modules/subscription/domain/plans.py`) del que lea la landing (hoy repetidos en
     `components/landing/planes.ts` y `components/landing/story/Carta.tsx`, y el «Desde $…» en
     `ActoNoche.tsx` y `BandaOido.tsx`), y un ADR corto.
  5. ~~Ícono nuevo, «el pinche real»~~: superado el 2026-11-29, cuando Julieta eligió otro ícono
     (la palabra «oído» geométrica sobre el cielo; [historial](./historial/2026-11-29-isotipo-oido-geometrico.md)).
     La propuesta queda de archivo en
     [`design-system/propuestas/isotipo-pinche-real/`](./design-system/propuestas/isotipo-pinche-real/README.md).
  6. **Horarios del equipo:** la evaluación y los criterios para seguir o cortar están en su
     pestaña del documento privado (resumen: sí, chico, después del 12/12).

- 🟠 **Tanda del 2026-11-22 (pedido de Julieta), lo que falta.** Hecho: la
  app se recarga sola con una versión nueva (#727; confirmar en el primer
  deploy que `/version.json` coincide con el bundle). Falta, en este orden:
  1. **«Traer comercios del barrio»:** el refresco semanal desde
     OpenStreetMap (#730, ADR-0029) quedó **apagado el 2026-12-12**: nunca
     trajo un comercio (Overpass no le contesta a Render) y la lista de
     Crecimiento está vacía. El botón lee la copia que haya y hoy no hay
     ninguna con datos
     ([historial](./historial/2026-12-12-apagar-copia-de-openstreetmap.md)).
     **Sigue, y es lo que le da datos a la pantalla:** cargar Overture Maps (decidido por Julieta el 2026-11-22; en
     Palermo da 3.255 comercios contra 1.506, el 85 % con teléfono) con una
     GitHub Action mensual que manda la copia al backend: en Render no entra
     (DuckDB pide ~600 MB).
  2. ~~Arreglos chicos~~ hechos (#729): baja neutra en Mi plan, Buscar del
     comercio con «Ver más» (el tope era 50; la API no da total), Candidatos
     sin foto con `SinFoto`, toast de error con tokens, `/admin/metricas` ya no
     desbordaba (quedó con test). `ShiftCard` no se tocó: solo la usa la landing.
  3. Etapa 6 (SEO y GEO): base técnica hecha el 2026-11-26; contenido
     propio por puesto, `llms.txt` generado y mapa del sitio limpio el
     2026-12-17 ([historial](./historial/2026-12-17-seo-geo-contenido-puestos.md));
     Search Console, Bing y bios hechos el 2026-12-18; «Oído app» en el título de la portada y en `llms.txt`, h1 de
     la portada y `directApply` revisados el mismo día
     ([historial](./historial/2026-12-18-seo-oidoapp-h1-y-velocidad.md)). Queda:
     la velocidad de la portada (Lighthouse en celular: 49 de 100, LCP 5 s,
     bloqueo 1,5 s; el JavaScript de la animación del inicio pesa) y una imagen
     para compartir por página.
- 🟢 **Tanda del 2026-11-26 y 27, en producción:** orden de postulantes (#745),
  reconfirmación (#746, prendida el 27), editar turno (#747), puntualidad real
  (#749), Términos con re-aceptación (#750), textos de disponibilidad y
  legales con el diseño vigente (#751), tope de avisos sin peso (#752), base
  de SEO (#753), verificación obligatoria y textos (#755, prendida el 27).
  En curso: «Ver como» sólo lectura (#756). **Lo que sigue:** Render a
  Starter (lo hace Abril el 2026-12-31), el resto de su lista del día que abre,
  el ensayo general automático y las páginas de contenido de SEO (ver el
  tablero).
  4. Piezas de redes/campañas/videos con la marca vigente
     (`design-system/marca-hoy.md`); la landing queda como está. Los mails
     llevan la estética «Pase» desde el 2026-12-14
     ([historial](./historial/2026-12-14-mails-pase.md)); falta
     mirarlos en una casilla real de Gmail y de Outlook. Sus textos ya tienen
     la voz de la app (2026-11-28, [voz](./design-system/voz.md)); queda por
     decidir, con captura a la vista, si la cinta «¡Oído!» va también al
     confirmar y en el mail «Te eligieron» (cambia la regla 3 de la marca).

- 🟠 **Crecimiento en redes y propuesta de horarios (2026-11-22).** Estado en
  el documento de crecimiento (https://claude.ai/artifact/HPGMp7JFA9prJmBdEazLPP:
  pestañas Banco de ideas, Calendario, Guiones y Horarios del equipo). La
  estrategia vive ahí y no en el repositorio, que es público.
  Sigue, en este orden:
  1. **Videos del 1 al 4/12: quedan como base, no se publicaron tal cual**
     (2026-11-24). Seis piezas en `marketing/remotion/src/piezas/diciembre*.ts(x)`
     (`t6-05-sabado`, `que-es-oido-30s`, `t2-09-hielo`, `t3-05-cebolla`,
     `t1-04-orden-de-servicio`, `c2-07-costo-encargado`) y el kit de láminas y
     fotos (`src/kit/lamina.tsx`): un video nuevo se arma cambiando los datos.
     **Video real (22/11):** Julieta prefirió tomas reales a las láminas; la
     prueba es `t6-05-sabado-real` (stock gratis de Mixkit, sólo licencia
     libre, y sonido nuevo con música y efectos de Mixkit; ver el README de
     `marketing/remotion`). **En pausa** por pedido de Julieta (2026-11-24): cuando
     se retome, pasar las otras cinco con ese formato. Idea evaluada: el formato
     de roomix.ai (mini historia con personaje animado) necesita IA paga
     (ADR-0030); su cierre con gráfico animado se puede hacer gratis en Remotion.
     **La apertura pasó al 12/12** (Julieta, 22/11): videos, documento de
     crecimiento y tablero de la beta actualizados.
  2. **Links etiquetados por cuenta y pieza: ya existe, sin código.** El alta
     guarda su origen (`users.signup_origin`, `identity/domain/origen_alta.py`;
     la serie M7 lo agrupa). Convención: `?utm_source=<cuenta>&utm_campaign=<pieza>`
     (por ejemplo `utm_source=turnosgastro&utm_campaign=t1-09` → etiqueta
     `turnosgastro/t1-09`); en la bio, `?ref=bio-turnosgastro`. Usarla en cada
     link que mande el mensaje automático.
  3. **Guía de entrevista** para 5 a 10 encargados de la beta (diciembre),
     con la maqueta de horarios.
  4. **Comentario → mensaje privado con Zernio** (elegida el 22/11; mensajes,
     reglas de Meta y respuesta pública en la sección Embudo del documento de
     crecimiento). Configurar por su API (`POST /v1/comment-automations`) las
     palabras TURNO (@turnosgastro) y CUBRIR (@oidoapp), con los links
     etiquetados. **Hecho el 2026-12-17 (Abril):** la cuenta de Zernio existe
     (plan Free, sin tarjeta, ADR-0030) y la clave de API «oido-claude» está
     cargada como secreto de red del entorno de Claude de Abril para el host
     `zernio.com`: la inyecta el proxy, no hay variable `ZERNIO_API_KEY`. La
     «Default Key» se borró. **Falta:** conectar @oidoapp y @turnosgastro y
     crear las dos automatizaciones con los textos del documento privado de
     crecimiento.
  5. Después de la beta: calculadora de personal, Favoritos más visibles y,
     si las entrevistas validan, el ADR de horarios del equipo.

- ✅ **Versión de escritorio de toda la app** (decisión de Julieta, 2026-11-24): hecha, renglones 0 a
  20 de [`planning/ESCRITORIO_PANTALLAS.md`](./planning/ESCRITORIO_PANTALLAS.md) (#738 a #741). Quedó
  decidido: Mis turnos sin panel aparte del turno elegido; la prueba `e2e/turno-en-compu.spec.ts`
  sigue salteándose en CI (la cubre un Vitest); el Asistente queda para la dirección suave (sigue
  en la piel vieja). Lo que falta del Panel vacío está arriba, en «Lo próximo».
- 🔴 **Salida a beta (etapa 3 cerrada el 2026-11-17).** De lo que quedó
  «para revisar con Fable», el 2026-11-18 entraron G4, U081, U072, la
  segunda mirada a G6, los dos arreglos chicos de la baja del dispositivo y
  del panel sin mapa, U080 (turno reofrecido) y las decisiones 21, 22 y 24.
  La pasada por clase de error (2026-11-19) quedó auditada y arreglada en
  once PRs (#661 a #675, más los tests de contrato en #666), salvo el cobro
  con Mercado Pago (CON-06, CON-07, CON-09: latente, va antes de prender el
  cobro) y PRI-07 y PRI-09, ya decididas por Julieta el 2026-11-24 (PRI-06
  queda así): corregir `/privacidad` (con el texto del CV, una sola subida de
  la versión legal) y «Ver como» sólo para mirar, con registro de cada uso. Detalle en el tablero («Pasada por
  clase de error» y «Para la próxima sesión»). **Sigue, en una sesión
  nueva: P1 a P5** en el orden del tablero (antes de P3 y P4, la opinión de
  la asesoría). Los dos scripts del CV y los documentos se corrieron el
  2026-12-11 y la prueba de los 6 minutos salió bien ese día
  (`reference/PENDIENTE_OPERATIVO.md`, 5c): PRI-03 queda cerrado. La próxima migración libre es
  la 0069. En paralelo, las
  etapas 4 (marca) y 5 (lista de salida: escrita en el tablero, lo de
  código está hecho y falta lo de Julieta para el día que abre). Antes de encender el
  cobro: la regla de cambio de plan que decidió Julieta, con U140, U142 y
  U143.
  Qué está hecho,
  qué está en curso, qué falta y qué espera una decisión de Julieta, fila por
  fila, en [`planning/BETA_TABLERO.md`](./planning/BETA_TABLERO.md). Es lo
  primero que se lee y lo que se edita en cada PR de la beta.

0. 🟡 **Marca: Shrikhand e ícono de la app (beta, etapa 4; el ícono es la palabra «oído» geométrica desde el 2026-11-29).** **2026-11-19: la app pasa a
   la dirección suave** ([ADR-0028](./adr/ADR-0028-direccion-suave.md), «la hoja sobre el cielo»),
   de a una pantalla. **Qué pantalla está hecha y cuál falta, renglón por renglón, en
   [`planning/DIRECCION_SUAVE_PANTALLAS.md`](./planning/DIRECCION_SUAVE_PANTALLAS.md)**: el PR de cada
   pantalla edita ahí su renglón y **no este párrafo** (era lo que hacía chocar a las sesiones en
   paralelo). **Hechas al 2026-11-21** todas las que tienen maqueta en el lienzo, la barra de abajo (con el velo
   y el «+» del comercio al centro, #719) y, de las que no tienen maqueta: Editar perfil y Ajustes, Mi
   plan, el Perfil del comercio, Favoritos y Soporte, Buscar del comercio (#717), las fichas públicas
   con el cielo cuando falta la foto (`ui/SinFoto`, #718) y el acceso: ingresar, crear cuenta y la
   bienvenida (#721). **Hecho también el 2026-11-21/22:** la tanda vista en maqueta (Urgentes, Mis turnos con la tira
   tocable, la oreja del asistente, el Panel compacto, el mapa con chips y los rubros, #722; el turno que
   cruza la medianoche, #723), el mapa de noche en azul (#724) y las hojas compartidas, la
   Administración y **el cierre de ADR-0028** (#725: lo suave es la base de toda la app). **La landing queda
   como está** (decidido por Julieta el 2026-11-24): no pasa a la dirección suave y es lo único que
   conserva el relieve (`.estilo-relieve`). La dirección suave queda cerrada.
   **Falta que Julieta mire en su celular:** el mapa de noche nuevo, activar las notificaciones
   después de #720 (la causa de su falla no quedó confirmada) y si al tocar un pin del mapa el título
   y los chips se van de la pantalla. Anotado: la búsqueda del comercio devuelve como máximo 20
   personas y el título dice «20 personas» aunque haya más; la app instalada a veces muestra la
   versión anterior (sin confirmar la causa); en Candidatos la tarjeta destacada sigue con su círculo
   de iniciales; «Sí, dar de baja» en Mi plan sigue en ámbar (regla del producto, a decidir); el aviso
   de error usa `text-white` sobre el rojo. Limpieza anotada: el marrón por rubro sigue en `ShiftCard`. **Para mirar y decidir:** la
   prueba de identidad por pantalla, dieciséis pantallas en claro y en noche
   (https://claude.ai/artifact/WJn8NkYTpvSsa81RpoR2Jg; qué propone y qué cambia de lo decidido, en
   `direccion-relieve.md`, «Identidad por pantalla»). Julieta eligió el
   2026-11-17 la letra Shrikhand y seguir con el ámbar. El 2026-11-18 eligió,
   después de ver cinco conceptos (https://claude.ai/artifact/TqfGBkrBX1aGFJSygrsQkS),
   el ícono **«el pinche con oído»** ([historial](./historial/2026-11-18-icono-pinche-oido.md)),
   que rigió hasta el 2026-11-29: ese día lo reemplazó **la palabra «oído»
   geométrica sobre el cielo** (crema con borde azul hondo, tilde y cinta ámbar;
   la «o» sola en los chicos), ya en el código
   ([historial](./historial/2026-11-29-isotipo-oido-geometrico.md)). Falta
   regenerar el manual en PDF, que sigue con el «oí». La app, la landing,
   la miniatura, los vectores y el manual en PDF de
   `design-system/marca/` y el brand system navegable ya están
   ([historial](./historial/2026-11-17-marca-shrikhand-isotipo-oi.md)). **Los
   adornos del «oído» fileteado tienen cuerpo** desde el 2026-11-18 (Julieta:
   los de línea fina «quedaron demasiado finos»): nivel «medio» en el final
   de la landing y la bienvenida, «cargado» en la miniatura; entran el rojo y
   el rosa sólo en las flores del filete y la letra sigue crema con relieve
   azul hondo ([historial](./historial/2026-11-18-filete-adornos-con-cuerpo.md)).
   Queda por decidir si un toque de ese filete va también en el ícono del
   pinche (Julieta: «quizás»; iría en un PR aparte). Sigue
   **la dirección «con relieve»** (Julieta eligió
   seguirla: la sombra dura azul hondo del filete como profundidad de la
   interfaz; prueba en https://claude.ai/artifact/WNXBXhkNgGrFdBbqFNsQan).
   La **segunda prueba de la landing** (2026-11-18) tiene tres direcciones
   para comparar, «El pase», «El bodegón» y «Un servicio en vivo»
   (https://claude.ai/artifact/VWPZtN8eAvxk5U2kVuE3zR). Julieta no eligió
   ninguna: pidió un **híbrido de la landing publicada** (el cielo y la rueda
   de fotos) con la letra de brocha, el isotipo nuevo y los planes como
   carta (https://claude.ai/artifact/9Bq2jU9LK7xaCj6b4T2Bxz). La prueba de
   la app se rehízo con el mismo criterio (el turno como comanda, el panel
   como riel, los pasos tachados a mano:
   https://claude.ai/artifact/MEN8VhUv43HM2sE9pH6kmF). Julieta eligió la
   **letra mixta** (brocha en el inicio, el cierre y la carta; Abril Fatface
   en los títulos de sección). **El híbrido ya está en el código de la
   landing** (letra mixta, botones con relieve, los planes como carta con
   pizarra, mapa sin reloj, final de cielo con el «oído» entero y sólo lo
   legal debajo, sin el Sol de Mayo; tokens del
   relieve y ADR-0027;
   [historial](./historial/2026-11-18-landing-hibrida.md)). Desde el
   2026-12-10 la brocha de la landing pasa a una letra de cartel (Anton) y
   el final va con la palabra «oído» sola, sin los adornos del filete
   ([historial](./historial/2026-12-10-landing-letra-de-cartel.md)); la app
   sigue con la brocha. Ese mismo día los títulos de sección dejaron la
   Abril Fatface y pasaron a la misma letra de cartel
   ([historial](./historial/2026-12-10-landing-titulos-en-letra-de-cartel.md)).
   **La app va
   pantalla por pantalla**, un PR cada una, sin tocar la lógica (Julieta,
   2026-11-18). Hecho: el Inicio del trabajador
   ([historial](./historial/2026-11-18-inicio-trabajador-relieve.md)) y el
   Panel del comercio
   ([historial](./historial/2026-11-18-panel-comercio-relieve.md)),
   Candidatos ([historial](./historial/2026-11-18-candidatos-relieve.md)) y
   Mis turnos ([historial](./historial/2026-11-18-mis-turnos-relieve.md)).
   **Sigue** lo que es de toda la app, cada cosa en su PR y en este orden:
   ~~la barra de abajo~~ (hecha el 2026-11-19,
   [historial](./historial/2026-11-19-barra-de-abajo-relieve.md)), ~~las
   pestañas~~ (hechas el 2026-11-19, con la raya azul hondo;
   [historial](./historial/2026-11-19-pestanas-relieve.md)), ~~los botones
   secundarios~~ (hechos el 2026-11-19, rectos y planos;
   [historial](./historial/2026-11-19-botones-secundarios-relieve.md)), ~~los
   pasos tachados a mano~~ (hechos el 2026-11-19, en un renglón;
   [historial](./historial/2026-11-19-pasos-tachados.md)), ~~los colores de
   los sellos~~ (hechos el 2026-11-19;
   [historial](./historial/2026-11-19-colores-de-los-sellos.md)) y ~~el
   detalle del turno~~ (hecho el 2026-11-19, el pago en la comanda;
   [historial](./historial/2026-11-19-detalle-del-turno-comanda.md)). Cómo
   va cada uno lo decidió Julieta el 2026-11-19 (`direccion-relieve.md`).
   **Sigue (Julieta, 2026-11-19: «todas las pantallas tienen que tener la
   misma estética, no puede quedar a medias»): el resto de las pantallas**,
   un PR cada una, mostrándole antes las opciones sobre la pantalla real. Orden:
   ~~Buscar del trabajador~~ (hecho el 2026-11-19, cada turno como comanda;
   [historial](./historial/2026-11-19-buscar-trabajador-relieve.md)), ~~Buscar
   del comercio~~ (hecho el 2026-11-19, fichas;
   [historial](./historial/2026-11-19-buscar-comercio-relieve.md)),
   ~~la bienvenida~~ (hecha el 2026-11-19, adelantada a pedido de Julieta:
   «es lo primero que carga el cliente»;
   [historial](./historial/2026-11-19-bienvenida-relieve.md)), Publicar turno
   y evento (también adelantado),
   Chats, Perfil (los dos roles), Mapa, las fichas (comercio y trabajador),
   Favoritos, Mi plan, y el ingreso, el alta y la bienvenida.
   Queda, de lo que no entró en estos PRs: el encabezado de la app sigue de
   vidrio, «Agregar a favoritos» de la ficha de quien trabaja se parte en dos
   renglones en el celular, y el aviso de error (`Toast`) usa el rojo de base
   con letra blanca (3,8). Las piezas compartidas ya están
   (`components/ui/Comanda.tsx`, `lib/letras.ts`, `.app-cielo`). Qué tiene, las referencias de Julieta,
   lo que falta decidir y el orden, en
   [`design-system/direccion-relieve.md`](./design-system/direccion-relieve.md).
Revisado contra el código y los PRs el 2026-10-03.

1. 🟡 **Paleta celeste (v6) en toda la app** (pedido de Julieta,
   2026-10-08, con violeta; el 2026-10-09 pasó a celeste claro sólo lo que
   era violeta, con el lienzo `#f3f3f3` de la versión del diseñador, y
   volvió al ámbar de siempre `#d97706`, el del logo). Primero en la
   landing; ahora rige en `:root` de `globals.css`, con su versión oscura.
   Desde #412 lleva vidrio esmerilado (cromo translúcido, velo ámbar,
   `bg-glow`) y menos celeste lleno. El PDF y el paquete del diseñador se
   rehicieron el 2026-11-17 (ítem 0). Detalle en
   [`historial/2026-10-09-paleta-celeste-app.md`](./historial/2026-10-09-paleta-celeste-app.md)
   y [`design-system/color-system.md`](./design-system/color-system.md),
   "Propuesta v6".
2. 🟡 **Llevar el movimiento de la landing a la interfaz de la app**
   (pedido de Julieta, 2026-10-06; sin arrancar). La referencia era la
   landing "la historia de un turno" (#405), reemplazada el 2026-10-12 por
   la landing corta y el 2026-10-18 por la landing "cielo"; sigue viva en `/historia` para grabar reels, con su
   motor de escena en `components/landing/story/useStage.ts`. La trampa de motion 13
   con `sticky` y por qué la landing no se oscurece, en
   [`historial/2026-10-06-landing-historia-de-un-turno.md`](./historial/2026-10-06-landing-historia-de-un-turno.md)
   y [`design-system/motion.md`](./design-system/motion.md).
3. 🟡 **Landing "cielo": fotos propias y prueba real** (2026-10-18). La
   rueda del inicio y la oferta usan fotos de banco (dominio público/CC0,
   de otros países); hay que reemplazarlas por fotos de locales porteños
   (`frontend/public/landing/`): qué foto va en cada lugar, con tamaño,
   encuadre y permisos, en
   [`design-system/fotos-landing.md`](./design-system/fotos-landing.md).
   Cuando haya locales usando Oído, sumar una cita corta con nombre. Detalle en
   [`historial/2026-10-18-landing-cielo.md`](./historial/2026-10-18-landing-cielo.md).
4. 🟡 **"Datos del comercio" muestra la dirección tres veces**: en el
   buscador, en el campo Dirección y en "Ubicación" (`/profile/edit`, rol
   comercio). Quedó anotado al cerrar la simplificación del Perfil (#396).
5. 🟢 **Subir Node de 22 a 24**, sin apuro (Node 22 tiene soporte hasta
   abril de 2027). **Vercel ya corre 24.x** (visto en la config del
   proyecto el 2026-10-10), así que hoy CI prueba con una versión distinta
   de la que corre en producción. Faltan `node-version` en
   `.github/workflows/ci.yml` y `@types/node` en `frontend/package.json`.
   Dependabot tiene ignoradas las subas mayores de `@types/node` (#375) para
   que los tipos no se adelanten a la versión que corre.

   🟡 **Pasar del todo a TypeScript 7 apenas typescript-eslint lo acepte**
   (pedido de Julieta, 2026-11-19: «así no me olvido»). Hoy la 7.0 sólo
   chequea los tipos (`typescript-7`, alias; `npm run typecheck`) y
   `typescript` sigue en 6 para ESLint y `next build`
   ([historial](./historial/2026-11-19-typescript-7.md)).
   - **Cómo saber que ya se puede** (mirarlo en cada sesión que toque el
     frontend o cuando Dependabot proponga `typescript-7` 7.1):
     `npm view typescript dist-tags` da `latest` 7.1 o mayor, y
     `npm view @typescript-eslint/typescript-estree@latest peerDependencies`
     acepta esa versión **estable** (hoy sólo acepta `typescript` <6.1 y, como
     `@typescript/native`, la 7.1 en beta o dev).
   - **Qué hacer**, en un PR, según lo que pida typescript-eslint:
     - **Si acepta `typescript` 7:** en `frontend/package.json`, `typescript`
       a `~7.1` y borrar el alias `typescript-7`; script `typecheck` →
       `tsc --noEmit`; sacar de `.github/dependabot.yml` la regla que ignora
       la 7 y la 6.1 de `typescript`; docs (`CLAUDE.md`,
       `reference/TESTING.md`, `foundation/PRINCIPLES.md`,
       `foundation/ARCHITECTURE.md`) y borrar la receta «`npm run typecheck`,
       no `npx tsc`» de `reference/SESION_CLOUD.md`. Con `typescript` en 7,
       `next build` también chequea con la 7 (probado el 2026-11-19: Next
       16.4 la usa sin cambios).
     - **Si la pide como `@typescript/native`:** renombrar el alias
       `typescript-7` a `@typescript/native` (`npm:typescript@~7.1.x`) y
       apuntar ahí el script `typecheck`; `typescript` queda en 6 (lo sigue
       usando typescript-eslint) con su regla de Dependabot. Confirmar con
       el lint que typescript-eslint tome la 7.
     - En los dos casos: typecheck, lint, test:unit, build, `cf:build` y la
       e2e completa, y actualizar este ítem.
6. 🟠 **Cobro real de la suscripción** — **código listo, apagado**
   (ADR-0022, 2026-10-23): un pago por mes con Checkout Pro de Mercado Pago,
   sin débito automático ni tarjeta de crédito; webhook firmado que acredita
   30 días, estado "pendiente", bloqueo al publicar sin mes pago, avisos de
   vencimiento, "Dar de baja" y "Arrepentirme" (reembolso) en
   `/subscription`. **Falta de Julieta:** crear la app "Oído" en Mercado
   Pago, cargar `MERCADOPAGO_ACCESS_TOKEN` y `MERCADOPAGO_WEBHOOK_SECRET` en
   Render, probar con un comercio propio y recién ahí
   `SUBSCRIPTIONS_ENFORCED=true` (pasos en
   [`reference/PENDIENTE_OPERATIVO.md`](./reference/PENDIENTE_OPERATIVO.md),
   "Cobro mensual con Mercado Pago"). Decidir qué hacer con los comercios de
   la beta que hoy publican sin pagar cuando se exija (quedan bloqueados
   hasta su primer pago). Para los **fundadores** ya está decidido
   (2026-11-18): sin cargo hasta el 28/2 y después precio congelado 12
   meses, así que antes de exigir el pago tienen que quedar eximidos.
7. ⏸️ **Post-beta, a propósito:** pago al trabajador y facturación dentro de
   la app (lo que tienen todos los competidores grandes), passkeys (diseñado
   en [`reference/ACCESO_MODERNO.md`](./reference/ACCESO_MODERNO.md), Feature
   3), WhatsApp Business API y R4 (Redis, multi-ciudad, OSRM) recién con
   tráfico real.
8. 🟠 **Auditoría del 2026-10-10: lo que queda.** Cerrados lo de privacidad
   (#416), las carreras sobre el turno más la idempotencia (#417) y el token
   de sesión del frontend ("Va en camino", formularios que se recargaban,
   401 sin reintento, #419), Google sobre cuenta sin verificar y
   `ADMIN_EMAILS` sin verificación. La lista completa está en
   [`historial/2026-10-10-auditoria-privacidad.md`](./historial/2026-10-10-auditoria-privacidad.md).
   El rate limit con la IP real quedó resuelto con la etapa 3 de Cloudflare
   (2026-10-15, `backend/app/core/edge.py`). Siguen los de dominio y los
   menores de esa lista.
9. 🟠 **Mudar el frontend de Vercel a Cloudflare Workers** antes de la
   beta comercial (Vercel Hobby no permite uso comercial; ADR-0017,
   propuesto). Etapa 1, prueba de compatibilidad: hecha (#428). Etapa 2,
   auditoría de seguridad del frontend publicado: hecha; lo chico se arregló
   y lo pendiente está en un documento privado de Julieta (el repo es
   público), ver
   [`historial/2026-10-14-auditoria-seguridad-frontend.md`](./historial/2026-10-14-auditoria-seguridad-frontend.md).
   Etapa 3, endurecimiento (backend sólo por Cloudflare, IP real para el
   límite de intentos, Turnstile): **prendida en producción el 2026-10-15**
   ([`historial/2026-10-15-etapa3-prendida.md`](./historial/2026-10-15-etapa3-prendida.md);
   ADR-0018). Falta sólo el HSTS de la zona (paso 7 del runbook). Etapa 4,
   publicación de prueba: hecha
   ([`historial/2026-10-19-etapa4-workers-dev.md`](./historial/2026-10-19-etapa4-workers-dev.md)).
   **Etapa 5, cambio de DNS: hecho el 2026-10-19.** `www.oido.com.ar` y
   `oido.com.ar` los sirve el Worker en Workers Paid
   ([`historial/2026-10-19-etapa5-dns-a-cloudflare.md`](./historial/2026-10-19-etapa5-dns-a-cloudflare.md)).
   Vercel quedó retirado el mismo día
   ([`historial/2026-10-19-chau-vercel.md`](./historial/2026-10-19-chau-vercel.md)).
   Queda sólo el HSTS de la zona, en unas semanas.

   Detalle en
   [`historial/2026-10-13-cloudflare-prueba-compatibilidad.md`](./historial/2026-10-13-cloudflare-prueba-compatibilidad.md)
   y [`reference/DEPLOY.md`](./reference/DEPLOY.md).

10. 🟠 **Cubrir el turno en minutos: propuesta para pulir** (pedido de
    Julieta, 2026-10-14). Lo primero es sacar el backend de Render free
    (se duerme a los 15 min y con él el scheduler de la escalada): **decidido
    el 2026-11-18, Render Starter antes del piloto**; después,
    "el primero que toma" para urgentes, cascada por tandas y verificación
    de identidad gratis. Nada decidido:
    [`planning/PROPUESTA_COBERTURA_URGENTE.md`](./planning/PROPUESTA_COBERTURA_URGENTE.md).
11. 🔴 **Revisión de seguridad del 2026-10-20** (pedido de Julieta: "todas
   por prioridad"). Un PR por tema; al cerrar uno, borrarlo de esta lista.
   Origen en
   [`historial/2026-10-20-revision-seguridad-clave-gemini.md`](./historial/2026-10-20-revision-seguridad-clave-gemini.md).
   - **Media — cuota de Gemini:** tope global diario además del de usuario,
     y email verificado para usar la IA (`modules/assistant/api/routes.py`,
     `modules/shift/api/routes.py`).
   - **Baja:** CSP con `unsafe-inline`. (La distancia de `/matching/search`,
     el `cv_url`, la suscripción push, los emails en los logs y el login sin
     hash de relleno ya estaban resueltos en el código: lo confirmó la pasada
     de privacidad del 2026-11-19.)
   - **Limpieza chica:** `frontend/.env.production`, `frontend/lib/api.ts` y
     `frontend/next.config.ts` siguen con `staffya-backend.onrender.com`
     como valor por defecto. En producción no afecta, porque Workers Builds
     inyecta `NEXT_PUBLIC_API_URL=https://api.oido.com.ar/api/v1`. Pero si
     esa variable faltara, el frontend llamaría a una API que responde 403.
     El límite de intentos con IP real ya está (etapa 3, 2026-10-15).
12. 🟢 **Rendimiento: lo que quedó abierto** (pasadas medidas del 2026-11-19;
    método, números y medidores en
    [`reference/RENDIMIENTO.md`](./reference/RENDIMIENTO.md); el mapa chico
    sin MapLibre ya está). Código: `/matching/search` filtra y ordena en
    Python sobre el punto desplazado (ADR-0014, va con el ítem de la
    distancia exacta de arriba) y `/admin/stats` gasta ~140 ms en Python con
    volumen. Riesgo: los mosaicos-imagen de CARTO ya piden clave; si los
    vectoriales también, se caen los dos mapas (plan B en ADR-0001). Falta
    mirar Sentry (no estaba conectado en la sesión).

Deuda técnica priorizada: [`TECH_DEBT.md`](./TECH_DEBT.md). Bugs que ya
pasaron y no hay que reintroducir: [`BUGS.md`](./BUGS.md).

## Pendiente de Julieta (operativo, no es código)

- **Pedidos listos para Claude en Chrome** (alertas de cupo en los paneles, clave de Neon en Render, proteger `main`, pruebas de la app real): [`docs/reference/PEDIDOS_CLAUDE_EN_CHROME.md`](./reference/PEDIDOS_CLAUDE_EN_CHROME.md).
- **Teaser «El futuro de la gastronomía» (2026-11-27):** antes de publicar los
  videos o la presentación, repasar la lista «Antes de publicarlo» de la página
  privada del archivo. Qué es y dónde está cada pieza:
  [`reference/TEASER_FUTURO_GASTRONOMIA.md`](./reference/TEASER_FUTURO_GASTRONOMIA.md).
- **Redes (2026-11-22):** crear **@oidoapp** y **@turnosgastro** en Instagram,
  Facebook y TikTok (mismo Centro de cuentas de Meta, sin sincronizar nombre y
  foto; las dos como cuenta profesional, cada una con su página de Facebook),
  con foto y bio para el **26/11**. Aprobar o corregir los 6 guiones del 1 al
  4/12 (pestaña Guiones). Ya resuelto el 22/11: las piezas dicen «ves quién
  tiene la identidad verificada» (la verificación es opcional, decisión del
  2026-08-07) y «publicás el turno en 1 minuto» (confirmado por Julieta).
  Aprobar C1-10 (primer turno gratis) y C2-10 (precios) antes de usarlas.
- **Zernio:** ~~crear la cuenta gratis, crear una clave de API y cargarla en
  el entorno de Claude~~ (hecho por Abril el 2026-12-17: la clave «oido-claude»
  es un secreto de red del entorno de Claude de Abril para el host
  `zernio.com`; la inyecta el proxy, no es una variable `ZERNIO_API_KEY`; la
  «Default Key» se borró). **Falta:** conectar @oidoapp y @turnosgastro (son
  las 2 cuentas gratis del plan) y crear las dos automatizaciones con los
  textos del documento privado de crecimiento. **No cargar tarjeta ni saldo**
  (ADR-0030).
- **Revisar facturación (ADR-0030, «A verificar»):** ~~que el proyecto de
  Google de la clave de Gemini no tenga facturación activa~~; ~~Cloudinary
  sin tarjeta~~; ~~Sentry con pay-as-you-go en USD 0~~; ~~GitHub con límite
  de gasto en USD 0~~; ~~Render con una sola instancia~~ (todo verificado por
  Abril en cada panel el 2026-12-17; el detalle quedó en el inventario del
  ADR). **Sigue pendiente:** el plan de **Cloudflare** (el ADR decía «Gratis»
  y `DEPLOY.md` dice que el frontend corre en Workers Paid); el plan del
  equipo de Vercel, que ya no sirve la web pero conserva el proyecto; Resend;
  las condiciones de uso comercial de los mapas de CARTO; y, cuando Render
  tenga tarjeta (2026-12-31), el «spend limit» de compilaciones en USD 0.

- **Estrategia de crecimiento, fase 2 (plan de 90 días):** está en el mismo
  documento privado, una pestaña por entregable
  (https://claude.ai/artifact/CbFduaLLSNXNkgTq1EYFrk). **Decidido el
  18/11** (pestaña Plan de 90 días, «Lo que decidiste para arrancar»): los
  **comercios fundadores** (5 a 8) no pagan hasta el **28/2** y después
  tienen el plan que elijan a **precio congelado por 12 meses**; **Villa
  Crespo** entra en la lista de barrios a evaluar, segundo en el orden; la
  **consulta legal** (laboral y de datos personales) la hace gratis una
  abogada amiga; y el backend pasa a **Render Starter** (USD 7 por mes)
  antes del piloto, con todo lo demás en $0. Falta de Julieta: hacer la
  consulta con el cuestionario de la pestaña Lanzamiento de beta (antes del
  4/12) y contratar Render Starter antes del piloto (lo hace Abril el
  2026-12-31; al hacerlo, cambiar
  también `plan: free` en `render.yaml` en un PR: el servicio lo maneja el
  Blueprint y una sincronización puede devolverlo al plan gratis, como el
  archivo advierte para CORS). Del lado del código, el
  origen de cada alta ya se guarda y se ve en Administración → Métricas,
  «Altas por origen» (enlaces con `?ref=`, `utm_source` y `utm_campaign` o, sin código, la red;
  [historial](./historial/2026-11-18-origen-de-cada-alta.md)), y la serie
  semanal M7 (Métricas → «Semana por semana», con CSV y las altas de cada
  semana por origen y rol;
  [historial](./historial/2026-11-19-serie-semanal-m7.md))
  ([`historial/2026-11-18-plan-90-dias-growth.md`](./historial/2026-11-18-plan-90-dias-growth.md),
  [`historial/2026-11-18-decisiones-fase-0.md`](./historial/2026-11-18-decisiones-fase-0.md)).
- **Al abrir la beta:** vaciar `GUEST_ACCESS_PIN` en Render (decisión 5; el
  ingreso deja de mostrar «Explorar sin cuenta» solo) y el resto de la lista
  de salida en [`planning/BETA_TABLERO.md`](./planning/BETA_TABLERO.md),
  «Etapa 5: lista de salida a beta».
- **Verificación en dos pasos del admin (ADR-0023):** **antes del merge**,
  generar `TWO_FACTOR_ENCRYPTION_KEY` y cargarla en Render (sin ella el
  panel de admin queda cerrado); **apenas se deploya**, entrar y activarla en
  Administración → Seguridad, y guardar los 10 códigos de recuperación fuera
  del celular. Pasos en
  [`reference/PENDIENTE_OPERATIVO.md`](./reference/PENDIENTE_OPERATIVO.md),
  "Verificación en dos pasos del admin".
- **Sol de Mayo en la marca:** antes de registrar la marca con el sol del
  final de la landing, confirmar con la asesoría legal el uso de símbolos
  nacionales ([`historial/2026-10-23-landing-filete-cartel.md`](./historial/2026-10-23-landing-filete-cartel.md)).
- **Prender las vistas previas por PR en Cloudflare:** Workers & Pages →
  `oido-frontend` → Settings → Build, activar los builds de ramas que no son
  de producción con el comando `npx wrangler preview`
  ([`DEPLOY.md`](./reference/DEPLOY.md), "Vistas previas por PR").
- **Documentos de identidad (ADR-0021), después del merge:** cargar
  `CLOUDINARY_CLOUD_NAME` en Render (mismo valor que el de Vercel; sin ella
  tampoco se borran los documentos al decidir) y correr una vez
  `python -m scripts.privatize_identity_evidence` (mira) y después con
  `--apply` (privatiza los pendientes y **borra** los DNI/constancias de
  claims ya decididos). Comando completo en
  [`PENDIENTE_OPERATIVO.md`](./reference/PENDIENTE_OPERATIVO.md), ítem 5b.
- **Inscribir la base en el Registro Nacional de Bases de Datos** (AAIP), declarando
  también la grabación de sesiones y a PostHog como proveedor en la UE (ADR-0044).
- **Antes de abrir la beta a gente fuera del grupo de prueba con consentimiento:**
  `/privacidad` tiene que describir la medición y la grabación de PostHog, y subir
  `LEGAL_TERMS_VERSION` y `frontend/lib/legal.ts` (condición del
  [ADR-0044](./adr/ADR-0044-posthog-medicion-y-grabacion.md)). Va al final, después de
  la revisión general. Si no se llega, se apaga borrando `NEXT_PUBLIC_POSTHOG_KEY`.
- **Confirmar** en Render `ENVIRONMENT=production` (controla la cookie del
  refresh token, TECH_DEBT S1) y `GEMINI_API_KEY` (sin ella, "Describí el
  turno" y el asistente responden 503 con un mensaje claro).
- **Ensayar un restore de Neon** antes de depender del backup con usuarios
  reales. Lo puede hacer una sesión con el conector de Neon (rama en un
  momento del pasado, comparar conteos, borrarla) con el «sí» de Julieta, porque
  lee producción; de paso, anotar cuántas horas hacia atrás deja volver el plan gratis.
- **Medir los números reales** (pedidos por minuto, latencia p95, push que
  fallan) con el conector de Render: falta que Julieta diga qué espacio de
  trabajo usar. Con eso se decide cuándo pasar de Starter a la máquina siguiente
  (diagnóstico de escalado, `historial/2026-11-28-reintentos-de-push.md`).
- **Confirmar tres afirmaciones del video "historia de marca"** antes de
  publicarlo: "este año en Palermo", "nace en Buenos Aires" y el "¡oído!" de
  cocina como origen del nombre (`marketing/videos/historia-de-marca.md`).
- **Fotos reales para el seed** (R2.5, cuenta de Cloudinary del proyecto).
- **DNDA:** expediente presentado el 2026-09-23, se espera respuesta. El PR
  #310 queda en draft y no se mergea (lleva su DNI).

El detalle de cada env var, y cuáles ya están cargadas, está en `CLAUDE.md`,
"Pendiente de la operadora".

## Decisiones vigentes

- **Cierre de un PR:** CI y Security en verde en GitHub → captura en claro y
  oscuro si toca UI → el "sí" de Julieta → squash. Ver `CLAUDE.md`.
- **Cada pantalla responde una sola pregunta** (2026-09-28). Es la regla con
  la que se recortaron Inicio (#393), el Panel del comercio (#395) y el
  Perfil (#396); lo que sobra va a una pantalla propia, no a un acordeón.
- **Design system v5.0** (#345): Fraunces + Inter + DM Mono, que siguen.
  Su color (ámbar `#D97706`, verde bosque) quedó reemplazado por la paleta
  celeste (v6) el 2026-10-09. La fuente de verdad es
  [`design-system/`](./design-system/README.md); `design/COLOR_SYSTEM.md` y
  `design/TYPOGRAPHY_SYSTEM.md` son históricos.
- **El ámbar en lugares fijos y la letra azul marino** (Julieta, 2026-11-28,
  con su captura de referencia): el «oído» crema sobre el cielo, la tinta de la
  app `#0F3A5B` y el ámbar en la acción principal, el «+», la pestaña activa, el
  día marcado, las estrellas y el pin del mapa. Lista completa en
  [`design-system/marca-hoy.md`](./design-system/marca-hoy.md), regla 2.
- **El ícono de la app instalada es «oído» escrito a mano, en blanco sobre
  tomate** `#B8321C` (Julieta, 2026-12-13), y la miniatura al compartir va
  igual; lo escribe `frontend/scripts/build-icono-app.py`. Adentro de la app
  sigue el isotipo geométrico sobre el cielo (Julieta, 2026-11-29: crema con
  borde azul hondo, la tilde y la cinta en ámbar; la «o» sola en los tamaños
  chicos), que escribe `frontend/scripts/build-isotipo-oido.py`. Regla 4 de
  [`design-system/marca-hoy.md`](./design-system/marca-hoy.md).
- **La app no se oscurece sola.** "Sistema" resuelve a claro; el oscuro es
  elección explícita.
- **`quantity` = 1** por turno (ADR-0003). Multi-asignación, sólo con un ADR
  nuevo.
- **Pagos con Mercado Pago diferidos por decisión de Julieta** (2026-08-15):
  la beta cobra fuera de la app y se marca pagado
  (`POST /shifts/{id}/mark-paid`).
- **Cupo gratis siempre** (ADR-0030, 2026-11-22): nada pasa a pago sin el «sí»
  de Julieta; mejor que un servicio corte a que cobre; toda API externa con
  tope propio debajo del cupo gratis; integración nueva = fila nueva en el ADR.
- **Infraestructura nueva o cambio de arquitectura = ADR nuevo**
  (`docs/adr/ADR-00NN-*.md`).

## Dónde está cada cosa

| Busco… | Está en |
|---|---|
| Qué pantalla hace qué y qué código toca | [`reference/MAPA_DEL_CODIGO.md`](./reference/MAPA_DEL_CODIGO.md) |
| Cómo correr tests, Playwright y capturas en una sesión cloud | [`reference/SESION_CLOUD.md`](./reference/SESION_CLOUD.md) |
| Por qué se hizo algo | [`historial/`](./historial/README.md) y `docs/adr/` |
| Módulos del backend y sus prefijos | [`foundation/MODULES.md`](./foundation/MODULES.md) |
| Dominio (turno, estados, reputación) | [`foundation/DOMAIN.md`](./foundation/DOMAIN.md) |
| Colores, tipografía, sombras | [`design-system/`](./design-system/README.md) |
| Deploy, env vars, runbooks | [`reference/DEPLOY.md`](./reference/DEPLOY.md) |
| Plan de lanzamiento | [`planning/LAUNCH_PLAN.md`](./planning/LAUNCH_PLAN.md) |
