# ADR-0044 — PostHog: medición de uso y grabación de sesiones

**Estado:** aceptado e implementado; la clave ya está en Cloudflare, así que
**se prende con el build de producción del merge**, sólo en `oido.com.ar`
· **Fecha:** 2026-12-19 · **Pedido:** Julieta · Se apoya en el
[ADR-0030](./ADR-0030-cupo-gratis-y-topes-de-gasto.md) (cupo gratis y topes).

> **Condición para abrir la beta a gente de afuera.** Hoy la app la usan
> Julieta y un grupo de prueba que dio su consentimiento. **Antes de abrirla a
> cualquier persona fuera de ese grupo:** (1) `/privacidad` tiene que describir
> este tratamiento (grabación de la sesión, identificación por id interno,
> PostHog como proveedor en la Unión Europea, `localStorage`) y subir
> `LEGAL_TERMS_VERSION` (backend) y `frontend/lib/legal.ts`; y (2) la
> inscripción de la base en la AAIP tiene que declarar este tratamiento y el
> proveedor en la UE. Hasta entonces el texto legal **no** lo describe: por
> decisión de Julieta va al final, después de la revisión general, para no
> corregirlo en cada cambio. Si no se llega, se apaga (borrar la clave).

## Contexto

Para la beta hace falta saber cómo se usa la app de verdad: en qué paso se
traba la gente, qué toca, qué no encuentra, y ver una sesión entera cuando
alguien dice «no me anduvo». También sirve para mirar qué hizo alguien que
intentó forzar el sistema. Hoy hay dos fuentes y ninguna lo contesta:

- **Cloudflare Web Analytics** cuenta visitas por página, en conjunto.
- **«Métricas» del panel de admin** cuenta lo que quedó en la base (altas,
  turnos, postulaciones), no lo que pasó en la pantalla antes.

La primera versión de este ADR (mismo día, sin llegar a producción) era un
**modo mínimo**: una lista cerrada de ocho eventos, sin identificar a nadie,
sin grabación ni clics, todo en memoria. Julieta cambió la decisión el mismo
2026-12-19: con el modo mínimo no se ve *cómo* se usa la app, que es lo que
necesita mientras la prueba con gente que aceptó ser grabada.

## Decisión

PostHog en el frontend, con **grabación de sesiones y medición completa**,
desde un solo archivo (`frontend/lib/analitica.ts`) y apagado sin
`NEXT_PUBLIC_POSTHOG_KEY`.

### Qué se mide

- **Grabación de la sesión** (session replay): lo que se ve en la pantalla y
  lo que la persona hace. **Todos los campos de texto van tapados**
  (`maskAllInputs`). De la red se graba sólo la dirección saneada, el método,
  el estado y la duración de cada pedido; nunca cuerpos ni cabeceras.
- **Captura automática**: clics, cambios de pantalla (con el router de Next:
  `capture_pageview: "history_change"`), salida de página, clics de enojo.
- **Mapas de calor.**
- **Los eventos del embudo**, que se mandan a mano con `medir(...)` después de
  que la acción salió bien: `alta_iniciada`, `alta_completada`,
  `perfil_completo`, `identidad_enviada`, `turno_publicado`,
  `postulacion_enviada`, `turno_confirmado`. Sus propiedades son una lista
  cerrada y tipada (`EVENTOS`): rol, vía, origen.

### A quién se identifica y con qué

`identify` con el **id interno de la cuenta** y la propiedad **`rol`**
(`worker` o `employer`). Nunca nombre, mail ni teléfono: `Analitica.tsx` sólo
le pasa esos dos datos a `lib/analitica.ts`. `person_profiles:
"identified_only"`: quien navega sin sesión queda anónimo. Al cerrar sesión o
cambiar de cuenta se llama a `reset()`. Las cuentas invitadas de la beta son
compartidas: se miden sin identificar.

### Qué no se mide ni se graba

- **A quien navega sin sesión no se lo graba (2026-12-29, pedido de Abril).**
  Se le cuentan las visitas y los clics, sin identificarlo; la grabación de
  pantalla arranca recién cuando entra con su cuenta, y su navegador no baja
  el grabador antes. Es más angosto que lo decidido el 2026-12-25 (se grababa
  también a visitantes) y alcanza a las cuentas invitadas compartidas, que se
  miden sin identificar. Al cerrar sesión se corta la grabación.
- **La admin y `/admin`.** A una cuenta `admin`, a «Ver como» y a cualquier
  pantalla bajo `/admin` no se les carga PostHog; si ya estaba cargado (alguien
  navegó sin sesión y después entró como admin) se corta la grabación, se
  olvida a la persona y `antesDeEnviar` descarta todo lo que intente salir. En
  esas pantallas se ven documentos y mails de otras personas.
- **Mientras no se sabe quién es** (la sesión se está leyendo o el servidor no
  contesta) no se carga nada.
- **Lo marcado con `ph-no-capture`**, que PostHog respeta en la grabación (el
  elemento se reemplaza por un bloque vacío) y en los clics:
  - las burbujas de mensaje (`components/ui/MessageBubble.tsx`: chat de un
    turno y tickets de soporte) y el campo donde se escribe el chat
    (`app/chats/[shiftId]/page.tsx`);
  - el último mensaje de cada chat en la lista (`app/chats/MarcoChats.tsx`);
  - lo que se le pide al asistente y lo que contesta, y lo que se va dictando
    por voz ahí y en «Publicar turno» (`app/assistant/page.tsx`,
    `app/shifts/new/page.tsx`; desde el 2026-12-28: puede nombrar a una persona);
  - la tarjeta de verificación de identidad entera y la vista previa de cada
    foto del DNI y la selfie (`components/worker/IdentityVerificationCard.tsx`);
  - la tarjeta de verificación del comercio
    (`components/company/BusinessVerificationCard.tsx`);
  - el CV: nombre del archivo y link (`components/CvUpload.tsx`);
  - el botón «Salir» de la barra de la compu, que lleva el nombre de la cuenta
    en su texto accesible (`components/Navbar.tsx`).
- **Ids y tokens de las direcciones.** `antesDeEnviar` (`before_send`) pasa
  por `sanearRuta` toda dirección que sale: `$current_url`, `$pathname`,
  `$referrer` y sus variantes, el destino de los links clicados, las claves
  del mapa de calor y la dirección de cada pantalla dentro de la grabación.
  Sin `?…` ni `#…`, y los tramos variables como `[id]`: el token de
  `/restablecer`, de `/verificar-email` o de una invitación no viaja. El
  título de la pestaña tampoco.
- **A quien pidió que no lo sigan** («Do Not Track»).
- **Lo que no se usa, apagado:** encuestas, feature flags (no se evalúa
  ninguno), captura de errores (van a Sentry), web vitals, «tours»,
  experimentos, clics muertos.

**Lo que la grabación sí capta** y hay que tener presente: todo texto visible
que no esté marcado. Eso incluye nombres de comercios y de personas en
listados y fichas, direcciones de los turnos, montos, y el nombre propio en
`/profile`. Dentro de la grabación también quedan los destinos de los links de
la pantalla (con ids internos). Es lo que hace útil a la grabación y es la
razón de la condición de arriba.

### Sólo en producción

La clave es una variable de compilación, y las vistas previas de cada PR
(subdominios `*.workers.dev`) se compilan con la misma. Para que una vista
previa no mande nada, `lib/analitica.ts` mira el dominio de la página: se mide
y se graba **sólo en `oido.com.ar` y `www.oido.com.ar`**
(`HOSTS_DE_PRODUCCION`). En cualquier otro dominio no se carga el paquete ni
sale ningún pedido, aunque haya clave. `NEXT_PUBLIC_POSTHOG_HOSTS` (opcional,
lista separada por comas, sin puerto) suma dominios; la usan las pruebas E2E
para permitir `localhost`. En producción no se carga. Es además el segundo
candado del dominio autorizado en el panel de PostHog (`https://oido.com.ar`,
que no acepta comodines).

### `localStorage`, sin cookies

`persistence: "localStorage"`. PostHog guarda ahí el identificador del
dispositivo y el hilo de la sesión, para que la grabación y los embudos no se
corten en cada navegación ni al recargar. No se escribe ninguna cookie. En
`sessionStorage` quedan dos claves propias: la cuenta de eventos de la sesión
(el tope) y si esta sesión se graba o no (el sorteo).

### Servidores en la Unión Europea

`https://eu.i.posthog.com` por defecto (`NEXT_PUBLIC_POSTHOG_HOST` sólo si
hiciera falta otro). La cuenta de Julieta está creada en la región UE. En el
proyecto de PostHog se activa «Discard client IP data».

### Empaquetado con la app

PostHog (`posthog-js/dist/module.no-external`) y su grabador
(`posthog-js/dist/posthog-recorder`) se importan con `import()` cuando la
página queda ociosa y viajan en pedazos propios de la app. **No se baja código
de los servidores de PostHog** (`disable_external_dependency_loading`), así que
la CSP no suma ningún `script-src`. Pesan 677 KB sin comprimir (unos 209 KB
con gzip) y no están en la carga inicial de ninguna página.

Lo único que se le pide a PostHog además del envío es **la configuración del
proyecto**, un JSON, una vez al arrancar (`<región>-assets.i.posthog.com/array/
<clave>/config`): dice si la grabación está prendida en el panel, y sin ella
el grabador no arranca. Por eso no se usa `advanced_disable_flags` (apaga
también ese pedido) sino `advanced_disable_feature_flags`.

### Gasto: plan gratis, sin tarjeta, topes propios

- **Plan gratis, sin tarjeta** (confirmado en el panel el 2026-12-19). En ese
  plan los límites de gasto no se editan: cada producto se corta solo al
  llegar a su tope gratis, así que no hay de dónde cobrar.
- **El cupo gratis** de eventos y de grabaciones por mes: **confirmar en la
  página de precios** de PostHog y anotarlo en la fila del ADR-0030 (desde la
  sesión que escribió esto no se pudo consultar).
- **Cómo quedó el proyecto en el panel** (2026-12-19): región UE; replay
  activado con inputs enmascarados, 100 % de las sesiones, duración mínima de
  2 s, red sin cuerpos ni cabeceras; autocapture y heatmaps activados; IP
  descartada; dominio autorizado `https://oido.com.ar`; retención de las
  grabaciones de 30 días; encuestas y captura de errores apagadas.
- **Topes propios** (regla del ADR-0030):
  - `TOPE_EVENTOS` = 1000 eventos por sesión de navegador (la pestaña, aunque
    recargue). Pasado el tope no sale ningún evento más.
  - `NEXT_PUBLIC_POSTHOG_RECORDING_SAMPLE`, de 0 a 1 (por defecto 1): la
    fracción de sesiones que se graba. Se sortea una vez por sesión de
    navegador. Con 0 no se graba nada ni se baja el grabador. **Es la perilla
    para bajar el consumo de grabaciones cuando entre más gente.**
  - Duración mínima de 2 s: la grabación no arranca antes de que la página
    lleve 2 s abierta. El mínimo fino («Minimum duration» del panel de
    PostHog, que no pierde el arranque) se configura en el panel: la librería
    no lo deja fijar desde el código.

### Cómo se prende y cómo se apaga

- **Flag por ausencia.** Sin `NEXT_PUBLIC_POSTHOG_KEY` en la compilación no se
  carga el paquete ni sale ningún pedido. Es variable de build: se inlinea.
  Y fuera de los dominios de producción tampoco, aunque haya clave.
- **La clave no va en el repositorio** (aunque sea pública): vive sólo en las
  *Build variables* de Cloudflare.
- **Prender:** cargar la variable en las *Build variables* de Cloudflare y
  volver a publicar.
- **Apagar:** borrar la variable y volver a publicar.

### CSP

Sólo con clave, y sólo `connect-src`: el origen de envío (`eu.i.posthog.com`)
y el de la configuración (`eu-assets.i.posthog.com`). El grabador comprime en
un web worker armado desde un `blob:`; `worker-src 'self' blob:` y `blob:` en
`script-src` ya estaban (los usa el mapa), así que no se agrega nada más.

## Alternativas descartadas

- **El modo mínimo** (la primera versión de este ADR): lista cerrada de
  eventos, sin `identify`, `persistence: "memory"`, sin grabación ni clics. No
  manda datos personales, pero no muestra cómo se usa la app. Descartado por
  Julieta el 2026-12-19; el costo es la condición de arriba.
- **El snippet de PostHog con sus valores por defecto.** Usa cookies, baja
  código desde PostHog (obliga a abrir `script-src`), graba los campos sin
  tapar e identifica con lo que se le pase.
- **Identificar con mail o nombre.** Haría más cómodo buscar una sesión, pero
  manda datos personales a un tercero sin necesidad: con el id interno, la
  admin encuentra a la persona en «Personas».
- **Grabar también `/admin`.** Ahí se ven DNI, constancias y mails de terceros.
- **Mandar los eventos desde el backend.** No ve la pantalla.

## Consecuencias

- La app manda a un tercero, en la UE, una grabación de lo que cada persona
  ve y hace. Es un tratamiento de datos personales que **hoy `/privacidad` no
  describe**: vale sólo para el grupo de prueba con consentimiento (ver la
  condición).
- Los nombres de terceros visibles en pantalla quedan en las grabaciones. Si
  hiciera falta taparlos, el camino es marcar esos textos con `ph-no-capture`
  o prender `maskTextSelector`; hoy no está hecho.
- Sumar una pantalla con datos sensibles obliga a marcarla con
  `ph-no-capture` (`NO_CAPTURAR` en `lib/analitica.ts`).
- Con «Do Not Track» prendido o con la fracción de grabación por debajo de 1,
  hay sesiones que no se ven: no es una falla.
- El grabador manda por tandas, cuando hay actividad: una pestaña quieta no
  manda nada.

## Tests

- `frontend/lib/analitica.test.ts`: saneo de rutas y direcciones, el filtro de
  salida (eventos, clics, mapa de calor, grabación, admin), identificación
  sólo con id y rol, `reset` al cerrar sesión, exclusión de la admin, topes,
  fracción de grabación y que fuera de los dominios permitidos no se carga
  ni se manda nada.
- `frontend/e2e/analitica.spec.ts`: sin clave no sale nada ni se carga el
  código (corre siempre). Con un build con clave y
  `NEXT_PUBLIC_POSTHOG_HOSTS=localhost`, a mano: desde `127.0.0.1` (que hace
  de vista previa) no sale nada; se mide y se graba
  una sesión con el chat tapado, el `identify` lleva sólo id y rol, ningún
  envío contiene el mail ni el nombre de la cuenta, una dirección con token
  sale saneada, a la admin no se le carga nada, no hay errores de CSP ni
  código bajado de PostHog.
