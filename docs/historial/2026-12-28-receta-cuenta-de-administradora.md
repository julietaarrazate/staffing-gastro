# Receta: cortarle el acceso a una cuenta de administradora (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Es el M8 de la lista privada (repaso de Administración).

**Qué faltaba:** sacar un mail de `ADMIN_EMAILS` no le saca el panel a nadie (el arranque sólo
promueve), y no estaba escrito en ningún lado qué hacer si una cuenta de administradora cae en
malas manos o alguien deja el equipo.

**Qué cambió:** sección 7 nueva en `docs/reference/INCIDENTES.md`, con el orden que sí corta el
acceso (suspender desde el panel, sacar el mail de la lista, quitar el rol, mirar el Registro) y
dos aclaraciones: los mails de alerta van sólo a esa lista, y perder el celular es otro caso.
Sólo documentación: no cambia código.

**Queda abierto:** el botón «Quitar admin» en el panel (hoy es sólo una ruta del servidor) y el
filtro por cuenta en el Registro; están en la lista privada.
