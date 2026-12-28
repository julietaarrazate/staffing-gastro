# Quién puede buscar personas, y con qué nombre las ve

**Pedido:** Abril (2026-12-28), siguiendo la auditoría antes de la beta: es el W1 de la lista
privada, con la decisión C20 («Dale» al tercer grupo y «lo que sea mejor para el sistema»).

**Qué pasaba:** cualquier cuenta creada como comercio, sin perfil del local ni mail confirmado,
listaba a todas las personas disponibles con nombre y apellido, foto, zona y «Disponible ahora»
(`GET /matching/search`, hasta 100 por pedido, sin tope), y abría la ficha de cada una. Con nombre,
apellido, foto y zona se encuentra a alguien fuera de la app.

**Qué cambió:**

- **Buscar pide el mail confirmado y el perfil del local** (`require_people_search`, en
  `backend/app/modules/matching/api/routes.py`). Sin el mail, 403 `email_not_confirmed`, con la
  misma salvedad que publicar (a quien el mail nunca le pudo salir no se la frena); sin el local,
  400 con «Primero creá el perfil de tu local para buscar personas.». La pantalla
  (`frontend/app/search/page.tsx`) no pide la lista si falta confirmar: lo dice.
- **Al comercio que todavía no creó su perfil, la pantalla se lo dice y lo lleva a crearlo**
  («Falta el perfil de tu local», «Crear el perfil»). Antes veía «No pudimos cargar la ubicación
  de tu local» con «Reintentar», que no arreglaba nada: `useCompanyPlace`
  (`frontend/lib/company-place.ts`) ahora separa «no tiene perfil» (404) de «falló el pedido».
- **En esos dos casos la hoja de abajo arranca desplegada** (`BottomSheet`, con `abierta`): lo que
  trae no es una lista sino un aviso con algo que hacer, y asomando 140 px no se leía ni se
  llegaba al botón «Crear el perfil» sin arrastrarla. Con lista, sigue asomando como siempre.
  En un teléfono bajo (360×640, 375×667) la hoja queda corta: ahí el aviso va sin el dibujo y
  pegado arriba, para que el texto y el botón entren por encima de la barra (lo midió la revisión
  del cambio; la prueba lo exige contra el borde de la barra, no sólo contra la ventana).
- **La ficha de alguien con quien no hubo trato pide lo mismo** (`get_profile`, en
  `worker/api/routes.py`). Se decide antes de buscar el perfil: la respuesta es la misma exista o
  no ese id.
- **El nombre completo, sólo cuando hubo trato:** la persona se postuló a un turno de ese
  comercio, el comercio la invitó o la tiene (o tuvo) asignada. Si no, el nombre de pila
  (`worker/domain/nombre_visible.py`). Vale para la búsqueda, la ficha, «Recomendados» de un turno
  (`/shifts/{id}/candidates`) y los favoritos. La administración ve el nombre completo.
  `EmployerWorkerRelation.with_full_name` lo resuelve en una consulta para toda la lista.
- **Topes por cuenta:** 30 búsquedas cada 10 minutos y 200 por día; 60 fichas sin trato cada 10
  minutos y 300 por día. La búsqueda acepta hasta 50 por pedido y 100 km (antes 100 y 200).

**Decisión tomada al programar (para contarle a Abril):** invitar y asignar los hace el comercio
solo, y aun así muestran el nombre completo. Es lo que dice la decisión C20 («hasta que haya
postulación o invitación») y es coherente con el resto: esos avisos ya llevan el nombre, le avisan
a la persona y tienen tope por día (ADR-0046). El CV sigue con la regla más estricta: sólo si la
persona eligió al comercio.

**Límite conocido:** el tope no impide recorrer la lista (con pocas búsquedas se la ve entera);
frena a quien la pide sin parar. Lo que cuida a las personas es quién puede buscar y que el
apellido no viaje. La presentación, las cancelaciones y las ausencias siguen a la vista en la
ficha: sirven para decidir a quién invitar y no eran parte de la decisión.

**Pruebas:** `backend/tests/test_buscar_personas_quien_puede.py` (22),
`frontend/e2e/buscar-quien-puede.spec.ts` (claro y oscuro) y `frontend/lib/company-place.test.ts`. Se actualizaron `test_favorite.py` (el favorito sin
trato va con el nombre de pila) y `test_verification.py` (el comercio que mira una ficha ahora
tiene el perfil de su local).
