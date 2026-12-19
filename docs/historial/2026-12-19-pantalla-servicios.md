# Pantalla «Servicios» del panel de admin: uso, cupo y vencimientos (#906)

**Pedido:** Julieta (2026-12-19). Primer punto de lo que falta para la beta:
ver en el panel cuánto lleva usado cada servicio, con semáforo, cargar a mano
las fechas de vencimiento y recibir un mail 30 y 7 días antes. De paso,
corregir el ADR-0030: Cloudflare es pago.

**Qué cambió:** el panel de admin tiene una pantalla nueva, «Servicios»
(`/admin/servicios`), con tres bloques.

- **Uso y cupo.** Neon (espacio y horas de cómputo), los mails de hoy, Gemini
  y Cloudinary, cada uno con su barra, su porcentaje y una pastilla que dice
  «Bien», «Cerca del tope» o «Al límite» (amarillo desde el 80 % y rojo desde
  el 95 %, los mismos cortes de los mails de cupo). Si un servicio se mide
  pero ahora no se pudo leer, dice «Sin dato»: no se pinta de verde.
- **Se miran a mano.** Render, Cloudflare, Sentry y GitHub Actions, con su
  plan, qué mirar y el link a su panel.
- **Vencimientos.** Lista cargada a mano (servicio, qué vence, fecha, nota),
  ordenada por la fecha más cercana, con «Vence en N días» en rojo desde los
  7 días y en amarillo desde los 30. Se cargan, corrigen y borran desde un
  diálogo; cada cambio queda en «Registro».
- **Mail de vencimientos.** Todos los días a las 9, un solo mail a la admin
  con lo que entró en la ventana de 30 días o en la de 7. Cada vencimiento
  avisa una vez por ventana; si se le cambia la fecha, vuelve a avisar. Algo
  cargado con menos de 7 días recibe sólo el de 7. Lo ya vencido no manda
  mail: queda en rojo en la pantalla.

En el código: reglas y catálogo en `backend/app/modules/admin/domain/servicios.py`
(el módulo `admin` no tenía capa de dominio); caso de uso y puertos en
`application/servicios.py`; tabla `service_expirations` (migración 0074) y su
repositorio en `infrastructure/expirations.py`; el mail en
`infrastructure/expiration_notice.py`, registrado en `app/main.py` como
chequeo del planificador; rutas `GET /admin/servicios` y
`POST/PUT/DELETE /admin/servicios/vencimientos`. El uso sale de los lectores
de `notification/infrastructure/quota_watch.py`, con dos agregados para el
panel: `leer_mails` y `lecturas_para_panel` (lo que sale a la red se guarda 10
minutos; Gemini sin llamadas en el día se muestra en 0). Frontend:
`frontend/app/admin/servicios/page.tsx`, `lib/servicios.ts`,
`components/admin/SemaforoServicio.tsx`, la entrada «Servicios» del menú y los
tres textos nuevos de «Registro».

**ADR-0030 corregido:** el contexto contaba a Cloudflare entre los servicios
gratis y decía que la única excepción paga era Render. La tabla ya lo tenía
como Workers Paid. Ahora el contexto y la decisión 1 dicen lo mismo que la
tabla, y el ADR suma la pantalla y los vencimientos.

**Por qué así:**

- Los vencimientos van a mano porque ningún proveedor los informa de una
  forma que se pueda leer, y varios (el dominio, una marca) no son de un
  servicio con API.
- La marca de «ya avisé» usa la tabla `daily_notices` que ya existía, con la
  fecha de vencimiento como día: no hizo falta otra tabla y cambiar la fecha
  reinicia el aviso solo.
- El plan de cada servicio está escrito en el catálogo del código y no en la
  base: son ocho filas que cambian un par de veces por año y ya viven en el
  ADR-0030. Queda anotado en el ADR que se cambian juntos.
- Los servicios «a mano» no tienen semáforo: mostrar verde sin haber medido
  sería mentir.

**Lo que encontró la revisión (otro agente) y se arregló antes del merge:**
si el mail de vencimientos no le salía a nadie (proveedor caído o cupo de
mails agotado), el aviso quedaba marcado como dado y no se reintentaba: ahora
la marca se saca y se reintenta en una hora. Y una lectura de uso que fallaba
quedaba guardada 10 minutos como «Sin dato»: ahora se vuelve a probar al
minuto.

**Queda abierto:**

- Un vencimiento cargado después de las 9 recibe su mail al día siguiente
  (el chequeo corre una vez por día). En la pantalla se ve en el momento.

- Cuando Render pase a Starter (2026-12-31), el PR que cambia `render.yaml`
  cambia también su fila del catálogo.
- Las horas de cómputo de Neon siguen sin leerse hasta que `NEON_API_KEY` y
  `NEON_PROJECT_ID` estén cargadas en Render: mientras tanto Neon muestra
  sólo el espacio.
- Los mails muestran el día contra el tope propio; el cupo mensual de Resend
  (3.000) no se mide.
