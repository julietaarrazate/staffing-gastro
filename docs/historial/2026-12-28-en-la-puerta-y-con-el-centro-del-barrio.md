# Quien está en la puerta marca la llegada aunque el local tenga el punto en el centro del barrio (#PR)

**Pedido:** Abril (2026-12-28): repasar todo lo que tenga que ver con geolocalización antes de la
beta y arreglar lo que se pueda. Es el GEO2 de la lista privada.

**Qué pasaba:** desde el 2026-12-27 la llegada se mide (a 300 metros) sólo si el turno tiene
dirección escrita. Pero un local que escribió su calle y eligió la zona con «Cargala a mano» tiene
las dos cosas: la calle, y como punto el centro del barrio. Sus turnos contaban como «dirección
exacta» y medían contra ese centro. Parada en Plaza Serrano, una persona leía «Tenés que estar en
el local para marcar la llegada», con la distancia al centro del barrio: más de un kilómetro.

**Qué cambió:**

- `backend/app/core/centros_de_zona.py` (nuevo): los 71 centros de barrio y de ciudad que ofrece
  el selector, y `es_centro_de_zona`. Es copia de `frontend/lib/locations.ts`.
- `Shift.has_exact_location` (`backend/app/modules/shift/domain/entities.py`): hace falta la
  dirección escrita, un punto, y que ese punto no sea el centro de un barrio. Con el centro como
  punto, la llegada y la salida se aceptan desde donde esté la persona, igual que en un turno «en
  otra zona».

**Lo que no cambia:** un local con el punto marcado en el mapa (por el buscador, arrastrando el
pin o con «Usar mi ubicación actual») sigue midiendo a 300 metros. Que el comercio tenga que poner
su punto exacto antes de publicar es otra decisión, pendiente.

**Pruebas:** `backend/tests/test_centros_de_zona.py` (6): la lista del servidor es la del selector
(lee `locations.ts`), el caso de la puerta, y que con un punto marcado se sigue midiendo. Cuatro
fallan con el código de antes. Las de llegada, salida y turnos (390) pasan.
