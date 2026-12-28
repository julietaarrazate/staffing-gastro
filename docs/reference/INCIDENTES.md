# Qué hacer si algo se cae

Guía corta para quien lleva el proyecto sin ser técnica/o, con una sesión de Claude al lado. Es
pública: no lleva teléfonos, mails personales ni estrategia. Lo que no está confirmado en el repo
dice «no sé» y se mira en la consola del servicio.

## 1. Cómo darse cuenta

- **Mail del monitor de `/health/db`** (monitor de uptime de Sentry, ver `PENDIENTE_OPERATIVO.md` y
  [`DEPLOY.md`](./DEPLOY.md) → «`/health/db`»). Abrí `https://api.oido.com.ar/health/db`: la
  respuesta dice cuál de las dos cosas pasa.
  - `"database": "unavailable"`: la base no contesta. Un solo aviso justo después de un rato sin uso
    puede ser Neon despertando; si se repite, es real.
  - `"scheduler": "stopped"`: se paró el reloj interno. La app anda, pero no salen recordatorios, no
    se marcan ausencias y no se cierran turnos. Se arregla **reiniciando el servicio** en Render
    («Manual Deploy» → «Restart service»; el nombre exacto se confirma en la consola): al arrancar se
    pone al día solo con lo que quedó pendiente. Después, buscar en Sentry o en los logs «Error en»
    o `scheduler.item_failed` para saber por qué se paró.
- **Mails de aviso de cupo** a las cuentas de `ADMIN_EMAILS`: el backend avisa cuando empieza a
  recortar mails por el tope diario y cuando se agota (ver la bitácora `2026-12-18-tope-diario-de-mails`).
  Los avisos de cupo de Render, Neon, Cloudflare y otros servicios llegan al mail con que se abrió
  cada cuenta; no sé cuáles están activados: revisarlo en cada consola.
- Una persona que escribe diciendo que no puede entrar o que la web no abre.

## 2. Qué mirar primero (en este orden)

1. **Render** (backend, servicio `staffya-backend`): estado del último deploy (¿falló?, ¿está
   «Live»?) y **Logs**.
2. **Neon** (base de datos): si el cómputo está suspendido o se pasó del cupo mensual de cómputo.
   En el plan gratis se suspende solo y despierta con el primer pedido.
3. **Cloudflare**: estado del Worker `oido-frontend` (el frontend) y de la zona (DNS, reglas).
4. **Sentry**: errores nuevos desde la hora en que empezó.

Pedirle a Claude que lea los logs de Render y el estado de Neon ahorra tiempo.

### Errores del navegador cerca de un deploy: ¿versión vieja o bug de verdad?

Sentry muestra a veces errores raros del navegador como `TypeError: (0 , m.f) is not a function`
o `module factory is not available`, todos juntos en pocos minutos. Antes de buscarles un bug:

1. **Mirá el `release` del evento** (desde el 2026-12-20 cada error del navegador lo lleva): es
   el commit del build que tenía abierto esa persona, el mismo que da `/version.json`. Comparalo
   con el commit en producción a esa hora (`git log origin/main` y el deploy de Cloudflare).
2. **Si el `release` es de un commit anterior al que estaba en producción**, el error es de
   una app abierta de antes del deploy: se arregla sola al recargar (`lib/use-recarga-por-error.ts`).
   Desde el 2026-12-20 esos errores ya no se mandan cuando la app sabe que es vieja y se va a
   recargar; si igual llegan, es porque no pudo recargar (ya lo había hecho hace menos de 30 s y
   seguía vieja: mirá si algo sirve código viejo, como una caché).
3. **Si el `release` es el commit en producción y el error es `(0 , x.y) is not a function` o
   `module factory is not available`**, puede ser una copia guardada antes del 2026-12-21, que el
   navegador podía usar 30 días sin preguntar. Pasó el 2026-12-24; desde ese cambio la app pregunta
   siempre (`historial/2026-12-24-copias-viejas-en-el-navegador.md`, `lib/navegacion-al-dia.ts`).
   Si vuelve con un `release` posterior, seguí con el punto 4.
4. **Si el `release` es el commit en producción**, es un bug de esa versión: se investiga como
   cualquier otro. Antes, una comprobación de un minuto: pedí el archivo del primer renglón de la
   traza (`curl -sI https://www.oido.com.ar/_next/static/chunks/<archivo>.js`). Si da 404, ese
   archivo no es del build publicado: el navegador mostró una pantalla guardada de una versión
   anterior. Pasó el 2026-12-20 (`historial/2026-12-21-pantallas-sin-copia-vieja.md`) y desde
   entonces las pantallas salen con `Cache-Control: private, no-cache`
   (`frontend/cloudflare/paginas-al-dia.mjs`); si vuelve a pasar, mirá esa cabecera en
   producción (`curl -sI https://www.oido.com.ar/login | grep -i cache-control`): no tiene que
   decir `stale-while-revalidate`. Sin `release` (eventos anteriores al 2026-12-20) no se puede saber desde
   Sentry; las migas («breadcrumbs») ayudan: una carga de página pocos segundos antes y pedidos
   a `/version.json` sin recarga indican que la versión era la actual.

## 3. Cómo volver atrás

De menos a más drástico:

1. **Render:** en el servicio, pestaña de deploys, «Rollback» al deploy anterior que andaba (el
   nombre exacto del botón se confirma en la consola).
   - **Si el deploy malo cambió la base, igual se puede** desde el 2026-12-23
     ([ADR-0052](../adr/ADR-0052-volver-atras-con-la-base-migrada.md)): la versión anterior arranca
     con la base nueva y no la toca. En los logs queda `[migrar] ALERTA`, que ahí es lo esperado. El
     cambio de la base **no** se deshace: queda y no molesta.
   - **No sirve para volver a un deploy anterior al de ese cambio (2026-12-23)** si después hubo una
     migración: esa imagen todavía exige la última y no arranca (Render deja andando la que estaba).
   - **Después hay que volver a prender el despliegue automático a mano:** Render lo apaga con cada
     Rollback ([su documentación](https://render.com/docs/rollbacks)), y sin eso los próximos merges
     no llegan a producción. Prenderlo recién cuando el arreglo está en `main`.
   - Render guarda pocos deploys para volver: los últimos cinco, y en un servicio gratis vencen a los
     siete días.
2. **Cloudflare:** volver el Worker `oido-frontend` a la versión anterior (en el Worker, el
   historial de versiones/deployments; el nombre exacto del menú se confirma en la consola).
3. **GitHub:** revertir el PR que lo causó (botón «Revert» del PR mergeado; abre un PR nuevo, que
   pasa por el mismo CI y necesita el «sí» de quien lleva la revisión).
   - **Si ese PR traía una migración** (un archivo en `backend/alembic/versions/`), el PR de
     «Revert» la borra: hay que devolver ese archivo antes de mergearlo
     (`git checkout origin/main -- backend/alembic/versions/<archivo>`). Ya está aplicada en la base.
     Si falta, la próxima migración no se aplica y el deploy se frena con `[migrar] ERROR`, que dice
     qué tabla o columna falta.
4. **Neon, último recurso:** restore a un punto anterior. Pasos en [`DEPLOY.md`](./DEPLOY.md) →
   «DB en Neon: backups y restore»; es lo que ese documento nombra como plan de rollback de una
   migración fallida («Riesgos / pendientes», cerca del final). Antes, la copia diaria:
   [`RESPALDO_DIARIO.md`](./RESPALDO_DIARIO.md). Restaurar pierde lo escrito después de ese punto.

## 4. Qué se puede apagar sin deploy

Son variables de entorno del backend en Render (se cambian en la consola; el servicio reinicia).
Sólo las que existen hoy en el repo:

- **Acceso invitado («Explorar sin cuenta»):** `GUEST_ACCESS_PIN` vacío lo apaga (`/auth/guest`
  responde 404).
- **Asistente de IA:** `GEMINI_API_KEY` vacía deja el asistente sin servicio (503). Hay además un
  tope diario propio por función (`GEMINI_DAILY_LIMIT_*`) y 20 consultas por día por cuenta en cada asistente
  (`ASSISTANT_DAILY_LIMIT_PER_ACCOUNT`). Si el modelo principal agota su cupo (429) o lo dan de baja
  (404), pasa solo a la reserva (`GEMINI_FALLBACK_MODELS`); el log de Render dice con qué modelo. **Ojo: en 0 ese tope queda sin
  límite, no apaga.** Para apagar una función sola, ponerle 1; para apagar todo, vaciar la clave.
  Si Gemini deja de servir, hay una alternativa preparada y apagada (Claude, ADR-0045): es paga
  y se prende con `AI_PROVIDER=claude` y `ANTHROPIC_API_KEY`, sólo con el «sí» de Julieta.
- **Cobro con Mercado Pago:** vaciar `MERCADOPAGO_ACCESS_TOKEN` o `MERCADOPAGO_WEBHOOK_SECRET`
  apaga el cobro, **pero también deja de exigir el plan pago: todos los comercios pueden
  publicar gratis** mientras estén vacías. No es un interruptor para usar a la ligera: sólo si
  el cobro mismo es el problema, y sabiendo ese costo.
- **Mails:** los topes `EMAIL_DAILY_LIMIT_URGENTE`, `_IMPORTANTE` y `_RESTO` (en 0 ese nivel no
  tiene tope: no ponerlos en 0 sin pensarlo).
- **Límite de intentos de login/registro:** `RATE_LIMIT_ENABLED` existe, pero apagarlo **abre**
  la puerta; no es una medida de emergencia.

Del lado del frontend no hay interruptores equivalentes que yo haya encontrado: no sé de un flag
para apagar pantallas sin deploy.

## 5. Por qué Render despliega solo y qué lo resguarda

`render.yaml` tiene `autoDeploy: true`: cada merge a `main` despliega. Sería mejor que desplegara
sólo con las pruebas en verde (`autoDeployTrigger: checksPass`), pero **no se cambió a propósito**:
en este repo el CI corre sobre los PR y sobre las ramas `claude/**`, **no** sobre `main` después
del merge (`.github/workflows/ci.yml`, `on:`), así que Render nunca vería un check de ese commit y
**no desplegaría nunca**. El resguardo real es la regla del repo (PR con CI verde y «sí» antes de
mergear) más **proteger `main` en GitHub** (exigir PR y CI verde para mergear): es un trámite de
la dueña de la cuenta, en Settings del repositorio. Si algún día el CI corre sobre `main`, se
puede pasar a `checksPass`.

## 6. Después: qué anotar

Una entrada en `docs/historial/` (formato en su README): qué pasó y desde cuándo, qué se miró,
qué se hizo para volver atrás, cuánto duró y qué queda abierto. Sin datos de personas. Si el
incidente enseñó algo que se va a repetir, un ítem en `docs/STATUS.md` o `docs/TECH_DEBT.md`.

## 7. Una cuenta de administradora en malas manos, o alguien que deja el equipo

Sacar un mail de `ADMIN_EMAILS` **no le saca el panel a nadie**: al arrancar, el servidor sólo
promueve a las cuentas de esa lista, nunca le quita el rol a una que ya lo tiene
(`backend/app/modules/admin/bootstrap.py`). El orden que sí corta el acceso:

1. **Suspender la cuenta, desde el panel.** La otra administradora abre Personas → esa cuenta →
   «Suspender». Es lo más rápido: cierra todas sus sesiones, corta su conexión en vivo y no la
   deja volver a entrar. Una administradora no se puede suspender a sí misma: lo hace la otra.
2. **Sacar su mail de `ADMIN_EMAILS`** (variable del backend en Render; el servicio reinicia).
   Con eso deja de recibir los mails de alerta y se le puede quitar el rol (paso 3): mientras
   figure en la lista, el servidor rechaza quitárselo, porque el reinicio la volvería a promover.
3. **Quitarle el rol.** Todavía no hay botón en el panel. Existe la ruta
   `POST /api/v1/admin/users/{id}/demote` (pide a qué rol vuelve y un motivo, y queda en el
   Registro): se le pide a una sesión, con la cuenta de la otra administradora. No deja quitarse
   el rol a una misma ni dejar el sistema sin otra administradora activa.
4. **Mirar qué hizo.** Panel → Registro (va de lo más nuevo a lo más viejo y no se filtra por
   cuenta: hay que recorrerlo): suspensiones, «Ver como», identidades aprobadas, cuentas hechas
   administradoras. Lo que haya aprobado o cambiado se revisa a mano.
5. **Cambiar lo que esa persona conocía**: contraseñas de Render, Neon, Cloudflare, GitHub y
   del mail de alertas, si las tenía.

Dos cosas más:

- **Los mails de alerta van sólo a las cuentas de `ADMIN_EMAILS`.** Una administradora hecha
  desde el panel («Hacer admin») no los recibe hasta que su mail se suma a esa lista.
- **Si una administradora perdió el celular y los códigos de recuperación**, no es este caso:
  es `backend/scripts/disable_two_factor.py` (lo corre quien tiene acceso a la base).
