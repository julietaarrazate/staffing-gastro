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
