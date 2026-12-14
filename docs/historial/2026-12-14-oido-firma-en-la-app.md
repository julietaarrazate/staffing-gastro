# El «oído» escrito a mano en la barra y los encabezados de la app (#857)

**Pedido:** Abril, 2026-12-14. La revisión completa había anotado que el
«oído» se veía de tres maneras; le mostré la barra de la app con el de antes y
con el escrito a mano, preguntó si quedaba mejor y dijo «sí, cambialo».

**Qué cambió:**

- `Logo` (`frontend/components/Logo.tsx`) dibuja el «oído» escrito a mano,
  con el pin en lugar del punto de la «í», en vez de la palabra en Shrikhand.
  Es la misma silueta de la landing (`public/landing/isotipo-crema.webp`)
  teñida del color de la letra: tinta sobre lo claro, blanco sobre lo negro.
- Lo usan la barra de arriba (celular, tablet y compu) y los encabezados de
  Inicio, Panel y los dos perfiles; cambian todos juntos.
- `frontend/app/globals.css`: el blanco de la firma sobre las barras negras y
  sobre el cielo (`.marca-firma`, `.marca-firma-cielo`).

**Por qué así:**

- **Una sola marca a la vista:** la landing, el acceso, los mails y el ícono
  ya llevaban la firma; la app era lo último con la palabra de antes.
- **Más alta, sin mover nada:** la firma tiene trazo fino y a la altura de la
  palabra anterior quedaba chica. Se dibuja a 1,45 veces el tamaño pedido y
  los márgenes negativos dejan su caja igual: la barra y el cielo miden lo
  mismo que antes.
- **Una silueta teñida y no una imagen de color fijo:** sigue el modo claro y
  el oscuro sin archivos nuevos.

**Queda abierto:**

- La silueta de los vacíos, el cargando y las páginas de aviso (`LogoGlyph`)
  sigue siendo la palabra geométrica. Si se quiere la firma también ahí, se
  decide aparte.
- El resto de lo que anotó la revisión completa
  ([entrada](./2026-12-14-revision-completa.md)).
