# La landing a prueba: los dos lados con interruptor, el logotipo nuevo y el pie en tomate (#866, en borrador)

**Pedido:** Abril, con las correcciones del diseñador (Juani Obregón) sobre la
landing «Pase»: diferenciar bien los dos botones, juntar «qué hace» Oído para
el local y para quien trabaja en un solo módulo con un interruptor arriba,
animar también el lado de quien trabaja, un ícono para el local y otro para la
persona, el botón de alta en el lado de los locales, el logotipo nuevo y el
cierre con el «oido» gigante y su pin. **Es una prueba: no va a producción
hasta que Abril la vea y diga que sí.**

**Qué cambió:**

- **Los dos lados** (`frontend/components/landing/pase/DosLados.tsx`): donde
  antes había dos secciones seguidas y desparejas (el plano animado para el
  local y una lista quieta para quien trabaja) ahora hay un módulo con el
  interruptor «Necesito personal ⟷ Quiero trabajar». Al cambiarlo cambian el
  fondo (papel o tomate) y lo que se ve. Los dos lados salen en el HTML, uno
  debajo del otro, para quien no tiene JavaScript y para los buscadores; con
  JavaScript ocupan el mismo lugar. `/#como` y `/#trabajar` siguen andando y
  abren cada una su lado, también desde el menú (`Encabezado.tsx` avisa con
  `PEDIR_LADO`).
- **El lado de quien trabaja, animado** (`Turnos.tsx`): el mismo plano, con
  vos en tu esquina y tres locales con un turno; te postulás, el local te
  elige, decís «¡Oído!» y vas caminando mientras bajan las cuadras. Se sacó
  la cinta de puestos que pasaba de costado.
- **El plano compartido** (`Plano.tsx`): la grilla, el dibujo, la caminata
  (`useCaminata`) y las dos marcas, iguales en los dos lados: el local,
  cuadrado (`MarcaLocal`), y la persona, redonda (`MarcaPersona`). `Camino.tsx`
  quedó con lo propio del lado del local, y ahora tiene su «Necesito
  personal» siempre a la vista.
- **Los botones** (`Botones.tsx`, estilos `.pase-contorno` y
  `.pase-flecha-llama` en `globals.css`): «Necesito personal» lleno en tomate
  y «Quiero trabajar» en contorno, iguales en toda la página; el contorno se
  llena al pasar el cursor y la flecha del lleno llama cada tanto.
- **El logotipo** (`Isotipo.tsx`): el «oido» geométrico con el pin que mandó
  el diseñador, en vector; los originales quedaron en
  `docs/design-system/marca/logotipo-2026-12/`. Va en el encabezado, arriba
  del título del inicio (en tomate) y en el pie. Como las pantallas de acceso
  usan la misma pieza, también lo muestran.
- **El pie** (`Pie.tsx`): sobre el tomate, con el texto y las redes en negro
  y el «oido» gigante asomando desde abajo.
- Pruebas: `frontend/e2e/landing.spec.ts` (el interruptor, `/#trabajar`, los
  dos lados sin JavaScript, las marcas del plano).

**Por qué así:** los dos lados comparten plano, íconos y relato para que se
lean como una sola cosa con dos entradas, que es lo que pidió el diseñador
(«misma codificación visual», «dos jerarquías diferentes» era el problema).
La fuente del logotipo (Gotham) es paga: no se agregó; el logotipo va en
trazos y no la necesita.

**Queda abierto:** que Abril y el diseñador lo vean en la vista previa. Si
queda, falta decidir si el logotipo nuevo reemplaza al escrito a mano en el
resto (la app, los mails, los íconos, la miniatura al compartir) y pasar en
limpio ADR-0037 y `docs/design-system/marca-hoy.md`.

## Un solo logotipo al entrar (mismo día)

Pedido: Abril, mirando la vista previa en el celular: arriba se veían dos logotipos juntos (el blanco de la barra y el grande en tomate) y tenía que quedar uno.

- Queda el grande del inicio. El de la barra se guarda mientras ese se ve y aparece con un fundido cuando sale de pantalla (`Encabezado.tsx` mira `[data-pase-logo]`, que marca `Inicio.tsx`); con el menú abierto se muestra siempre.
- El grande dejó de ser de adorno: mientras está solo, es el que le dice el nombre al lector de pantalla.
- Prueba ajustada en `e2e/landing.spec.ts` (39 en verde en la sesión); mirado a 390 y 1440 px, arriba y bajado.
