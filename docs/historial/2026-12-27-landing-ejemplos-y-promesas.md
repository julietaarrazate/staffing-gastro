# Landing: los ejemplos se avisan, dos promesas de más, la apertura siempre y una prueba estable

**Pedido:** Julieta (2026-12-27), sobre la lista de lo que quedaba pendiente en la landing.

| Qué pasaba | Qué se cambió |
|---|---|
| Las personas, los locales y los pagos que se ven son inventados y la página no lo decía. Las tarjetas dicen «Identidad verificada» y muestran un puntaje | `pase/Pie.tsx`: «Las personas, los locales y los pagos que ves son de ejemplo.» |
| La descripción de la app al instalarla prometía candidatos «en minutos» | `app/manifest.ts`: «recibe candidatos por cercanía y reputación» |
| Los planes Básico y Pro ofrecían «Soporte prioritario», y Pro, «Destacado en la lista de turnos». Ninguno de los dos existe. Se veían en «Mi plan» y en `/historia` | `subscription/domain/plans.py` y `landing/planes.ts`: dicen «Soporte por email», como el Inicial. No cambian precios ni topes. `story/Carta.tsx` tenía una tercera copia: ahora usa la de `planes.ts` |
| La apertura (las fotos que caen una sobre otra) salía una vez por pestaña. En el celular la pestaña queda abierta días y parecía que «a veces no se ve» | `pase/aperturaScript.ts`: sale cada vez que se abre o se recarga la página. No sale al volver desde otra pantalla de Oído, con un link a una sección, ni si hay una cuenta abierta en ese teléfono (esa persona va a su inicio) |
| «La comanda sale en papel arrugado…» fallaba a veces en la suite completa | `e2e/landing.spec.ts`: espera a que termine el cambio de tamaño de la letra |

**Para Abril.** El aviso de los ejemplos lo había sacado un pedido tuyo del 2026-12-21. Julieta
decidió que vuelva, una sola vez y en el pie, antes de abrir la beta. Las tarjetas y las
frases que elegiste no cambian.

**La prueba de la comanda.** Al cambiar el puesto, el tamaño de la letra llega con una
transición, que con «reducir movimiento» dura 0,01 ms. La prueba esperaba dos cuadros; con la
máquina ocupada a veces medía antes y encontraba el nombre largo con la letra del corto. La
página estaba bien. Provocando la demora, la prueba de antes falla en los tres tamaños de hoja
larga, con la misma medida que en la falla real, y la nueva pasa en los siete.

**La apertura.** Hasta hoy se anotaba en `sessionStorage` y duraba lo que la pestaña. Ahora lo decide
el HTML cada vez que se carga y no queda nada guardado. Sigue sin hacer esperar: se corta con un
toque, no sale con «reducir movimiento», y se saltea si las fotos tardan más de 2,6 segundos o si se
recarga con la página ya bajada.

**Pruebas nuevas:** la apertura al abrir, al recargar, al volver y con una cuenta abierta; el aviso del pie en tres tamaños (`e2e/landing.spec.ts`), la descripción de
la app (`app/manifest.test.ts`), que los planes de la web y los del servidor digan lo mismo y no
ofrezcan lo que no existe (`landing/planes.test.ts` y `tests/test_subscription.py`; está en los
dos lados porque en GitHub cada uno corre sólo cuando cambia el suyo). Otro agente lo revisó y no
encontró nada que lo frene.
