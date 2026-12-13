# Landing: cómo instalar Oído, un renglón por celular

**Pedido:** Julieta, 2026-12-13: «un instructivo cortito para cada sistema
operativo. Si sos Android, desde Chrome, tocá los tres puntitos, instalar. Y
si sos iPhone, con Safari, y chau. Breve, intuitivo, fácil»; «no hace falta
que escribas todo arriba». Una primera versión con pestañas y un dibujo del
celular por paso quedó larga y se descartó antes del merge.

**Qué cambió:** en la pregunta «¿Cómo la bajo al celular?»
(`frontend/components/landing/InstalarPasos.tsx`), un renglón por celular,
primero el del aparato que mira:

- **Android:** «En Chrome, tocá ⋮ y elegí Instalar app.» Si Chrome ofrece
  instalar directo, sigue el botón «Instalar Oído».
- **iPhone:** «En Safari, tocá Compartir y elegí Agregar a inicio.»

Cierra con «¡Listo! Ya tenés Oído en tu celular.» (Julieta: «que cierre con
algo entusiasta»).

Se sacó el párrafo de arriba de esa pregunta
(`frontend/components/landing/Preguntas.tsx`); su texto sigue en los datos
estructurados (`frontend/app/page.tsx`).

**Pruebas:** `e2e/landing.spec.ts`, la de iPhone: los dos renglones, iPhone
primero, sin el párrafo.
