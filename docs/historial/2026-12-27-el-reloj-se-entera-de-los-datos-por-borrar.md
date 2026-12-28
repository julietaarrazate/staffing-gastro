# El reloj se entera cuando hay datos personales por borrar (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Los dos primeros puntos los encontró el repaso de tareas de fondo de ese día (hallazgo T5
de la lista privada); el tercero apareció al arreglarlos y el cuarto lo encontró quien revisó
el cambio.

**Qué pasaba:** el reloj interno duerme hasta la próxima fecha que conoce, y como mucho 6 horas.
Cuatro cosas le dejaban una fecha nueva sin avisarle, y las cuatro son datos personales:

- **Prender «Disponible ahora».** La posición tiene que borrarse a las 4 horas (lo dice
  `/privacidad`) y podía quedar guardada hasta 6. Nadie la veía mientras tanto: vencida, la app
  ya la trata como apagada.
- **Un archivo (DNI, CV) cuyo borrado falló.** El reintento es a los 15 minutos y podía esperar
  hasta 6 horas.
- **Eliminar la cuenta.** El DNI, el CV y las fotos quedan en la cola de borrado, y nadie los
  borraba hasta la pasada siguiente del reloj: hasta 6 horas después de la baja.
- **Enviar el DNI o la constancia con la identidad ya aprobada** (pasa si la aprobación entra
  mientras la persona reenvía). El envío se rechaza y sus archivos van a la cola; el borrado
  agendado para después de responder no corre cuando el pedido termina con error, así que
  también esperaban al reloj.

**Qué cambió:**

- `backend/app/core/reloj.py` (nuevo): `despertar_reloj()`. Los módulos lo llaman sin importar el
  de turnos; `backend/app/main.py` registra a quién despierta (`notify_scheduler`), como ya hacía
  con el aviso de cupo de Gemini.
- Lo llaman `WorkerProfileService.go_available_now` (`worker/application/services.py`),
  `delete_released_files` cuando algo no se pudo borrar
  (`verification/infrastructure/file_cleanup_job.py`), la baja de la cuenta
  (`identity/application/account_data.py`, `_after_commit`) y el descarte de un envío rechazado
  (`verification/application/services.py`, `_discard_files`).

**A saber:** cada una de esas cuatro acciones suma una pasada del reloj (una docena de consultas),
como ya pasa al publicar un turno. La base está despierta en ese momento por el mismo pedido.

**Pruebas:** `backend/tests/test_despertar_al_reloj.py` (nuevo): cinco fallaban con el código de
antes (el registro en el servidor y las cuatro acciones); una cuida que un borrado que sale bien
no despierte a nadie.

**Documentación:** dos filas nuevas en `docs/reference/MAPA_DEL_CODIGO.md` (esta pieza y el
reintento de avisos del mismo día).
