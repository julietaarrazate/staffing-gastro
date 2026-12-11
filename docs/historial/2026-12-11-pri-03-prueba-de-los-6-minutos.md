# PRI-03 cerrado: la prueba de los 6 minutos salió bien (#829)

**Pedido:** Julieta hizo en producción la prueba que faltaba para cerrar
PRI-03 (documentos y CV con acceso que no vencía) y pasó el resultado.

**Qué cambió:** sólo documentación. `docs/planning/BETA_TABLERO.md`,
`docs/STATUS.md` y `docs/reference/PENDIENTE_OPERATIVO.md` (5c) pasan a
decir que la prueba está aprobada.

- Con una cuenta de trabajador de prueba se subió un CV en PDF con datos
  inventados, se guardó y se abrió con «Ver tu CV»: se vio.
- El link traía su vencimiento a los 5 minutos. Pasados 6, la misma
  dirección abierta de nuevo sin caché dio error de Cloudinary («Stale
  request - expires_at … has passed»).
- Después se quitó el CV de prueba. En la misma pasada se recorrieron
  Inicio, Buscar, Mis turnos, Mensajes y Mi perfil: todas cargaron.

**Por qué así:** la prueba la corrió el asistente del navegador de Julieta
siguiendo pasos escritos, con ella subiendo el archivo. La respuesta de
error viene del servidor de Cloudinary, no de la caché del navegador.

**Queda abierto:** no se probó un CV en foto ni abrir un DNI pendiente como
admin (que se vean; el vencimiento es el mismo mecanismo). Para mirar en
otra sesión: en «Mis turnos» el contador decía «Asignados 3» y la semana en
curso aparecía vacía; puede ser que esos turnos sean de otra semana.
