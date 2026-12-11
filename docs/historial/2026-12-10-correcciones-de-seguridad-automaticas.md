# Correcciones de seguridad automáticas prendidas

**Pedido:** Julieta quiere enterarse y tener el arreglo a mano cada vez que
sale una vulnerabilidad en una dependencia.

**Qué cambió:** en GitHub, `Settings → Advanced Security` del repositorio,
quedó prendido «Dependabot security updates» (2026-12-10, cambio de panel
hecho por Julieta). Siguen apagados «Grouped security updates», «Malware
alerts» y «Private vulnerability reporting».
[`planning/BETA_TABLERO.md`](../planning/BETA_TABLERO.md) lo refleja, y marca
la medición de visitas como publicada (#814).

**Por qué así:** las alertas solas avisan; con esto cada alerta que tiene
parche llega como PR listo para revisar. No se fusiona solo: sigue haciendo
falta el «sí» de Julieta.

**Cómo se probó:** no se puede leer ese ajuste por la API desde la sesión;
queda anotado según la confirmación del panel («Repository settings saved»).

**Queda abierto:** Dependabot abrió 10 PR de versiones (#804 a #813) al
cambiar su configuración. Los 5 del backend están en verde; a los 5 del
frontend les falla E2E, abiertos antes del arreglo de la prueba de «Pagado
hasta» (#814): hay que actualizarlos contra `main` y revisarlos uno por uno.

## También el 10/12: avisos de caída y dominio de la API

- UptimeRobot vigilaba sólo `staffya-backend.onrender.com/health`. Se
  sumaron dos monitores (`api.oido.com.ar/health` y `www.oido.com.ar`), los
  dos en verde tras el primer chequeo. Antes se comprobó que ambas
  direcciones responden 200 a `HEAD`, que es lo que usa UptimeRobot.
- Dominio de la API en Render («Waiting for DNS»): el registro es el
  correcto; lo que impide verificar es el proxy de Cloudflare. Queda en el
  tablero como recomendación de no tocarlo antes de abrir.
- Medición de visitas: Web Analytics ya estaba prendida en Cloudflare desde
  hacía dos meses, con inserción automática y 0 visitas. La causa era la CSP,
  que no dejaba cargar el script. Después del #814, en un navegador real el
  script carga y el envío a `/cdn-cgi/rum` responde 204. No hizo falta el
  componente de respaldo ni cargar un token.

