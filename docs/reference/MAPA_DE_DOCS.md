# Mapa de la documentación (`docs/`)

Movido desde `CLAUDE.md` (2026-10-09). Índice largo: consultarlo solo para ubicar un doc.

**Al arrancar una sesión, leé primero [docs/STATUS.md](../STATUS.md)**
(qué está abierto hoy) y, para ubicarte en el código,
[docs/reference/MAPA_DEL_CODIGO.md](./MAPA_DEL_CODIGO.md)
(qué pantalla hace qué y dónde vive cada pieza). Para correr tests,
Playwright y capturas en una sesión cloud:
[docs/reference/SESION_CLOUD.md](./SESION_CLOUD.md). Para medir rendimiento antes y después de un cambio:
[docs/reference/RENDIMIENTO.md](./RENDIMIENTO.md). Para medir si un cambio de instrucciones mejora a los agentes: [docs/reference/EVALS_AGENTES.md](./EVALS_AGENTES.md). La copia diaria de la base de producción: [docs/reference/RESPALDO_DIARIO.md](./RESPALDO_DIARIO.md). Qué pruebas corren en GitHub y cómo cuidar los minutos (también para otros repos): [docs/reference/CI_MINUTOS.md](./CI_MINUTOS.md). Si algo se cae (cómo darse cuenta, qué mirar, cómo volver atrás, qué apagar sin deploy): [docs/reference/INCIDENTES.md](./INCIDENTES.md). También conviene mirar [docs/BUGS.md](../BUGS.md) (bugs
recurrentes ya resueltos, para no reintroducirlos) y
[docs/TECH_DEBT.md](../TECH_DEBT.md) (deuda vigente por prioridad).

Antes de tocar algo, leé lo relevante. No dupliques info: referenciá.

- **Fundación** — [PRODUCT.md](../foundation/PRODUCT.md) · [DOMAIN.md](../foundation/DOMAIN.md) ·
  [ARCHITECTURE.md](../foundation/ARCHITECTURE.md) · [PRINCIPLES.md](../foundation/PRINCIPLES.md)
- **Identidad visual / diseño** — [ART_DIRECTION.md](../design/ART_DIRECTION.md)
  (dirección de marca, territorio, benchmark — punto de partida) ·
  **sistema vigente: [`docs/design-system/`](../design-system/)** (empezar por [`marca-hoy.md`](../design-system/marca-hoy.md))
  (`color-system.md`, `typography.md`, `elevation.md`…) ·
  [COLOR_SYSTEM.md](../design/COLOR_SYSTEM.md) (histórico v1–v4 + el
  método de medición de contraste, que sigue vigente) ·
  [TYPOGRAPHY_SYSTEM.md](../design/TYPOGRAPHY_SYSTEM.md) (histórico: su
  recomendación Archivo/Geist nunca se aplicó) ·
  [ICONOGRAPHY_SYSTEM.md](../design/ICONOGRAPHY_SYSTEM.md) ·
  [DESIGN_TOKENS.md](../design/DESIGN_TOKENS.md) (radios, sombras, espaciados) ·
  [BRIEF_IDENTIDAD_VISUAL.md](../design/BRIEF_IDENTIDAD_VISUAL.md) (spec técnica
  para el diseñador externo).
- **Auditorías y reportes** — fotos de un momento, **no estado vigente**:
  `docs/audits/` y los `*_REPORT.md`/`*_LOG.md`/`PRODUCTION_HARDENING.md`/
  `SECURITY_CHANGES.md` de la raíz (agosto y septiembre de 2026). El código
  los cita como fuente de decisiones puntuales, por eso no se movieron.
- **ADRs vigentes** (`docs/adr/ADR-00NN-*.md`): 0001 MapLibre · 0002 sesiones revocables ·
  0003 `quantity`=1 permanente · 0004 cancelación del trabajador + insignias ·
  0005 mensualidad al comercio (pagos, Fase 1) · 0006 alta de local desde el
  mapa · 0007 no-show/cancelación tardía manual · 0008 asistencia
  simplificada y no-show automático · 0009 escalada automática de urgencia
  (reemplazado por el 0054) ·
  0010 modelo de confianza en cuatro dominios · 0011 segunda y tercera tinta ·
  0012 pago de referencia
  (el "match" del mapa y el aviso de pago fuera de mercado al comercio) ·
  0013 verificación del comercio (constancia de AFIP; por qué NO es
  `cuit_verificado` y por qué no se guarda el número) · 0014 "Disponible
  ahora" (el trabajador prende su posición real por un rato —2h desde el
  0062, que además pregunta antes de apagarse— para que el comercio
  mida la distancia desde ahí y no desde su domicilio; el pin en el mapa
  siempre va desplazado — `fuzz_point`, TECH_DEBT.md S4; lo extiende el 0043:
  el feed de quien trabaja también mide desde ahí) ·
  0045 Claude preparado como alternativa a Gemini, apagado (`AI_PROVIDER`;
  es pago, no se prende sin el «sí») ·
  0047 puntualidad: sin llegada marcada no cuenta, «¿Llegó a horario?» con la
  reseña y el porcentaje con 3 turnos · 0048 el uso del plan cuenta turnos
  completados, no publicados (modifica el 0005) ·
  0052 volver a una versión anterior con la base migrada (el arranque no exige
  la última migración; las migraciones sólo suman) ·
  0054 a cuánta gente se le avisó, tandas de avisos, qué es urgente y avisos a la
  administración en el momento (reemplaza el 0009) ·
  0055 corridas de GitHub repetidas que no prenden una máquina, y cupo propio
  para la copia de la base (ajusta el 0050 y el 0051) ·
  0056 lo acordado no cambia: lo publicado sólo mejora y un sí vale para lo que se
  vio (cambia la edición del 2026-11-26) ·
  0057 «hubo un problema»: cualquiera de las dos partes avisa que un turno salió
  mal, el turno queda en pausa y lo resuelve la administración (completa el 0053) ·
  0058 la barra de arriba es negra y lisa en todos los anchos (ya no es una
  píldora en el celular) ·
  0059 «Buscar personas» en dos grupos: quién está ahora y quién es de la zona;
  14 días sin abrir la app ·
  0060 orden de los postulantes de un turno urgente (gente del local, después
  quien no faltó) y persona nueva con calificación neutra (completa el 0031) ·
  0061 llegada avisada: quien no logra ubicarse avisa que llegó y el comercio
  lo confirma; si no contesta, decide la administración ·
  0062 «Disponible ahora» dura dos horas y pregunta antes de apagarse
  (modifica el 0014) ·
  0064 en un evento, postularse a un lugar vale para todos los lugares iguales (completa
  el 0003) ·
  0063 locales validados: el comercio tiene locales que revisa la
  administración, y un turno normal se hace en uno validado (interruptor
  `LOCALES_VALIDADOS_OBLIGATORIO`, apagado por defecto) ·
  0065 recordatorios de verificación: al comercio sin constancia solo (3 y 7
  días), a quien trabaja sin identidad verificada a mano ·
  0015 turno "no cubierto" (estado nuevo para un turno asignado que nadie
  confirma, o publicado que nadie toma, cuyo horario ya pasó — sin impacto
  de reputación, ventana de gracia según `urgent`) · 0016 bloqueo optimista
  del turno · 0017 frontend en Cloudflare Workers con OpenNext (propuesto) ·
  0018 backend detrás de Cloudflare con secreto compartido (propuesto) ·
  0019 comercios a captar desde OpenStreetMap · 0020 sin plan gratis (el
  escalón de entrada del comercio es pago) · 0021 documentos de identidad
  privados con link que vence · 0022 cobro mensual sin débito automático ·
  0023 verificación en dos pasos obligatoria para las cuentas admin ·
  0024 efectos de una suspensión · 0025 encuesta para locales (módulo propio, sin IP, retención a 12 meses) · 0026 postulación `desasignada` (quien tuvo el turno y lo dejó queda al final, con su marca) · 0027 el relieve del filete como profundidad (vigente en la landing) · 0028 la dirección suave en la app («la hoja sobre el cielo», de a una pantalla) · 0029 comercios a captar desde una copia semanal de OpenStreetMap por barrio (actualiza 0019) · 0030 cupo gratis y topes de gasto · 0031 orden de postulantes (P2) y reconfirmación (P3) · 0032 la app en la compu a todo el ancho · 0033 la compu en tarjetas · 0034 carril urgente: «Puedo ir ya» y confirmación directa (P4) · 0035 la sesión en cookies que la página no puede leer (la marca de la app, el pase de un solo uso de los WebSocket y los términos exigidos en el servidor). De la 0036 en adelante, el título de cada archivo dice qué decide; las últimas son 0053 (ningún turno queda trabado esperando a alguien) y 0054 (a cuánta gente le llegó, y qué es urgente).
- Fases siguientes (a construir): negocio por módulo, reglas operativas,
  arquitectura técnica, desarrollo, diseño, IA, integraciones, producto y ADRs.

Arranque técnico y pasos de DB: `backend/README.md` y `frontend/README.md`.
Videos para redes en Remotion (instalar, previsualizar, renderizar cada pieza, capturas y sonidos): [`marketing/remotion/README.md`](../../marketing/remotion/README.md).
Teaser «El futuro de la gastronomía» (presentación 3D y sus videos: qué es, dónde quedó guardada cada pieza y cómo se rehace): [`TEASER_FUTURO_GASTRONOMIA.md`](./TEASER_FUTURO_GASTRONOMIA.md).

