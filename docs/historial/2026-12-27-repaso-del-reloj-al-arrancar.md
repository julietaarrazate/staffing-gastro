# El reloj repasa a los 3 minutos de arrancar: un turno publicado durante un cambio de versión no queda sin avisos (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Lo encontró el repaso de tareas de fondo de ese día (hallazgo T2 de la lista privada).

**Qué pasaba:** al publicar una versión, el servidor nuevo arranca y su reloj mira la base
mientras el anterior sigue atendiendo unos segundos. Lo que se publica o se asigna en ese rato
despierta al reloj del servidor que se está por apagar, no al del nuevo. Ese turno quedaba sin
segunda tanda de avisos, sin recordatorio de confirmar y sin cierre «no cubierto» hasta el
próximo despertar del reloj, que puede tardar hasta 6 horas.

**Qué cambió:** `backend/app/modules/shift/application/scheduler.py`: al arrancar
(`start_scheduler`) se programa una señal a los 3 minutos (`REPASO_TRAS_ARRANCAR`), la misma
que manda quien publica un turno. El reloj se despierta una vez, mira todo y vuelve a dormir
hasta lo próximo. El resto del ciclo no cambia.

**A saber:** es una pasada más del reloj por cada arranque del servidor (una docena de
consultas a la base). Con el plan gratis de Render el servidor arranca cada vez que lo despierta
una visita, y en ese momento la base ya está despierta por esa misma visita.

**Pruebas:** `backend/tests/test_reloj_no_se_detiene.py`
(`test_al_arrancar_se_programa_una_pasada_mas_a_los_pocos_minutos` fallaba con el código de
antes; `test_fuera_de_produccion_no_se_programa_nada` cuida que no corra en pruebas ni en
desarrollo).

**Queda abierto:** cuánto dura de verdad el cruce entre servidores en Render no se midió. Su
documentación dice que al servidor anterior le avisa a los 60 segundos y le da 30 más para
apagarse (no aclara si vale para el plan gratis). Si pasara de 3 minutos, conviene seguir sin
publicar versiones en horario de servicio.
