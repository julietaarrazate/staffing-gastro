# ADR-0044 — PostHog para medir el uso, sin datos personales

**Estado:** aceptado e implementado; **apagado hasta que se cargue la clave**
· **Fecha:** 2026-12-19 · **Pedido:** Julieta · Se apoya en el
[ADR-0030](./ADR-0030-cupo-gratis-y-topes-de-gasto.md) (cupo gratis y topes).

## Contexto

Para la beta hace falta saber en qué paso se traba la gente: cuántas personas
empiezan a crear la cuenta, cuántas terminan, cuántas completan el perfil,
publican un turno, se postulan y confirman. Hoy hay dos fuentes y ninguna lo
contesta:

- **Cloudflare Web Analytics** cuenta visitas por página, en conjunto. No
  sabe de acciones.
- **«Métricas» del panel de admin** cuenta lo que quedó en la base (altas,
  turnos, postulaciones). No sabe quién llegó a una pantalla y se fue.

La app dice en `/privacidad` que no usa cookies de terceros ni de
seguimiento, y trata datos sensibles (DNI, selfie, ubicación). Cualquier
herramienta de medición que se sume tiene que respetar eso.

## Decisión

Se suma **PostHog**, sólo en el frontend (`posthog-js`, empaquetado con la
app), detrás de un único módulo: `frontend/lib/analitica.ts`. Nadie más
habla con PostHog.

### Qué se mide

Una lista **cerrada y tipada** (`EVENTOS` en `lib/analitica.ts`):

| Evento | Cuándo | Propiedades (valores posibles) |
|---|---|---|
| `$pageview` | Cada pantalla vista | `rol` (`worker`, `employer`, `sin_sesion`) |
| `alta_iniciada` | Tocó el formulario de `/register`, o Google devolvió un mail sin cuenta. Una vez por carga de página | `via` (`formulario`, `google`) |
| `alta_completada` | El servidor creó la cuenta | `rol`, `via` |
| `perfil_completo` | Terminó `/bienvenida` cargando sus datos (no «Dejar para después» ni «Omitir») | `rol` |
| `identidad_enviada` | El servidor recibió el DNI y la selfie (trabajador) o la constancia (comercio) | `rol` |
| `turno_publicado` | El servidor publicó un turno | `origen` (`turno`, `evento`, `borrador`) |
| `postulacion_enviada` | El servidor aceptó la postulación | — |
| `turno_confirmado` | Quien trabaja confirmó el turno asignado | — |

Cada evento se manda **después** de que la acción salió bien. Además viaja
la **ruta saneada** de la pantalla: sin `?…` ni `#…`, y con los tramos
variables como `[id]` (`/shifts/[id]/candidates`).

### Qué no se mide, nunca

- **Quién es la persona.** `person_profiles: "never"`, sin `identify`. No
  viajan ids de cuenta, mails, nombres, texto libre, coordenadas ni montos.
  Una propiedad fuera de la lista, o con un valor que no es de los
  enumerados, se descarta en `lib/analitica.ts`.
- **Lo que PostHog agrega por su cuenta.** La dirección completa, el título
  de la pestaña, el `referrer`, el tamaño de pantalla y la zona horaria se
  sacan antes de enviar (`soloLoPermitido`, enganchado en `before_send`).
  Quedan sólo el tipo de dispositivo, el navegador, el sistema, el dominio
  desde el que llegó y los identificadores anónimos de la carga de página.
- **Clics, pantalla, errores.** Sin captura automática, sin grabación de
  sesión, sin mapas de calor, sin encuestas, sin captura de errores (eso es
  de Sentry), sin métricas de rendimiento.
- **La admin.** No se mide a una cuenta `admin`, ni nada bajo `/admin`, ni
  «Ver como» (la admin mirando la app como otra persona), ni las cuentas
  invitadas de la beta (`components/Analitica.tsx`).
- **A quien pidió que no lo sigan.** Con «Do Not Track» prendido en el
  navegador no se carga ni se manda nada.

### Sin cookies ni almacenamiento: `persistence: "memory"`

PostHog no guarda nada en el dispositivo. El identificador anónimo vive en
la memoria de la pestaña y se pierde al recargar. Así `/privacidad` sigue
diciendo la verdad («no usamos cookies de terceros, ni de seguimiento») y no
hace falta un cartel de consentimiento de cookies.

**Lo que se pierde:** PostHog no puede reconocer a la misma persona entre
dos visitas, ni después de recargar. Los embudos se leen **por cantidad de
eventos** (cuántas `alta_iniciada` contra cuántas `alta_completada` en la
semana), no persona por persona. Para la beta alcanza.

### Servidores en la Unión Europea

Por defecto, `https://eu.i.posthog.com` (se cambia con
`NEXT_PUBLIC_POSTHOG_HOST`). Se elige la UE y no EE.UU. porque la autoridad
argentina trata a los países de la UE como de protección adecuada
(Disposición 60-E/2016; **sin revisión legal propia**, a confirmar si se
pide una), a diferencia de los proveedores que `/privacidad` lista en
Estados Unidos. Igual no viaja ningún dato que identifique a la persona.
PostHog ve la IP al recibir cada pedido; en el
proyecto se activa «descartar la IP del cliente» para que no la guarde
(trámite en `PENDIENTE_OPERATIVO.md`, **antes** de cargar la clave).

### Gasto: plan gratis, sin tarjeta, límite en USD 0

- Cuenta en el plan gratis, **sin cargar tarjeta**, con el límite de gasto
  del proyecto en USD 0. Sin tarjeta no hay de dónde cobrar: pasado el cupo
  gratis del mes, PostHog descarta eventos (a verificar en el panel al
  crear la cuenta, como el resto del inventario del ADR-0030).
- **Tope propio:** `TOPE_EVENTOS` = 200 eventos por carga de página. Un
  bucle en una pantalla no puede quemar el cupo; pasado el tope se deja de
  mandar sin avisar.
- Sin grabación de sesión ni feature flags, que son los productos de
  PostHog con cupo más chico.

### Cómo se prende y cómo se apaga

- **Flag por ausencia.** Sin `NEXT_PUBLIC_POSTHOG_KEY` en la compilación no
  se carga nada: ni el paquete (va con `import()` diferido, después de que
  la página queda ociosa) ni el permiso en la CSP. Hoy está así.
- **Prender:** cargar la variable en las *Build variables* de Cloudflare y
  volver a publicar.
- **Apagar:** borrar la variable y volver a publicar. No hay nada que
  limpiar en los dispositivos.

### CSP

`frontend/next.config.ts` suma el origen de PostHog a `connect-src`, sólo
si hay clave. Ningún `script-src` nuevo: se usa la variante
`module.slim.no-external` del paquete, que no baja código de los servidores
de PostHog (y no trae la grabación ni las encuestas).

## Alternativas descartadas

- **El snippet de PostHog con sus valores por defecto.** Trae cookies,
  captura automática de clics y de textos, y perfiles de persona: contradice
  `/privacidad` y puede capturar datos de un DNI o de un chat.
- **Mandar los eventos desde el backend.** Sabría quién es cada persona y no
  vería las pantallas donde la gente se va sin hacer nada, que es la
  pregunta.
- **`identify` con el id de la cuenta.** Daría embudos por persona, pero
  convierte a PostHog en un lugar más con datos personales (y en un
  proveedor más para el derecho de supresión). Se puede revisar con un ADR
  nuevo si la beta lo pide.
- **`localStorage` en vez de memoria.** Mejora los embudos entre visitas,
  pero es almacenamiento de seguimiento en el dispositivo.

## Consecuencias

**A favor**

- Se ve en qué paso se cae la gente, sin sumar datos personales en un
  tercero.
- Apagarlo es borrar una variable.

**En contra**

- Los embudos son por cantidad de eventos, no por persona.
- Cambia el texto de `/privacidad`, así que cada cuenta vuelve a aceptar los
  términos (versión `2026-12-19-2`).
- Un servicio más en el inventario del ADR-0030, que se mira a mano.
- Si alguien suma un evento con una propiedad nueva, tiene que agregarla a
  `EVENTOS`; si no, se descarta en silencio (a propósito).

## Tests

`frontend/lib/analitica.test.ts` (saneo de la ruta, propiedades fuera de la
lista, filtro antes de enviar, sin clave no carga, excluidas, `/admin`, «Do
Not Track», tope) · `frontend/e2e/analitica.spec.ts` (sin clave no sale
ningún pedido a PostHog; con un build hecho con la clave, sólo sale el envío
de eventos, saneado y sin nada guardado en el navegador) ·
`backend/tests/test_servicios_admin.py` (la fila del catálogo).
