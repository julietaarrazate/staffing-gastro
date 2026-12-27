# ADR-0030 — Cupo gratis por defecto y topes de gasto en cada integración

**Estado:** aceptado · **Fecha:** 2026-11-22 · **Decisión de Julieta:**
2026-11-22 («siempre usamos el cupo free, no nos pasamos de eso»).

## Contexto

Oído corre sobre servicios con plan gratis (Neon, Cloudinary, Resend, Sentry,
Gemini, GitHub, Zernio) y dos pagos de precio conocido: Cloudflare (Workers
Paid, desde diciembre de 2026) y Render (Starter desde el 2026-12-31). Hasta
el 2026-12-19 este párrafo contaba a Cloudflare entre los gratis; la tabla ya
lo tenía como pago. El riesgo que quiere evitar
Julieta es conocido: un producto anda bien en pruebas, llegan usuarios reales,
algún servicio pasa su límite y aparece un cargo que nadie esperaba. Pasa
sobre todo con servicios que **cobran el excedente** en vez de **cortar**, y
con APIs cuya clave está atada a una cuenta con tarjeta.

## Decisión

1. **Plan gratis por defecto.** Ningún servicio pasa a pago sin el «sí»
   explícito de Julieta, anotado en la tabla de abajo. Excepciones vigentes:
   Render Starter (USD 7 fijos por mes, decidido el 2026-11-18) y Cloudflare
   Workers Paid (unos USD 5 por mes; **cobra el excedente**, así que su alerta
   de uso y de facturación es la que más importa).
2. **Mejor que corte a que cobre.** Si un servicio puede funcionar sin tarjeta,
   no se le carga tarjeta. Si la exige, se configura un tope de gasto o una
   alerta de facturación en el valor más bajo que permita.
3. **Tope propio por debajo del cupo.** Toda integración que llama a una API
   externa desde la app tiene un tope diario o mensual en Oído, debajo del
   cupo gratis (como referencia, 80 %), y al llegar al tope **degrada con un
   mensaje claro** en vez de seguir llamando. El patrón ya existe: los topes
   diarios de Gemini (`gemini_daily_limit_*` en `backend/app/core/config.py`) y
   el «flag por ausencia» (sin clave, la función se apaga sola).
4. **Integración nueva = fila nueva acá**, en el mismo PR: qué cupo gratis
   tiene, qué pasa al pasarlo (corta o cobra), qué tope pone Oído y cómo se
   mira el consumo.
5. **Generaciones que gastan créditos** (videos, voces, imágenes con IA) se
   piden de a una y con el «sí» de Julieta.


### Gemini: modelo y reserva (2026-12-19)

- **Principal:** `gemini-3.5-flash-lite` (`GEMINI_MODEL`, default del código; en Render
  la variable no existe, así que el cambio de default es lo que migra el modelo). Es el
  único de la cuenta con cupo para uso real: 500 por día.
- **Reserva:** `gemini-3.6-flash,gemini-3-flash` (`GEMINI_FALLBACK_MODELS`), 20 por día cada
  uno. Salva un mal día; no sostiene el uso normal. Los ids están confirmados en AI Studio.
- **Cuándo pasa a la reserva** (`_call_gemini`, `backend/app/core/gemini.py`): 429 por cupo
  del **día** (el cuerpo de Google nombra la cuota `PerDay`) o 404 (modelo dado de baja,
  se loguea error con el modelo). Un 429 sin esa pista (ráfaga por minuto; el principal
  admite 15) se reintenta en el mismo modelo con la espera corta de siempre y **no pasa a
  la reserva**: si no cede, se responde «probá en un rato» (un pico de un minuto se comería
  los 20 pedidos diarios de la reserva). 5xx y timeouts se reintentan en el mismo modelo.
- **Cuánto dura la marca de «agotado»** (en memoria): cupo diario, hasta la medianoche del
  Pacífico (cuando Google reinicia el cupo, no la de Argentina); una ráfaga no deja
  marca; 404, 1 hora. Un pedido que anda limpia la marca. Si todos los
  modelos están marcados, se responde «probá en un rato» sin llamar a Google.
- **Por persona:** 20 consultas por día por cuenta en cada asistente
  (`ASSISTANT_DAILY_LIMIT_PER_ACCOUNT`), con el mensaje «Llegaste al máximo de consultas por
  día. Probá más tarde.»; la cuenta invitada compartida cuenta por IP. Con 100 y 120
  llamadas globales por día, hacen falta al menos 5 cuentas para agotar una función.
- El tope propio cuenta pedidos de la app, no los de la reserva: la reserva tiene cupo propio.

## Inventario (al 2026-11-22; actualizado el 2026-12-17)

«Verificado» = mirado con las herramientas de la sesión. «A verificar» =
lo tiene que mirar Julieta en el panel del servicio (lista en `STATUS.md`).

**Actualización del 2026-12-17 (pedido de Abril; no cambia la decisión):**
las filas de Render, Gemini, Cloudinary, Sentry, GitHub Actions y Zernio se
reescribieron con lo que Abril miró ese día en el panel de cada servicio
(«verificado el 2026-12-17»). Las de Vercel y Cloudflare se corrigieron
porque contradecían a `DEPLOY.md`, **sin mirar su panel**: su plan queda «a
verificar». Las demás filas quedan como estaban el 2026-11-22. Debajo de la
tabla van las notas de Render.

| Servicio | Para qué | Plan | Si se pasa del cupo | Tope o resguardo hoy | Falta |
|---|---|---|---|---|---|
| Neon | Base de datos | Gratis (verificado: proyecto `staffya-us-east`, máximo 0,25 CU, 1 GB por rama) | Se suspende el cómputo hasta el mes siguiente; el plan gratis no cobra | Autoescala tope 0,25 CU | No cargar tarjeta ni subir de plan sin ADR |
| Render | Backend y scheduler | **Hoy Free** (verificado el 2026-12-17: workspace en plan Hobby, sin tarjeta, USD 0 facturado; `staffya-backend` en Free, 1 instancia, sin escalado automático). Pasa a Starter, USD 7/mes (decidido), el 2026-12-31 | En Free no cobra: al agotar las 750 horas gratis del mes **suspende todos los servicios gratis del workspace** hasta el mes siguiente (nota 1). En Starter, instancia de precio fijo más los extras de la nota 2 | Sin tarjeta, no puede cobrar | El 2026-12-31, al cargar la tarjeta: «spend limit» de compilaciones en USD 0, una sola instancia, sin escalado automático (nota 2) |
| Vercel | Nada desde el 2026-10-19: el frontend corre en Cloudflare ([DEPLOY.md](../reference/DEPLOY.md)) | Retirado. El proyecto `staffing-gastro` sigue existiendo, sin cambios desde ese día (verificado el 2026-12-17 con las herramientas de la sesión); el plan del equipo no se pudo ver (se espera Hobby) | Hobby no cobra: pausa | Sin uso | A verificar que el equipo esté en Hobby y sin tarjeta |
| Gemini (Google) | Describí el turno, asistentes, soporte | Nivel gratuito (verificado el 2026-12-17: las dos claves que lista AI Studio están en el nivel gratuito, en proyectos sin facturación configurada). Cupo por modelo, verificado el 2026-12-19 en AI Studio: `gemini-3.5-flash-lite` 15 pedidos/min, 250K tokens/min, 500/día; `gemini-3.6-flash` y `gemini-3-flash` 5/min, 250K, 20/día cada uno. `gemini-3.5-flash` (el default anterior) no figura en esa tabla | Sin facturación, rechaza llamadas; **sólo podría cobrar si alguien activa la facturación en uno de esos proyectos** | Topes diarios por función: `parse_text` 200, `asistente` 100, `trabajador` 120, `soporte` 30 (suman 450, debajo de las 500/día del modelo principal); 20 consultas por día por cuenta en cada asistente; reserva si el principal se agota (ver «Gemini: modelo y reserva») | No activar la facturación en esos proyectos sin ADR |
| Anthropic (Claude) | Nada: alternativa a Gemini preparada y **apagada** ([ADR-0045](./ADR-0045-claude-como-alternativa-apagada.md)) | Sin cuenta ni clave cargada. No tiene nivel gratuito | Cobra por uso desde la primera llamada | Los topes diarios de Gemini también lo frenan (`gemini_daily_limit_*`) | No prender sin el «sí» de Julieta y sin tope de gasto mensual en la consola de Anthropic |
| Cloudinary | DNI, selfies y CV | Free (verificado el 2026-12-17: sin tarjeta ni datos de facturación; 0,8 % del cupo del mes usado) | El plan gratis corta las subidas | Los documentos se borran tras decidir (ADR-0021) | — |
| Resend | Mails | Gratis (verificado el 2026-12-18 con las herramientas de la sesión: 100 mails por día, día UTC, y 3.000 por mes; 1 dominio) | Rechaza envíos sin avisar; no cobra | **Tope propio por día y por prioridad** (`EMAIL_DAILY_LIMIT_*`: 50 para lo que no frena a nadie, 75 para lo que la persona espera, 95 para recuperar la contraseña), con la cuenta en la base y aviso por mail a la admin al empezar a recortar y al agotarse (`notification/infrastructure/email_quota.py`) | Con más de unas 75 altas por mail en un día, el mail de confirmación no sale hasta el día siguiente: ahí se decide el plan pago |
| Sentry | Errores y el monitor de `/health/db` | Developer, gratis (verificado el 2026-12-17: presupuesto pay-as-you-go en USD 0, sin medio de pago). Incluye 1 monitor de uptime, ya en uso | Descarta eventos | Muestreo de trazas 0,1; pay-as-you-go en USD 0 | **Cuidado:** la pantalla de cambio de plan trae precargado un tope extra de USD 300 por mes; no confirmarla sin bajarlo a 0 |
| Cloudflare | Frontend (Worker `oido-frontend`, desde el 2026-10-19), DNS, límite de intentos, Turnstile, webhook de pagos (ADR-0018) | **Workers Paid, unos USD 5/mes** (confirmado por quien lleva la cuenta el 2026-12-18; el plan no se pudo mirar desde la sesión) | **Es el único servicio que cobra el excedente:** pasado lo incluido en el plan, factura el uso de más | — | Alerta de uso y de facturación en el panel de Cloudflare ([pasos](../reference/PENDIENTE_OPERATIVO.md#avisos-de-cupo-lo-que-se-configura-a-mano)) |
| Google Sign-In | Ingreso con Google | Gratis | — | — | — |
| CARTO (mapas) | Estilo y mosaicos del mapa | Gratis, sin clave (ADR-0001) | — | — | **A verificar las condiciones de uso comercial** de los basemaps |
| OpenStreetMap (Overpass) | Comercios a captar | Gratis, uso razonable | Rechaza pedidos | Copia semanal, no en vivo (ADR-0029) | — |
| GitHub Actions | CI y la copia mensual de Overture | Free (verificado el 2026-12-17) | Se frena: presupuesto de Actions en USD 0 con el uso bloqueado al pasarlo (igual Packages, Git LFS, Codespaces y créditos de IA) | Presupuestos en USD 0 con bloqueo | — |
| Zernio | Comentario → mensaje privado | Free, sin tarjeta (verificado el 2026-12-17; cuenta creada por Abril ese día). 2 cuentas conectadas gratis; de la 3.ª a la 10.ª, USD 6 por cuenta por mes, y exige tarjeta. El panel no muestra ningún límite mensual de mensajes ni de respuestas automáticas | Anuncios, teléfonos, SMS, X e iMessage se pagan por uso desde un saldo, que está vacío: sin saldo ni tarjeta no hay de dónde cobrar | Sin tarjeta y sin saldo (decisión de este ADR); sólo las 2 cuentas gratis | No cargar saldo ni tarjeta, ni conectar una 3.ª cuenta, sin el «sí» |
| PostHog | Medición de uso y grabación de sesiones del frontend ([ADR-0044](./ADR-0044-posthog-medicion-y-grabacion.md)); **apagada hasta cargar `NEXT_PUBLIC_POSTHOG_KEY`** | Gratis, nube de la UE, sin tarjeta, confirmado en el panel el 2026-12-19 (cupo de eventos y de grabaciones por mes: **confirmar en la página de precios**); grabaciones retenidas 30 días | Cada producto se corta solo en su tope gratis (en el plan gratis los límites de gasto no se editan); sin tarjeta no hay de dónde cobrar | Sólo mide en los dominios de producción (las vistas previas no gastan cupo); topes propios en `frontend/lib/analitica.ts`: 1000 eventos por sesión de navegador (`TOPE_EVENTOS`) y la fracción de sesiones grabadas (`NEXT_PUBLIC_POSTHOG_RECORDING_SAMPLE`, por defecto 1); sin feature flags, encuestas ni captura de errores | Hecho el 2026-12-19: proyecto configurado sin tarjeta y clave cargada en Cloudflare ([PENDIENTE_OPERATIVO.md](../reference/PENDIENTE_OPERATIVO.md), «PostHog: medición de uso y grabación»). Queda bajar la fracción de grabación cuando entre más gente |
| Mercado Pago | Cobro a comercios | Apagado | Comisión por cobro, solo cuando se cobra | Apagado hasta el 28/2 | — |
| ElevenLabs y similares | Voces, video, imágenes | Créditos | Gasta créditos | Regla 5 | — |

**Notas de Render (2026-12-17):**

1. **Riesgo operativo mientras el plan sea Free.** Las 750 horas gratis del
   mes son **por workspace**, no por servicio. El backend está despierto casi
   todo el tiempo (lo sondean los monitores), así que las usa casi todas; en
   el mismo workspace hay además otros cuatro servicios gratis de otros
   proyectos (vistos con las herramientas de la sesión) que gastan del mismo
   cupo cada vez que se despiertan. Si se pasan, Render **suspende todos los
   servicios gratis** hasta el mes siguiente: la app queda caída. Se termina
   al pasar el backend a Starter.
2. **Extras posibles cuando haya tarjeta**, según la documentación de Render:
   - *Minutos de compilación:* 500 incluidos. Tiene «spend limit»: va en
     **USD 0**.
   - *Ancho de banda:* 5 GB incluidos; USD 0,15 por GB de más, **sin tope**.
     Hay que mirarlo en el panel.
   - *Instancias:* dejar **una**, sin escalado automático.

## Consecuencias

- Puede pasar que algo deje de funcionar por haber llegado al cupo (por
  ejemplo, las respuestas automáticas de Zernio si un video se vuelve viral).
  Es el costo aceptado: preferimos que se frene a recibir un cargo. Cuando
  pase, se decide con Julieta si conviene pagar ese mes.
- **Aviso antes del tope (2026-12-18).** Todo servicio tiene que avisar
  cuando se acerca a su cupo, para decidir con tiempo si se sube de plan y no
  enterarse cuando ya se cortó. El backend le manda un mail a la admin
  (`ADMIN_EMAILS`) al pasar el 80 % y otro al pasar el 95 %
  (`QUOTA_ALERT_PERCENT`, `QUOTA_ALERT_PERCENT_CRITICAL`), una vez por
  servicio y por período
  (`backend/app/modules/notification/infrastructure/quota_watch.py`). Desde el
  2026-12-27, si ese mail no le llega a ninguna admin (proveedor caído, cupo
  de mails gastado), el aviso no queda por dado: se reintenta cada hora,
  hasta 3 intentos fallidos por día; después sigue al día siguiente:

  | Servicio | Quién avisa | Qué mira |
  |---|---|---|
  | Resend | El backend (`email_quota.py`) | Mails del día contra el tope propio |
  | Gemini | El backend | Llamadas del día de cada función contra su tope propio. La cuenta vive en memoria: tras un reinicio puede avisar tarde |
  | Cloudinary | El backend | Porcentaje de créditos del mes, de su API de uso |
  | Neon, espacio | El backend | Tamaño de la base contra `NEON_STORAGE_LIMIT_MB` (1024) |
  | Neon, cómputo | El backend, **sólo con `NEON_API_KEY` cargada en Render** | Horas de cómputo del mes contra `NEON_COMPUTE_LIMIT_CU_HOURS` (100) |
  | Cloudflare, GitHub Actions, Sentry, PostHog | El panel de cada uno, a mano | [Pasos](../reference/PENDIENTE_OPERATIVO.md#avisos-de-cupo-lo-que-se-configura-a-mano) |
  | Render | Nadie: en Free se mira a mano hasta el 2026-12-31; Starter es de precio fijo | — |

  El mail diario de la cola de identidad suma una línea con el último uso
  leído.
- **Pantalla «Servicios» (2026-12-19).** `/admin/servicios` muestra el uso de
  cada servicio con un semáforo que corta donde cortan los mails (amarillo
  desde el 80 %, rojo desde el 95 %); los que el backend no puede leer
  (Cloudflare, Render, Sentry, GitHub Actions, PostHog) figuran como «Se mira a
  mano»,
  con su plan y el link a su panel. El plan de cada uno está escrito en
  `backend/app/modules/admin/domain/servicios.py` (`CATALOGO`): **si cambia
  una fila de la tabla de arriba, se cambia ahí en el mismo PR.**
- **Vencimientos (2026-12-19).** Lo que vence (el dominio, una renovación
  anual, el fin de una prueba gratis) no lo informa ningún proveedor de una
  forma que se pueda leer: la admin lo carga a mano en la misma pantalla y el
  backend manda un mail 30 y 7 días antes
  (`backend/app/modules/admin/infrastructure/expiration_notice.py`).
- **Importe, moneda y repetición (2026-12-26).** Cada vencimiento puede decir
  cuánto es, en pesos o en dólares, y si se repite todos los meses o todos los
  años: la pantalla pasa a ser un almanaque que dice cuánto hay que pagar cada
  mes. Tres reglas: **las monedas nunca se suman entre sí** (un total por
  moneda, sin tipo de cambio); lo que se repite **avisa por su próxima fecha**
  (una vez por vuelta); y **lo mensual avisa sólo 7 días antes**, porque está
  siempre a menos de 30 días de su próxima fecha y un mail por mes que no dice
  nada enseña a no leerlos. Lo que cae el 29, 30 o 31 pasa al último día en los
  meses que no llegan. Las fechas las calcula el backend
  (`admin/domain/servicios.py`: `fechas_de`, `proximo`); la pantalla no.
