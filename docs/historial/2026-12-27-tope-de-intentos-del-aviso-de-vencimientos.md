# El aviso de vencimientos deja de insistir al tercer fallo del día (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Sale de la revisión del arreglo de los avisos a la administración del mismo día.

**Qué pasaba:** el mail de «esto está por vencer» (`/admin/servicios`) ya se reintentaba cada hora
si no salía, pero sin tope. Con un fallo que no se arregla solo (el remitente mal configurado,
la clave del proveedor vencida) insistía de 9 a 24: hasta 15 intentos por admin y por día,
y cada intento ocupa un lugar del cupo diario de mails, que es el de las confirmaciones de cuenta.

**Qué cambió:** `backend/app/modules/admin/infrastructure/expiration_notice.py` usa el mismo tope
que los avisos de cupo y de identidades (`notification/infrastructure/notice_retry.py`): tres
intentos fallidos por día, anotados en la base para que un reinicio no arranque la cuenta de
nuevo. Al tercero no se marca nada y sigue al día siguiente, cuando el aviso todavía corresponde
(los umbrales son «a 30 días o menos» y «a 7 días o menos»).

**La excepción: lo que vence hoy.** Mañana ya no avisa (lo vencido queda en rojo en la pantalla y
no manda mail), así que eso se sigue intentando cada hora aunque se haya llegado al tope, y sale
solo, sin lo que puede esperar. Lo encontró quien revisó el cambio.

**A saber:**
- Si lo que vence es mañana y el mail falla tres veces hoy, el aviso sale el mismo día del
  vencimiento. La pantalla «Servicios» lo muestra igual.
- Un mail frenado por el cupo propio (no llega al proveedor ni gasta lugar) cuenta como fallo.
  Antes se recuperaba solo a las 21, cuando cambia el día del cupo; ahora lo que puede esperar
  sale al día siguiente.

**Pruebas:** `backend/tests/test_servicios_admin.py`:
`test_tras_tres_fallos_el_aviso_de_vencimientos_queda_para_manana` (fallaba con el código de
antes: el tercer intento volvía a pedir otro a la hora) y
`test_lo_que_vence_hoy_se_sigue_intentando_pasado_el_tope`.

**Documentación:** el comentario del tope (`notice_retry.py`) y su fila de
`docs/reference/MAPA_DEL_CODIGO.md` nombran los tres avisos que lo usan.
