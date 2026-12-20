# Tanda 3 de la recorrida: asistente y trabajador (#PR_TANDA3)

**Pedido:** Julieta («arreglá todo»), tras la recorrida previa a la beta: COM-07, COM-08, TRAB-01, 02, 04, 05, 06 y 13.

**Qué cambió:**
- `/assistant` (los dos roles): cabecera negra «Pase» como las demás pantallas del adentro (`app-cielo cielo-limpio cielo-compu`), botón «Enviar» (antes «Completar»), el contador de consultas sólo aparece con 20 o menos (el backend devuelve sólo lo que queda), y el globo tomate de quien pregunta lleva letra blanca antes de `lg` en los dos temas (en oscuro daba ~3:1; ahora ~6:1). `frontend/app/assistant/page.tsx`, `frontend/app/globals.css`.
- Dictado (`lib/use-voice-dictation.ts`, `app/assistant/page.tsx`, `app/shifts/new/page.tsx`): sin soporte el micrófono queda apagado y una línea dice «Tu navegador no permite dictar; escribilo o probá con Chrome»; con el permiso denegado el aviso dice dónde habilitarlo (candado de la barra o ajustes del navegador, Micrófono, Permitir). Parte de #914.
- `/my-shifts`: entre 2 h y 30 min antes, «Voy en camino» va arriba de la fila de botones; «Llegué» se habilita 30 min antes y lo dice debajo (`app/my-shifts/page.tsx`).
- Chip del Inicio: «Recibo turnos» / «No recibo turnos» (antes «Disponible»); el botón del Perfil sigue siendo «Estoy disponible ahora» y no cambia qué se comparte (`components/worker/CieloInicio.tsx`).
- Bienvenida del trabajador: el avatar usa la inicial del nombre, no una «T» fija (`app/bienvenida/page.tsx`).
- Ajustes: «Notificaciones push» pasa a «Avisos en el teléfono» (`components/PushToggle.tsx`).
- E2E y Vitest actualizados por los textos nuevos, y pruebas nuevas del micrófono apagado, la cabecera, «Enviar» y el contador oculto.

**Por qué así:** TRAB-01 pedía «mismo nombre»; no son el mismo estado (recibir turnos vs. compartir la ubicación 4 h, ADR-0014), así que se distinguieron los nombres sin tocar qué se comparte.

**Queda abierto:** voz y push reales en iPhone y con permisos del sistema no se pueden probar con navegador automático.

## Lo que vio Julieta en el teléfono (Pedido: Julieta)

**Pedido:** Julieta, probando la app en su teléfono.

**Qué cambió:**
- «Algo salió mal» tras un deploy: la app abierta de antes mezcla código viejo y nuevo y rompe con `m.f is not a function` o «module factory is not available». `esErrorDeCarga` reconoce ese mensaje, y `app/error.tsx` y `app/global-error.tsx`, con CUALQUIER error, piden `/version.json`; si es distinta de la del bundle recargan solos (con el freno anti-loop de `puedeRecargarPorError`) y «Probar de nuevo» recarga completo (`lib/recarga-por-error.ts`). `ActualizadorVersion` ya chequeaba al volver la pestaña a primer plano: sin cambios.
- Publicar turno y evento, paso «Cuándo»: si el fin cae antes del inicio el mismo día, el campo «Fin» pasa solo a la fecha del día siguiente, al elegir el fin o al cambiar el inicio (`finConDiaResuelto` en `lib/turno-horario.ts`; `app/shifts/new/page.tsx`, `app/shifts/new-event/page.tsx`, también los puestos con horario propio).
- Ajustes → «Eliminar mi cuenta»: la ventana pregunta «¿Seguro que querés eliminar tu cuenta?» y el botón de salida dice «Cancelar» (antes «Volver») (`components/profile/TusDatos.tsx`).
- Tema oscuro: el logo grande de la cabecera negra va en tomate también en oscuro (3,3:1 sobre el negro, por encima del 3:1 de un dibujo) (`.marca-firma` en `globals.css`). «Elegir a quién va» del panel ya era tomate salvo con un turno terminado sin cobrar; se verificó en claro y oscuro, sin cambios.

**Queda abierto:** el panel promete elegir aunque ningún postulante esté verificado: `GET /shifts/me` sólo trae `pending_applicants_count`; haría falta un conteo de postulantes elegibles.
