# El ensayo general de punta a punta, puesto al día con las reglas de diciembre (#PR)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta. Es el A12 de la lista
privada: «ponerlo al día y correrlo entero antes de abrir; cada rojo se justifica con su decisión
escrita, no se acomoda el guion para que dé verde».

**Qué pasaba:** el ensayo (`tools/e2e-local/ensayo/`) y la prueba de humo del arnés
(`tools/e2e-local/smoke.mjs`) eran de antes de varias decisiones de diciembre. Corridos sobre el
código de hoy daban 9 rojos y 3 más en la prueba de humo. Se miró cada uno contra el código y su
decisión: **los doce eran del guion, ninguno de la app.**

| Rojo | Qué esperaba el guion | Qué hace hoy la app, y por qué |
|---|---|---|
| A, I ×2: publicar a mano | Las fechas a la vista al entrar | Primero se elige el puesto y se toca «Seguir con…» (publicar de a una cosa por vez) |
| A: elegir a la persona | Un toque en «Elegir a…» | Pide confirmar y dice cuánto tiene para contestar (ADR-0053) |
| A: mail «Te eligieron» | El nombre del comercio en el asunto | El asunto no lo lleva: es texto libre de quien se registra y se presta para hacerse pasar por Oído. Va adentro |
| E: urgente al publicar | El aviso común | Sale el aviso urgente («¡Urgente! …») |
| E: a los 8 minutos | El turno pasa a «urgente» | Sale una segunda tanda de avisos, a más gente y más lejos, que no marca nada; de 0 a 8 espera si el turno puede esperar. Urgente es lo que empieza en menos de 6 horas (ADR-0054) |
| G: soporte | Botones «Nuevo» y «Cerrar ticket» | «Hacer una consulta» y «Cerrar consulta» |
| J: ficha de admin | El último título de la página | El título está dos veces (celular y compu); se mira el que se ve |
| Humo: buscador de direcciones | «4800, Gorriti, Palermo» | «Gorriti 4800, …» (calle y altura primero) |
| Humo: fotos de identidad | Subida de tipo `private` | `authenticated` desde el 19/11: tampoco se entrega sin firma una versión transformada. Ahora prueba las dos |
| Humo: alta con Google | Sólo los términos | Pide además la fecha de nacimiento (mayores de 18); sin eso los botones quedan apagados, y se comprueba |
| Humo: mail de bienvenida | Asunto «Bienvenido/a» | Para quien trabaja es «Ya estás en Oído: 3 cosas para que te lleguen turnos» |

**Qué cambió:** sólo el guion (`a-camino-feliz.mjs`, `e-urgente.mjs`, `g-admin-soporte.mjs`,
`i-terceros.mjs`, `j-visual.mjs`, `smoke.mjs`) y la fila E del README del arnés. El escenario E se
reescribió para que compruebe las reglas de hoy, no para que pase: con dos turnos que empiezan en
2 horas y dos para dentro de 3 días verifica que urgente lo decide la cercanía del turno, que la
segunda tanda sale a los 9 minutos y no a los 7, que dice «Sigue libre», que no marca urgente,
que no se repite en la pasada siguiente y, según la hora argentina en que se corra, que de
madrugada espera o que de día sale. Lo que no pudo comprobar por la hora queda dicho en el informe
como «no cubierto».

**Resultado** (2026-12-28, de madrugada, sobre este PR más el #981, con la verificación de
identidad obligatoria y la reconfirmación prendidas): **243 pasos bien, 0 mal, 3 no cubiertos**; la
prueba de humo, 20 de 20. Los tres no cubiertos: el pago con confirmación de las dos partes (no
existe en el producto), el rebote de un mail avisado más tarde (el arnés no lo simula) y la segunda
tanda de día para un turno lejano (se corrió de madrugada; la cubre la prueba del servidor).

**Queda para después:** correrlo de día una vez antes de abrir, para cubrir esa rama.
