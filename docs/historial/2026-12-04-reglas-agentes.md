# Reglas para agentes: plan primero y merge solo con el «sí» de Julieta

**Pedido:** Julieta quiere delegar más trabajo en agentes con cuidado: que todo cambio sea borrador, que le pregunten antes de implementar y que ella decida qué pasa a producción.

**Qué cambió:** en `CLAUDE.md`:
- Se quitó el permiso del 2026-11-13 que dejaba mergear sin su «sí» los arreglos con CI verde, revisión independiente y prueba local. Ahora ningún PR se mergea sin su «sí».
- Nuevo paso 0 en «Antes de modificar código»: plan corto y ok de Julieta antes de editar código, también en arreglos chicos. Leer y diagnosticar sigue sin necesitar ok.

**Por qué así:** el permiso se dio para acelerar arreglos; ahora la prioridad es que nada llegue a producción sin que ella lo vea. Se descartó dejarlo solo para cambios sin pantalla porque «chico» es difícil de delimitar de antemano.

**Queda abierto:** nada.
