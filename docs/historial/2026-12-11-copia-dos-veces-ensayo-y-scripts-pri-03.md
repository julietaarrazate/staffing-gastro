# Copia dos veces por día, ensayo de restauración y scripts de PRI-03 corridos (#828)

**Pedido:** Julieta pidió cerrar dos pendientes de seguridad: los scripts de
los documentos y CV viejos (PRI-03) y la copia diaria (segundo horario y
ensayar una restauración).

**Qué cambió:** en este repositorio, sólo documentación. El trabajo está en
el repositorio privado `oido-respaldos` (sus PR #1 y #2):

- La copia de la base corre dos veces por día (03:17 y 17:17 de Buenos
  Aires, después de la cena y del almuerzo) y va por la conexión directa de
  Neon.
- Tarea nueva «Ensayo de restauración» (mensual y a mano): baja la última
  copia, la descifra, la restaura en una base descartable y cuenta tablas y
  filas. El primero salió bien: 32 tablas de 32, migración 0067.
- Tarea nueva «Proteger documentos y CV viejos» (sólo a mano): corre
  `backend/scripts/privatize_identity_evidence.py` y
  `privatize_worker_cvs.py` con las claves guardadas en ese repositorio. Sin
  escribir `APLICAR` sólo mira; con `APLICAR` exige una copia de la base de
  las últimas 6 horas.
- Los scripts se corrieron: documentos en cero; de CV se borraron 2 archivos
  viejos sin carpeta que nadie usaba, y la pasada siguiente dio todo en cero.

Acá se actualizaron `docs/planning/BETA_TABLERO.md`, `docs/STATUS.md`,
`docs/reference/PENDIENTE_OPERATIVO.md` (5c) y
`docs/reference/RESPALDO_DIARIO.md`.

**Por qué así:** correr los scripts desde una tarea del repositorio privado
evitó instalar el proyecto y dejar claves de producción en una compu. La
tarea pone `DEBUG=false`: sin eso la app imprime cada consulta con sus
parámetros en el registro de la corrida (lo encontró la revisión de otro
agente). El segundo horario se movió de 15:17 a 17:17 a pedido de Julieta,
para tomar el almuerzo ya cerrado.

**Queda abierto:** la prueba de los 6 minutos (la hace Julieta; sin ella
PRI-03 no se da por cerrado). Guardar la clave de cifrado de las copias
también fuera de GitHub. Cuando `staffing-gastro` pase a privado, la tarea
de los scripts va a necesitar una clave de sólo lectura para bajar el código
(anotado en el README de `oido-respaldos`).
