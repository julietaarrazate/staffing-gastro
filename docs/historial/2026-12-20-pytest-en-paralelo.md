# pytest en paralelo en CI: la mitad de los minutos del backend (#932)

**Pedido:** Julieta, 2026-12-20 (optimizar los minutos de GitHub Actions con el repo privado, sin perder pruebas).

**Medición:** la primera corrida con el repo privado (#929) gastó unos 37 minutos; 23 fueron pytest, lo más caro.

**Qué cambió:**
- `backend/requirements.txt`: `pytest-xdist==3.9.0`.
- `ci.yml`: `pytest -q -n auto` (un proceso por núcleo; la máquina privada tiene 2).
- `tests/test_freno_terminos_excepciones.py`: el id de prueba «inexistente» pasa a ser fijo; era al azar y va en los parámetros, así que cada proceso juntaba una lista distinta.
- ADR-0050 (punto 8), `docs/reference/CI_MINUTOS.md` (receta 11, para los otros repos) y `docs/reference/TESTING.md`.

**Pruebas:** en la sesión, `pytest -n 2`: 3308 pasaron, 14 omitidas, en 8 min 33 s (en serie, 17 min).

**De paso, «Sin conexión»** (sugerencias de la revisión de #931): `public/offline.html` prueba la conexión de a un pedido por vez, con tope de 4 s, y no prueba mientras la pantalla está oculta (vuelve a probar al mostrarse). Caché `oido-offline-v3`.
