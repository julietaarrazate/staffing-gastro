# Las reseñas públicas ya no dicen quién las escribió ni de qué turno son (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Es el S1 de la lista privada (repaso de soporte, reseñas y avisos, del 28/12).

**Qué pasaba:** en el perfil de una persona y en la página de un comercio, cualquiera con sesión
ve las reseñas que recibió: estrellas, comentario y fecha, sin autor. Pero la respuesta del
servidor traía además el identificador de quien la había escrito, el de quien la había recibido
y el del turno. No se veían en pantalla, y viajaban igual. Como las listas de postulantes traen
el identificador de cada persona, un comercio podía cruzarlos y saber qué persona había escrito
qué de otro comercio; y una persona, qué comercio le había puesto cada reseña a otra.

**Qué cambió:**

- `backend/app/modules/review/api/schemas.py`: `PublicReviewResponse`, con lo que la pantalla
  muestra y nada más (`id`, `rating`, `comment`, `comment_hidden`, `created_at`).
- `backend/app/modules/review/api/routes.py`: `GET /reviews/workers/{id}` y
  `GET /reviews/companies/{id}` contestan con esa forma. `GET /reviews/received` y
  `GET /reviews/shifts/{id}` no cambian: son de las dos partes del turno, que ya saben con quién
  trabajaron.
- `frontend/lib/types.ts` (`PublicReview`), `components/WorkerReviews.tsx` y
  `components/CompanyReviews.tsx`: el tipo dice lo que llega. La pantalla se ve igual.

**Pruebas:** `backend/tests/test_review.py`,
`test_las_resenas_publicas_no_dicen_quien_las_escribio_ni_de_que_turno`: un comercio y una
persona ajenos al turno piden las reseñas y la respuesta no trae el turno ni ninguna de las dos
cuentas, con ningún nombre. Falla con el código de antes.
