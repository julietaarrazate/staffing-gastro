# Pendiente operativo de Julieta (no es trabajo de código)

Movido desde `CLAUDE.md` (2026-10-09). Solo leer si la tarea toca env vars, dominio, deploy o trámites.

## Pendiente de la operadora (Julieta — no es trabajo de código)

### Estado de env vars (verificado con Julieta el 2026-09-08)

> **No queda ninguna env var bloqueante.** Todo lo de más abajo está
> resuelto salvo donde diga lo contrario; los ítems tachados se dejan para que
> nadie los vuelva a pedir.

#### ✅ ~~Conectar `oido.com.ar`~~ — resuelto el 2026-09-08

`oido.com.ar` (redirige con 308 a `www.oido.com.ar`) y `www.oido.com.ar`
están en el proyecto de Vercel, **verificados** (consultado contra la API de
Vercel el 2026-09-28). Google Cloud, `CORS_ORIGINS`, `EMAIL_FROM` y
`FRONTEND_URL=https://oido.com.ar` quedaron cargados ese mismo día (detalle
en `docs/historial/ARCHIVO-2026-07-a-2026-10-03.md`, "Qué sigue", punto 1). Este bloque estuvo en rojo tres
semanas después de resuelto y una sesión le dijo a Julieta que el dominio
"no estaba conectado": si lo ves pendiente en otro lado, es una copia vieja.

Los **íconos** están todos en ámbar (2026-09-23): los PNG y el `favicon.ico`
se regeneran desde los SVG con `node scripts/build-icons.mjs` (en
`frontend/`), y la vista previa al compartir un link ya no es un PNG
commiteado sino `frontend/lib/og-brand.tsx`, generada desde el código (servida como JPEG en `/og/oido.jpg`). **Las
URLs absolutas salen de `frontend/lib/site.ts`** (`www.oido.com.ar`, porque el dominio sin `www` redirige ahí): antes
estaban escritas a mano como `staffya.com.ar`, un dominio que no existe, y
toda vista previa y el sitemap apuntaban ahí.

**Ya configuradas — NO volver a pedirlas:**
- **Vercel (frontend):** `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`,
  `NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET` (sin uso desde 2026-10-15: las
  fotos suben firmadas), `NEXT_PUBLIC_GOOGLE_CLIENT_ID`,
  `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `NEXT_PUBLIC_SENTRY_DSN`.
- **Render (backend):** `CORS_ORIGINS`, `DATABASE_URL`, `GOOGLE_CLIENT_ID`,
  `JWT_SECRET_KEY`, `RESEND_API_KEY`, `SEED_DEMO_DATA`, `SENTRY_DSN`,
  `VAPID_CONTACT_EMAIL`, `VAPID_PRIVATE_KEY`, `VAPID_PUBLIC_KEY`.
- Efecto: **Cloudinary** (foto de perfil + subida de DNI/selfie), **Google
  login**, **push (VAPID)**, **Sentry**, **emails (Resend)** quedan operativos.

**Faltan / a confirmar:**
1. ✅ ~~**`ADMIN_EMAILS`** (Render)~~ — **resuelto** (confirmado por Julieta,
   2026-09-07: su mail ya está cargado y entra a `/admin`). Este ítem estuvo
   marcado en rojo como "el más importante y el que falta" durante semanas
   después de estar resuelto; si lo leés en rojo en algún lado, es una copia
   vieja. La verificación de identidad F1 quedó operativa de punta a punta.
2. ✅ **`SEED_DEMO_DATA` = `false`** (Render y `render.yaml`, 2026-10-22):
   ya hay usuarios reales, así que se apagó y se purgaron las 26 cuentas
   demo de Neon. Ver `docs/historial/2026-10-22-apagar-datos-demo.md`.
3. 🟢 **`MERCADOPAGO_ACCESS_TOKEN`** (Render): sólo para pagos reales; el
   enforcement está apagado, así que **no urge** para la beta.
4. 🟠 **Confirmar** `ENVIRONMENT=production` (Render) y `NEXT_PUBLIC_API_URL`
   (Vercel, apuntando al backend de Render): si la app anda, casi seguro ya
   están; sólo verificar que existan. **Subió de prioridad (2026-08-08,
   TECH_DEBT.md S1):** ahora también controla si la cookie del refresh token
   sale con `Secure`+`SameSite=None` (`settings.is_production`) — sin esta
   var en `"production"`, el navegador descarta la cookie en la request
   cross-site real Vercel→Render, el login sigue andando pero el refresh/
   logout fallan en silencio y todos tendrían que volver a loguearse cada 15
   minutos.
5. ✅ **`CLOUDINARY_API_KEY`/`CLOUDINARY_API_SECRET`** (Render, cargadas
   2026-08-10, C.2(b) auditoría de producto): habilitan la subida de CV
   **firmada** (`POST /uploads/sign-cv`) — evita que cualquiera suba
   archivos a la cuenta de Cloudinary sin pasar por el backend. **Ojo:**
   esto por sí solo NO resuelve "el PDF sube pero no abre" (ver el ítem de
   abajo, corregido tras probarlo en vivo) — hace falta además el toggle
   del dashboard.
5b. 🟠 **`CLOUDINARY_CLOUD_NAME`** (Render, nueva 2026-10-23, ADR-0021): el
   mismo valor que `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` de Vercel. Sin ella el
   panel de Verificación no puede abrir los DNI/selfies/constancias nuevos
   (responde 503), y **tampoco se pueden borrar** los documentos al aprobar
   o rechazar: quedan en la cola y se reintentan, pero no se borran hasta
   que esté cargada. Después de cargarla, correr **una vez** el script de
   los archivos viejos (privatiza los pendientes y **borra** los de claims
   ya decididos), desde una compu con el repo:

   ```bash
   cd backend
   export DATABASE_URL='<connection string DIRECTA de Neon, sin -pooler>'
   export CLOUDINARY_CLOUD_NAME='<cloud name>'
   export CLOUDINARY_API_KEY='<api key>'
   export CLOUDINARY_API_SECRET='<api secret>'
   python -m scripts.privatize_identity_evidence          # mira: no cambia nada
   python -m scripts.privatize_identity_evidence --apply  # privatiza y borra
   python -m scripts.privatize_identity_evidence          # filas, a privado y huérfanos en 0
   ```

   Detalle en
   [`../adr/ADR-0021-documentos-de-identidad-privados.md`](../adr/ADR-0021-documentos-de-identidad-privados.md)
   ("Migración").
5c. ✅ **Documentos y CV ya subidos, a protegidos** (nuevo 2026-11-19, PRI-03
   y su revisión; ADR-0021, «Actualización 2026-11-19: el CV también»).
   Desde ese deploy el DNI, la selfie, la constancia y el CV suben
   `authenticated` (ni el original ni una versión transformada se ven sin
   firma) y se ven con un link que vence. Lo que ya estaba sigue como
   estaba: los CV públicos (quien vio el link lo sigue abriendo), los CV que
   la gente cambió o sacó antes (siguen en Cloudinary), y los documentos
   pendientes `private` (sus versiones transformadas se ven sin firma).
   **En este orden**, desde una compu con el repo y las mismas variables de
   arriba:

   1. Mergear y esperar el deploy de Render (corre la migración `0060`).
      `CLOUDINARY_CLOUD_NAME` tiene que estar cargada (ítem 5b).
   2. Documentos de identidad (pasa los pendientes `private` o públicos a
      `authenticated` y borra los huérfanos):

      ```bash
      cd backend
      python -m scripts.privatize_identity_evidence          # mira: no cambia nada
      python -m scripts.privatize_identity_evidence --apply  # protege y borra
      python -m scripts.privatize_identity_evidence          # filas, a protegido y huérfanos en 0
      ```

   3. CV (pasa a `authenticated` los CV de los perfiles y borra los que nadie
      usa, en `oido/cv/` y sin carpeta):

      ```bash
      python -m scripts.privatize_worker_cvs          # mira: no cambia nada
      python -m scripts.privatize_worker_cvs --apply  # protege y borra
      python -m scripts.privatize_worker_cvs          # perfiles, a protegido y huérfanos en 0
      ```

   El de los documentos, **sin pedidos abiertos**: decidir antes los
   pendientes de `/admin/verificacion` y no aprobar ni rechazar mientras
   corre; al terminar, correrlo otra vez. Una decisión o un reenvío a la vez
   que el script manda a borrar el archivo con el tipo viejo y el
   `authenticated` queda huérfano hasta la segunda pasada (ADR-0021,
   «Actualización 2026-11-19: la decisión es sobre el envío revisado»).

   Primero siempre sin `--apply` y leer la lista. Lo que un script marca con
   `!` (problema: «no parece un CV», «lo usa también una foto», «lo apuntan 2
   perfiles», «otra cuenta», «cambió mientras corría») no lo toca; lo que
   marca con `?` (a revisar a mano: fotos sin carpeta que nada usa, que
   pueden ser CV viejos en imagen, y documentos sin carpeta subidos desde el
   2026-10-16, que no son de la app) tampoco. Hay que mirarlos a mano en
   Cloudinary (Media Library) y decidir. Si un archivo quedó «cambió
   mientras corría», volver a correr el script lo resuelve. Detalle en el
   ADR-0021.

   **Mirado el 2026-12-11 en la base de producción** (sólo conteos, con el
   mismo criterio que usan los scripts): 0 perfiles con un CV sin proteger
   (ningún perfil tiene CV cargado) y 0 documentos de identidad sin proteger
   (hay 2 filas en total). Lo que la base no dice es qué archivos sueltos
   quedaron en Cloudinary (CV cambiados o sacados antes, subidas que nunca
   se guardaron): para eso siguen haciendo falta los dos scripts. Para la
   prueba de abajo hay que subir antes un CV de prueba, porque no hay
   ninguno.

   **Corridos el 2026-12-11**, desde la tarea «Proteger documentos y CV
   viejos» del repositorio privado `oido-respaldos` (no hizo falta una
   compu con el repo: la tarea baja el código de `main` y usa las claves
   guardadas ahí; sin escribir `APLICAR` sólo mira). Documentos: todo en
   cero. CV: ningún perfil por migrar y 2 archivos viejos sin carpeta que
   nadie usaba, borrados; una pasada más confirmó todo en cero. Quedan 7
   «a revisar a mano» que no se tocan: son las imágenes de muestra que
   Cloudinary pone en toda cuenta nueva (`sample`, `cld-sample`…). Si hace
   falta de nuevo, se corre desde ahí.

   **Prueba hecha el 2026-12-11 en producción, aprobada.** Con una cuenta
   de trabajador de prueba se subió un CV en PDF con datos inventados, se
   guardó y se abrió con «Ver tu CV»: se vio. El link traía su vencimiento
   a los 5 minutos; pasados 6, la misma dirección abierta de nuevo sin
   caché dio error de Cloudinary («Stale request - expires_at … has
   passed»). Después se quitó el CV. No se probó un CV en foto ni abrir un
   DNI pendiente como admin: son comprobaciones de que se vean, no de que
   venzan (el vencimiento es el mismo mecanismo para los tres).

   **Prueba obligatoria en producción después del paso 3: PRI-03 no se da
   por cerrado sin ella** (desde la sesión no se pudo abrir Cloudinary).
   Abrir un CV en PDF y uno en foto con «Ver CV» (tienen que verse en el
   navegador) y, como admin, un DNI pendiente. Y copiar el link de «Ver CV»,
   esperar 6 minutos y abrirlo: **tiene que fallar**. Si abre, avisar: el
   arreglo no alcanza y hay que elegir entre el token con vencimiento de
   Cloudinary (plan Advanced, pago) o pasar el archivo por el backend
   (ADR-0021, «Actualización 2026-11-19», paso 5).
6. 🟠 **`GEMINI_API_KEY`** (Render, nueva 2026-08-10, P2 auditoría de
   producto): habilita "Describí el turno" en `/shifts/new` — el comercio
   escribe algo como "necesito un mozo el sábado a la noche, se paga
   45000" y se precargan puesto/horario/pago (nunca publica nada solo, el
   comercio revisa y confirma cada paso). Se saca de
   [aistudio.google.com](https://aistudio.google.com) → "Get API key"
   (cuenta de Google, plan free — alcanza para la beta: 500 requests/día con
   `gemini-3.5-flash-lite` y reserva de 20/día en `gemini-3.6-flash` y
   `gemini-3-flash`, verificado el 2026-12-19; ver ADR-0030; el default
   está fijado en `core/config.py`
   — `gemini-2.5-flash` dejó de estar disponible para cuentas nuevas, ver
   `docs/historial/ARCHIVO-…` 2026-08-11; **no** se usa el alias `-latest` a
   propósito, Google documenta que puede hot-swapear a un preview/
   experimental sin deploy propio). Sin esta var, `POST /shifts/parse-text`
   responde 503 (flag por ausencia) y el botón "Completar" muestra un
   error claro en vez de fallar en silencio.
   **Alternativa preparada y apagada (ADR-0045):** si Gemini deja de servir,
   los mismos cuatro usos pueden pasar a Claude. Es pago, así que sólo con
   el «sí» de Julieta: (1) crear la cuenta en la consola de Anthropic y
   ponerle un tope de gasto mensual; (2) cargar en Render `ANTHROPIC_API_KEY`
   y `AI_PROVIDER=claude` (opcional `ANTHROPIC_MODEL`, por defecto
   `claude-opus-5-5`; `claude-haiku-5-5` es la opción barata); (3) correr
   `backend/scripts/eval_asistente.py` y comparar. Para volver:
   `AI_PROVIDER=gemini` (cualquier valor que no sea `claude` deja Gemini).
   Antes de prenderlo falta además que la pantalla «Servicios» y el aviso de
   cupo digan que el proveedor es Claude y que cobra: hoy siguen rotulando
   «Gemini» y «Gratis» aunque el conteo de pedidos sí es correcto.

> ✅ **`GUEST_ACCESS_PIN`** (Render, cargada por Julieta el 2026-10-10): el PIN
> del acceso invitado ("Explorar sin cuenta"). Hasta esa fecha era una
> constante en el código, pero el repo es público y con ese PIN cualquiera
> entraba como comercio al mapa de trabajadores. **Sin esta var el acceso
> invitado está apagado** (`POST /auth/guest` responde 404 y, desde el
> 2026-11-19, el ingreso ni muestra el recuadro «Explorar sin cuenta»). **Al
> abrir la beta se vacía** (decisión 5, lista de salida en
> `docs/planning/BETA_TABLERO.md`). Usar un PIN nuevo de
> 8 o más **dígitos**, sin letras: el campo del login abre el teclado
> numérico (`inputMode="numeric"`) y en el celular no se pueden tipear
> letras. El viejo quedó en la historia de git y no sirve.
> Para cambiarlo alcanza con editar la var (Render redeploya solo).

**Otros pendientes operativos (no env vars):**
- 🟠 **Pasar Render al plan Starter ($7/mes, siempre prendido)** — decidido
  por Julieta el 2026-10-13, para hacerlo **antes de tener usuarios reales**.
  Por qué: en el plan free el servidor se duerme a los 15 minutos sin tráfico.
  Quien entra después espera 30 a 60 s, y mientras duerme **no corre el
  scheduler** (`shift/application/scheduler.py`): no salen los recordatorios
  de llegada, no se amplía la búsqueda de un turno sin cubrir, no se marcan
  ausencias y no salen el recordatorio de cerrar un turno ni su cierre
  automático (decisión 24: salen en la pasada siguiente, tarde). El backend ya está preparado para que Neon siga en el plan free
  con Render siempre prendido (#429, cierra la conexión ociosa a los 2
  minutos; detalle en `docs/historial/2026-10-13-neon-dormir.md`).
  Pasos: Render → el servicio del backend → Settings → Instance Type →
  **Starter** → guardar (redeploya solo, no hay que tocar env vars).
  Después: durante la primera semana mirar en Neon → Monitoring el consumo de
  cómputo (CU-h). El plan free da 100 CU-h por mes; con el arreglo, la base se
  duerme cuando nadie usa la app. Si en un mes pasa de ~70 CU-h, es momento de
  pasar Neon al plan pago por uso. Estimación (no medida): eso pasa cuando hay
  alguien usando la app unas 13 horas por día, del orden de 80 a 150 personas
  activas por día. Render Starter (512 MB) alcanza para cientos de personas
  usándola a la vez.
- ✅ **Dominio propio `oido.com.ar`** (comprado en NIC.ar, 2026-09-02,
  conectado el 2026-09-08; ver arriba).
  El **dominio de envío propio en Resend ya está**: verificado contra su API
  el 2026-09-09 — `oido.com.ar` en estado `verified` (región `sa-east-1`) y
  los mails salen de `Oído <hola@oido.com.ar>`, no del sandbox `resend.dev`.
  Si leés en algún lado que falta confirmarlo, es una copia vieja.
  Opcional y sin bloquear nada: dominio propio para el backend
  (`api.oido.com.ar` en vez de `staffya-backend.onrender.com`).
- ✅ ~~**Expediente de registro de obra ante la DNDA**~~ — **presentado por
  Julieta el 2026-09-23** (arancel, tasa y constancia de CUIL ya cargados en
  el trámite). Versión depositada: commit `e1c44b6`, marcada con la etiqueta
  `dnda-oido-2026-v1` (release de GitHub creado por ella). El ZIP entregado
  tiene el código fuente, el frontend compilado y 9 PDFs (los 8 documentos +
  capturas de pantalla). Lo que queda es esperar la respuesta de la DNDA. La
  rama `registro-obra-software-dnda` (PR #310) **sigue en draft y no se
  mergea**: es el registro del expediente y lleva el DNI de Julieta. Si la
  DNDA pide algo, partir de `REGISTRO_OBRA_SOFTWARE/DNDA_VERSION_REGISTRADA.md`
  en esa rama; la obra se describe siempre como de **autoría exclusiva de
  Julieta**, y el expediente no nombra otras apps.
- **Ensayo de restore de Neon**: confirmar que el backup/restore funciona de
  verdad antes de depender de él con usuarios reales.
- Confirmar en el dashboard de Render que el deploy quedó verde contra Neon
  (incluida la migración `0025` de identidad).
- **WhatsApp Business API** (feature de enganche): requiere cuenta/API de
  Julieta — distinto del botón "Compartir por WhatsApp" (`wa.me`, #77).
- Subir fotos reales al seed (R2.5): requiere la cuenta Cloudinary del proyecto.
- El preset de Cloudinary debe ser **unsigned** (Settings → Upload → Upload
  presets → Signing mode: Unsigned); las `NEXT_PUBLIC_*` se **hornean en el
  build** → marcar en *Production* y **redeployar sin caché**.
- ~~**Activar entrega de PDF/ZIP en Cloudinary**~~ (Settings → Security →
  "Allow delivery of PDF and ZIP files"): **resuelto — toggle activado por
  Julieta y confirmado en vivo el 2026-08-10.** Corrección importante sobre
  el diagnóstico anterior (que quedó escrito acá mismo y era incompleto): la
  subida **firmada** de CV (`POST /uploads/sign-cv`, C.2(b) auditoría de
  producto) **no** resuelve este bug por sí sola — el bloqueo de entrega de
  PDF/ZIP de Cloudinary es una restricción de **toda la cuenta**, no
  depende de si la subida fue firmada o no. Se probó en vivo: un CV recién
  subido con firma seguía dando `ERR_INVALID_RESPONSE` hasta activar este
  toggle del dashboard; con el toggle activado, abre sin volver a subirlo.
  La subida firmada sigue teniendo valor (evita que cualquiera suba
  archivos a la cuenta sin pasar por el backend), pero el toggle es lo que
  de verdad destraba la entrega de PDF — no un fallback, es **el** fix.


### 🟠 Cobro mensual con Mercado Pago (ADR-0022) — pendiente de Julieta

El código está listo y **apagado**: sin las dos credenciales de abajo, los
planes se cambian sin pagar, como en la beta. Para prenderlo:

**En Mercado Pago** (con la cuenta de Mercado Pago de Oído):

1. Entrar a <https://www.mercadopago.com.ar/developers/panel/app> → **Crear
   aplicación**. Nombre: **Oído**. Tipo de solución: **Pagos online**, producto
   **Checkout Pro**. Sin plataforma de e-commerce.
2. En la aplicación → **Credenciales de producción** → completar los datos
   del negocio que pida (rubro, sitio `https://www.oido.com.ar`) y activarlas.
   Copiar el **Access Token** de producción (empieza con `APP_USR-`). No
   usar el de prueba (`TEST-`).
3. En la aplicación → **Webhooks** → **Configurar notificaciones** → Modo
   **productivo**:
   - URL: `https://api.oido.com.ar/api/v1/subscription/webhooks/mercadopago`
   - Eventos: tildar sólo **Pagos**.
   - Guardar y copiar la **clave secreta** que muestra esa pantalla.
4. En esa misma pantalla, **Simular** una notificación: tiene que responder
   200 (si responde 401, la clave secreta cargada en Render no es la misma;
   si no llega, revisar que Cloudflare no la esté frenando).
5. Revisar en **Tu negocio → Costos** la comisión vigente de Checkout Pro
   con dinero en cuenta y débito (el ADR-0022 anota 0,8 % + IVA para QR con
   dinero en cuenta al 2026-10-23, a verificar).

**En Render** (servicio del backend → Environment), cargar y guardar
(redeploya solo):

- `MERCADOPAGO_ACCESS_TOKEN` = el Access Token de producción del paso 2.
- `MERCADOPAGO_WEBHOOK_SECRET` = la clave secreta del paso 3.
- Recién cuando quieras que **publicar exija haber pagado**:
  `SUBSCRIPTIONS_ENFORCED=true`. Con las credenciales cargadas y esto en
  `false`, se puede pagar pero nadie queda bloqueado (sirve para probar con
  un comercio propio primero).

**Prueba recomendada antes de exigirlo:** con un comercio propio, elegir
Inicial en `/subscription`, pagar con dinero en cuenta, volver a la app y ver
"Pagado hasta el …"; después "Arrepentirme" y confirmar que llega la
devolución.

### 🔴 Verificación en dos pasos del admin (ADR-0023) — pendiente de Julieta

Desde este cambio, la cuenta admin necesita un código de una app
autenticadora además de la contraseña (o de Google). Trabajadores y comercios
no cambian. **Hay que hacerlo en este orden:**

**1. Antes del merge — generar y cargar la clave de cifrado.** Es la clave
que cifra en la base el secreto de tu app autenticadora. En una terminal
(Mac o Linux):

```bash
openssl rand -base64 32 | tr '+/' '-_'
```

(o, con Python y `cryptography`:
`python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`).
Sale un texto de 44 caracteres que termina en `=`. En Render → servicio del
backend → **Environment** → agregar `TWO_FACTOR_ENCRYPTION_KEY` con ese
valor y guardar. **Guardala también en tu gestor de contraseñas**: si se
pierde, los secretos guardados dejan de servir y hay que volver a activar la
verificación (paso 4). Sin la clave, el panel de admin queda cerrado (no se
rompe nada más).

**2. Instalar una app autenticadora** en el celular: Google Authenticator,
Microsoft Authenticator o 1Password.

**3. Después del deploy — activarla (una sola vez).** Entrá a
`https://www.oido.com.ar/login` con tu email y contraseña como siempre. El
panel te lleva solo a **Administración → Seguridad**:

- **Activar la verificación** → escaneá el QR con la app (o cargá la clave
  a mano) → escribí el código de 6 dígitos → **Activar**.
- Te muestra **10 códigos de recuperación, una sola vez**: **Descargar** (o
  Copiar) y guardalos fuera del celular (gestor de contraseñas). Cada uno te
  deja entrar una vez si no tenés el celular.
- Al activarla se cierran tus otras sesiones (otros dispositivos): ahí
  volvés a entrar con contraseña + código.

Hacelo apenas se deploya: hasta que la actives, quien tuviera tu contraseña
podría activarla con su propio celular.

**Desde entonces:** cada ingreso pide el código de la app (también con
Google). Si perdés el celular, en el paso del código tocá **"No tengo el
celular: usar un código de recuperación"**, y después en **Seguridad →
Cambiar de celular** configurá el nuevo. Con pocos códigos de recuperación,
**Seguridad → Generar códigos nuevos**.

**4. Plan B (perdiste el celular y los códigos):** con la `DATABASE_URL` de
Neon, desde `backend/`:

```bash
DATABASE_URL='<la de Neon, directa>' python -m scripts.disable_two_factor --email <tu email>          # sólo mira
DATABASE_URL='<la de Neon, directa>' python -m scripts.disable_two_factor --email <tu email> --apply  # la apaga
```

Apaga la verificación y cierra tus sesiones; al entrar con la contraseña te
pide activarla de nuevo.

**Rotar la clave** (si se filtró): generar una nueva y cargar
`TWO_FACTOR_ENCRYPTION_KEY=<nueva>,<vieja>` (la nueva primero). Activar de
nuevo desde Seguridad → Cambiar de celular guarda el secreto con la nueva;
después se puede sacar la vieja.

### 🟢 Capacidad del alta (ADR-0040) — hecho el 2026-12-17; queda el trámite del 31/12

Nada de esto es código. Los tres puntos quedaron hechos el 2026-12-17
(Abril). Quedan abiertos la prueba del mail del monitor con una caída real
(punto 2) y el trámite del 2026-12-31 (punto 4).

1. ✅ **Valores del tope en Render mientras el plan sea Free** (cargados el
   2026-12-17, antes del merge, con el ok de Abril). En el servicio
   del backend, Environment: `PASSWORD_HASH_QUEUE=2` y
   `PASSWORD_HASH_LOGIN_RESERVE=1`. Al pasar a Starter se borran las dos (los
   valores por defecto son los de Starter). Tabla completa en
   [DEPLOY.md](./DEPLOY.md).
2. ✅ **Monitor de la base** (hecho el 2026-12-17). Monitor de uptime en
   Sentry, proyecto `staffya-backend`, «Oído · base de datos (/health/db)»:
   `GET https://api.oido.com.ar/health/db` cada 30 minutos, marca caída al
   segundo fallo seguido, tiempo máximo 20 s; el primer chequeo dio 200.
   Tiene conectada la alerta «Oído · aviso si la base no responde», que manda
   mail al caer y al recuperarse. El mail llega **sólo a la cuenta dueña de
   la organización de Sentry** (el plan gratis admite un usuario). Es el
   único monitor de uptime que incluye el plan gratis
   ([ADR-0030](../adr/ADR-0030-cupo-gratis-y-topes-de-gasto.md)).
   **No se probó** la llegada del mail con una caída real. Si con la base
   dormida `/health/db` tarda más de 5 s, subir `HEALTH_DB_TIMEOUT_SECONDS`.
   **Medido el 2026-12-17:** después de 7 minutos sin pedidos, contestó 200
   en 1,1 s (despierta, 0,6 s): el tope de 5 s alcanza y se deja como está.
   Un pedido dio 503 a los 5,4 s, pero fue durante un deploy del backend;
   como el monitor avisa recién al segundo fallo seguido (30 minutos entre
   chequeos), un deploy no dispara la alarma. **Si llega un mail de caída:**
   entrar a la app; si anda, es falsa alarma y ahí sí poner
   `HEALTH_DB_TIMEOUT_SECONDS=15` en Render (queda debajo de los 20 s del
   monitor). El monitor se queda en 30 minutos: cada chequeo despierta a
   Neon, y más seguido la tendría despierta más horas
   ([ADR-0040](../adr/ADR-0040-alta-con-sesion-y-tope-de-hashes.md)).
3. ✅ **Regla de Cloudflare** (hecho el 2026-12-17). La regla existente
   «Login y registro» (paso 6 del runbook de Cloudflare en
   [DEPLOY.md](./DEPLOY.md)) ahora incluye `/api/v1/auth/reset-password`; lo
   demás quedó igual: por IP, 5 pedidos cada 10 s, bloqueo de 10 s. Cubre el
   alta y el ingreso, y queda por encima del límite del backend (5 altas por
   minuto por IP), que no cambió. El plan Free da una sola regla: no se puede
   sumar otra sólo para el alta. Se prueba desde una sola IP (el navegador de
   casa, datos del celular para IPv6).
4. **Trámite del 2026-12-31: Render pasa a Starter** (lo hace Abril;
   acordado con ella el 2026-12-17). En orden:
   1. Cargar la tarjeta y poner enseguida en **USD 0** el «spend limit» de
      compilaciones.
   2. **En el mismo paso**, pasar `staffya-backend` a Starter y borrar
      `PASSWORD_HASH_QUEUE` y `PASSWORD_HASH_LOGIN_RESERVE` (los valores por
      defecto son los de Starter). Juntos provocan **un solo reinicio**.
   3. Un PR chico que cambie `plan: free` en `render.yaml`: el servicio lo
      maneja el Blueprint y una sincronización puede devolverlo al plan
      gratis.
   4. Comprobar que `https://api.oido.com.ar/health` y `/health/db` den 200.
   5. Desde enero, **mirar el ancho de banda una vez por mes** en el panel de
      Render: es el único extra sin tope (5 GB incluidos, USD 0,15 por GB de
      más). Con una beta chica no debería acercarse.

   **Lo que no cambia con Starter:** `HEALTH_DB_TIMEOUT_SECONDS` sigue en 5 y
   el monitor de la base sigue cada 30 minutos, porque lo que se duerme es
   Neon (plan gratis), no Render. Lo que sí mejora: el backend ya no se
   duerme y se termina el riesgo de las 750 horas gratis del workspace. El
   monitor de UptimeRobot sobre `staffya-backend.onrender.com/health`, que
   hoy lo mantiene despierto, deja de hacer falta para eso, pero se deja
   como aviso de caída (es gratis). Qué más puede cobrar Render con tarjeta,
   en el [ADR-0030](../adr/ADR-0030-cupo-gratis-y-topes-de-gasto.md) (notas
   de Render).

**GitGuardian (2026-12-17):** quedaron 0 incidentes abiertos del repo. Todos
eran valores de prueba y se marcaron como falsos positivos.

### ✅ Search Console y Bing Webmaster Tools — hecho (2026-12-18)

Pedido: Abril, al cerrar el #865; lo terminó Julieta con Claude in Chrome después del #884
([historial](../historial/2026-12-18-search-console-bing-y-bios.md)).

1. **Search Console:** el mapa del sitio figura «Correcto» (enviado el 2026-12-17). Se pidió
   la indexación de la home, `/para-trabajar`, `/puestos/mozo` y `/puestos/bartender`;
   `/puestos/cocinero` ya estaba indexada. La cuota diaria de solicitudes es chica: no gastarla
   en páginas que ya figuran indexadas.
2. **Bing Webmaster Tools:** `oido.com.ar` importado desde Search Console, a nivel dominio
   (cubre el `www`). Mapa del sitio enviado: «Success», 29 URLs. ChatGPT y Copilot buscan con
   Bing.
3. **Qué es normal en «Páginas no indexadas»** (revisado contra producción el 2026-12-15, ver
   [historial](../historial/2026-12-15-seo-geo-paginas-publicas.md)): «Página con redirección»
   (`oido.com.ar` sin `www`, `http`, barra final), «Página alternativa con etiqueta canónica
   adecuada» (`/register?rol=…`, `/login?next=…`, `/?utm_…`), «Bloqueada por robots.txt» (las
   pantallas con sesión y `/recuperar`), 404 (turnos que ya cerraron), archivos de fuentes y
   el favicon. Si aparece otra cosa, o una de las 31 del mapa del sitio como no indexada
   después de unas semanas, abrir una sesión con las direcciones de ejemplo.
4. **El ícono viejo en los resultados** se actualiza solo cuando Google vuelve a leer la
   portada (días o semanas); pedir la indexación de la portada lo acelera.

**Opcionales, sin apuro:** mirar en Cloudflare (Security → Bots) que el bloqueo de bots de
IA esté apagado, para que ChatGPT, Perplexity y Claude puedan leer el sitio; DMARC está en
`p=none` sin dirección de reportes (se cambia en el DNS de Cloudflare); `api.oido.com.ar/`
responde 404 y Google la tiene anotada, es inofensivo; verificar el Perfil de Empresa de
Google para que Oído aparezca en Maps.

### 🟠 PostHog: medición de uso y grabación (ADR-0044) — pendiente de Julieta

Pedido: Julieta (2026-12-19). El panel de PostHog y las variables de Cloudflare ya están (pasos 1 a 7); **se prende al mergear el PR #907**, con el build de producción
([ADR-0044](../adr/ADR-0044-posthog-medicion-y-grabacion.md)). Los pasos 2 a 6 se hicieron
con el pedido 10 de [`PEDIDOS_CLAUDE_EN_CHROME.md`](./PEDIDOS_CLAUDE_EN_CHROME.md). En
este orden:

1. ✅ **Cuenta creada en la nube de la UE** (`eu.posthog.com`; la región no se puede cambiar
   después).
2. ✅ **Sin tarjeta, plan gratis** (2026-12-19). En ese plan los límites de gasto no se
   editan: cada producto se corta solo en su tope gratis. Falta anotar en la fila de PostHog
   del [ADR-0030](../adr/ADR-0030-cupo-gratis-y-topes-de-gasto.md) el cupo de eventos y de
   grabaciones que muestra el panel.
3. ✅ **Grabación de sesiones prendida** (2026-12-19): inputs enmascarados, 100 % de las
   sesiones, duración mínima de 2 s, consola y red activadas, cabeceras y cuerpos apagados.
   Retención de 30 días (la del plan gratis).
4. ✅ **Captura automática y mapas de calor prendidos** (2026-12-19).
5. ✅ **«Discard client IP data» activado.**
6. ✅ **Dominio autorizado:** sólo `https://oido.com.ar` (PostHog no acepta comodines, así que
   las vistas previas de `*.workers.dev` no se cargaron; tampoco hace falta: el código no
   mide fuera de producción). Encuestas y captura de errores apagadas; sin feature flags,
   experimentos ni data warehouse.
7. ✅ **`NEXT_PUBLIC_POSTHOG_KEY` y `NEXT_PUBLIC_POSTHOG_HOST` cargadas** en Cloudflare →
   Worker `oido-frontend` → Settings → Build → *Build variables* (2026-12-19). **Son
   variables de compilación:** recién valen cuando corre el próximo build de producción, o
   sea, al mergear el PR #907. La clave no va en el repositorio.
8. **Comprobar:** entrar a `oido.com.ar` con una cuenta de prueba (no la admin: a la admin no
   se la mide), pasar por dos o tres pantallas tocando cosas, y mirar en PostHog → Activity
   que lleguen `$pageview` y `$autocapture` con `rol`, y en Session replay la grabación, con
   los campos tapados y el chat y la verificación en blanco. La persona figura con el id
   interno de su cuenta, sin mail ni nombre.
9. **Aviso de cupo:** en Billing, prender el aviso por mail de uso si el panel lo ofrece
   (regla del ADR-0030: todo servicio avisa antes del tope).

**Para grabar menos sesiones** (cuando entre más gente): cargar
`NEXT_PUBLIC_POSTHOG_RECORDING_SAMPLE` con un número de 0 a 1 (por ejemplo `0.25`, una de
cada cuatro) y volver a publicar.

**Sólo mide en producción.** Las vistas previas de cada PR se compilan con la misma clave,
pero el código mira el dominio: fuera de `oido.com.ar` y `www.oido.com.ar` no carga ni manda
nada. Si alguna vez hiciera falta medir en otro dominio, se suma en
`NEXT_PUBLIC_POSTHOG_HOSTS` (lista separada por comas, sin puerto) y, en el panel de PostHog,
en los dominios autorizados.

**Antes de abrir la beta a gente fuera del grupo de prueba:** `/privacidad` tiene que
describir esto y subir la versión de los términos, y la inscripción en la AAIP tiene que
declararlo (condición del ADR-0044). Hoy el texto legal no lo describe.

**Para apagarlo:** borrar `NEXT_PUBLIC_POSTHOG_KEY` (paso 7) y volver a publicar.

Los nombres de los menús pueden haber cambiado; lo que importa es lo que queda prendido y
apagado.

### 🟡 Mails de los recordatorios de verificación (ADR-0065) — apagados

`VERIFICATION_REMINDER_EMAILS_ENABLED` (Render, servicio de la API) está **apagado por
defecto**: el recordatorio de la constancia y el botón «Recordarle» dejan sólo el aviso en la
app. **Los mails se prenden cuando `/privacidad` los nombre** (texto legal: lo deciden Abril y
Julieta). Para prenderlos: poner la variable en `true` y reiniciar el servicio.

## Convenciones de producto/diseño

- Todo en **español**, incluido el texto de cara al usuario.
- Identidad **Design System v5.0** (#345, 2026-09-22): lienzo **off-white
  cálido** `#FBFAF6` / relleno recesado `#F3EFE6`, tarjetas blancas, tinta
  `#111111`, acento **ámbar** `#D97706` (texto sobre claro `#B45309`) y **verde
  bosque** `#1B3A31` como superficie destacada (pago, "Recomendado", "Turnos
  activos"). Tipografía **Fraunces** (títulos de pantalla y de contenido) +
  **Inter** (texto y encabezados de sección) + **DM Mono** (eyebrows y datos).
  Iconografía **Lucide**, sensación de app nativa. Un solo acento ámbar por
  pantalla. Todos los fondos pasan por tokens de `globals.css` (no hay grises
  hardcodeados). **Fuente de verdad: `docs/design-system/color-system.md` y
  `typography.md`**; `docs/design/COLOR_SYSTEM.md` es el registro histórico. El
  isotipo es la **mano ahuecada sobre la oreja**, SVG vectorial final del
  diseñador (ver `frontend/components/Logo.tsx`).
- **Adentro de una tarjeta negra la proporción se invierte.** La regla del "un
  solo acento" se mide sobre el lienzo, que es el 95% de la app; en un
  módulo `bg-night` el contenido va con color (ícono en chip ámbar, moneda
  ámbar, dato en blanco, dato secundario en crema `#F1E7A0`) porque una tarjeta
  negra llena de blancos y grises se apaga. Receta y contrastes medidos:
  `docs/design/COLOR_SYSTEM.md` §3.2.


## Avisos de cupo: lo que se configura a mano

Regla (ADR-0030, 2026-12-18): todo servicio avisa antes de llegar a su tope. El
backend ya avisa por mail a `ADMIN_EMAILS` por los mails, Gemini, Cloudinary y
el espacio de Neon. Esto otro se hace una vez, en el panel de cada servicio:

1. **Neon, horas de cómputo.** En Neon: Account settings → API keys → crear
   una clave. En Render: servicio `staffya-backend` → Environment → cargar
   `NEON_API_KEY` con esa clave. Sin ella el backend no puede leer las horas
   del mes y sólo avisa por el espacio. Es lo más importante de esta lista: si
   las horas se agotan, la base se suspende hasta el mes siguiente.
2. **Cloudflare (el único que cobra el excedente).** En el panel: Notifications
   → Add → «Usage Based Billing», con un monto bajo (por ejemplo USD 1 por
   encima del plan) y el mail de la admin. Si el panel ofrece un aviso de uso
   de Workers por cantidad de pedidos, sumarlo también.
3. **GitHub Actions.** Settings de la cuenta → Billing and licensing → Budgets
   and alerts: el presupuesto de Actions ya está en USD 0 con bloqueo; tildar
   los avisos por mail al 75 % y al 90 % de los minutos incluidos.
4. **Sentry.** Settings → Subscription → Notifications: confirmar que el aviso
   por mail de cupo de errores esté prendido. El presupuesto pay-as-you-go
   sigue en USD 0.
5. **Render.** Hasta el 2026-12-31 (plan Free): mirar una vez por semana en
   Billing las horas gratis usadas del mes. Con Starter el precio es fijo.

Los nombres de los menús pueden haber cambiado; lo que importa es que cada
panel quede con un aviso por mail antes del tope.
