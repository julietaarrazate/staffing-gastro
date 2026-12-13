# Landing: cómo instalar Oído, separado por iPhone y Android

**Pedido:** Julieta, 2026-12-13: «que se separe, de una manera mucho más
didáctica, cómo instalarlo en Android y cómo en iPhone; mostrar el paso del
navegador, que uno diga Safari y el otro el otro navegador, los tres
puntitos». Y sobre el texto: «no hace falta que escribas todo arriba».

**Qué cambió:** en la pregunta «¿Cómo la bajo al celular?»
(`frontend/components/landing/InstalarPasos.tsx`):

- Dos pestañas, iPhone y Android. Abre la del aparato que mira; en la compu,
  Android. Se ve un solo camino a la vez (lado a lado no entraban los dibujos
  en la columna de las preguntas).
- El primer paso nombra el navegador: «Abrí oido.com.ar en Safari» o «en
  Chrome». iPhone: Compartir (si no está en la barra, dentro de ···) →
  Agregar a inicio → Agregar → el ícono nuevo. Android: los tres puntitos →
  Instalar app o Agregar a la pantalla principal → el ícono nuevo. Si Chrome
  ofrece instalar directo, sigue el botón «Instalar Oído».
- Cada paso lleva un dibujo chico del celular, de líneas, con el lugar
  marcado en el acento. Están hechos en el componente (SVG), sin capturas de
  Apple ni de Google.
- Se sacó el párrafo de arriba de esa pregunta
  (`frontend/components/landing/Preguntas.tsx`). Su texto sigue en los datos
  estructurados (`frontend/app/page.tsx`).

**Pruebas:** `e2e/landing.spec.ts`, la de iPhone: abre en su pestaña, Safari
primero, sin el párrafo, y cambia a Android.
