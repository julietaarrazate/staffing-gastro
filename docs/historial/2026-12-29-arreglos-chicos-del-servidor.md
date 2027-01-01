# Cinco arreglos chicos del servidor (#998)

**Pedido:** Abril, 2026-12-29: cerrar antes de abrir los arreglos chicos que
dejó anotados la auditoría, sin dejarlos para después.

**Qué cambió:**

- **La distancia se dice como la diría una persona.** Antes: «estás a 5760
  metros». Ahora: «estás a 5,8 km» (hasta 999, en metros: «850 metros»).
  `backend/app/core/geo.py` (`distancia_en_palabras`, el mismo corte que el
  frontend) y `shift/domain/entities.py`.
- **El chat no toma dos oraciones pegadas por un enlace.** Antes «Llego
  tarde.Es por el tren» se rechazaba por «link». Ahora pasa, con la misma
  excepción de las reseñas; un mail sigue contando como enlace
  (`chat/domain/content_policy.py`).
- **Teléfonos y números de mesa.** Antes pasaban «11 55 55 44 44», «11 5555 12
  34», «11   5555   1234» y «11 - 5555 - 12 - 34», y se frenaba «atendió las
  mesas 101 102 103 104». Ahora los teléfonos se frenan: en pedacitos, sólo si
  la corrida arranca como un celular (11 o 15, con o sin +54 9). Pasan la frase
  de las mesas (dice «mesas», números de hasta tres cifras, crecientes, con 20
  de salto como mucho y nada más atrás), los talles, las fechas, las medidas y
  los horarios (`core/filtro_de_texto.py`; vale para chat, reseñas, perfil y
  textos del turno). **Residuo sabido:** 5 pares o más que arrancan en 11 o 15
  («11-15 19-23 11-15», «15 20 25 30 10») se frenan igual. Los ejemplos «11
  5555 1234», «15 4444 3333» y «+54 9 11 5555 1234» ya se frenaban; quedaron
  fijados con pruebas.
- **Elegida sin postularse y después soltada.** Antes la app le decía «Ya
  tuviste este turno asignado» y no podía postularse. Ahora puede: nunca lo
  había pedido y no hizo nada para perderlo. El comercio la sigue viendo con
  su marca, y esa fila ya no aparece en sus «mis postulaciones»
  (`application/domain/entities.py`, `application/application/services.py`;
  ADR-0053 con la nota).
- **El perfil ya no acepta datos imposibles.** Antes entraban 300 idiomas o
  haber nacido en 2031. Ahora: hasta 10 idiomas de 40 letras, 20
  certificaciones de 120 letras y una edad de 18 a 100 (la del alta). Sólo se
  mira lo que cambia: un dato viejo fuera de tope no impide cambiar la foto o
  «Disponible» (`worker/domain/topes_del_perfil.py`).

**Por qué así:** ante la duda, el filtro frena. Por eso la excepción de las
mesas es angosta y no se amplió a otras palabras.

**Queda abierto:** un número de ocho cifras partido en dos («4444 3333») y uno
separado con comas siguen pasando, igual que antes. En el chat, «otrabolsa.es
ahora» (un dominio `.es` seguido de una palabra, sin `www` ni barra) ahora pasa,
como ya pasaba en la vestimenta y el perfil. El aviso de «va en camino»
(`shift/application/services.py`) sigue armando su distancia aparte: «menos de
1 km» por debajo de 1 km y «5,8 km» desde ahí.

## Dos textos más (mismo día)

**Pedido:** Abril, 2026-12-29 (cerrar los arreglos chicos antes de abrir).

- **«El comercio marcó tu llegada».** El aviso terminaba en «Si marcás tu llegada vos
  al entrar, queda registrada tu hora», cuando la llegada ya está marcada y la persona
  no la puede marcar de nuevo → ahora dice que ya quedó marcada, que no hace falta
  que la marque (la salida sí la sigue marcando ella), y que si no fue así escriba a Soporte
  (`backend/app/modules/shift/application/services.py`; prueba en
  `backend/tests/test_puntualidad_real.py`).
- **El tope de un evento.** El servidor decía «hasta 25 puestos en total» y la pantalla
  «25 personas en total» → el servidor dice «personas», como la pantalla
  (`backend/app/modules/shift/api/schemas.py`). `pasoDelError` (`frontend/lib/evento.ts`)
  entiende las dos frases, por si la app está al día y el servidor todavía no.
