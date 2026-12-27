# «Publicar para un evento», hecho a mano

Pedido: Julieta (2026-12-27), sobre los dibujos aprobados «evento v2».

La versión en tres pasos se seguía sintiendo un formulario. Cambia cómo se ve y
cómo se toca; la lógica (borrador, no publicar dos veces, tope de 25, paso en la
dirección, chequeo del asistente, pedido al servidor) queda igual.

- Paso 1: bloque negro con el total y las personas; puestos como fichas con el
  tono del oficio; el pago es una cifra que se toca.
- Paso 2: `components/turno/CuandoEs` (tira de días, −/+ de media hora, franjas,
  selector del teléfono para otro día u otra hora). Queda lista para «Publicar
  turno», todavía sin conectar.
- Paso 3: el nombre se escribe en tiza en el bloque negro, la comanda es un
  ticket y los extras son fichas.
- En la compu el total vive en el «Resumen» y el bloque negro no lo repite.
- El borrador suma `medias` (opcional): un día sin horas, u horas sin día, no se
  pierden al recargar. Un borrador anterior se lee igual.
- «−»/«+» de una hora vacía ponen una de partida (20:00 al entrar; cuatro horas
  después al salir), a la vista y corregible.
