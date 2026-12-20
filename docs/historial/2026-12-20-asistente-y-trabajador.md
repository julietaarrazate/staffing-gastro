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
