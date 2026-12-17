# Avisos, mails y subidas: validaciones más estrictas (#876)

**Pedido:** Abril, a partir de la revisión general previa a la beta: dejar más
firmes tres bordes del backend (la dirección de los avisos push, los datos de
las personas dentro de los mails y la cantidad de subidas que puede pedir una
cuenta).

**Qué cambió:** para quien usa la app, nada visible salvo dos topes que una
persona real no alcanza.

- **Avisos push.** La dirección del dispositivo tiene que tener exactamente la
  forma que entrega un navegador (`is_known_push_endpoint`, en
  `backend/app/modules/notification/domain/value_objects.py`). Antes de cada
  envío se vuelve a comprobar, también con el lector de direcciones de la
  librería que envía, y el pedido sale con una sesión que no sigue
  redirecciones (`infrastructure/webpush_sender.py`). Un dispositivo guardado
  que no cumple la forma no recibe envíos y se da de baja solo, como ya pasaba
  con los que el navegador dio de baja.
- **Hilos propios para los envíos** (dieciséis), en vez del conjunto por defecto
  del proceso: un servicio push lento ya no puede demorar otro trabajo del
  servidor. Medido en la sesión: con 20 envíos lentos en curso, ocho trabajos
  de 0,25 s en el conjunto por defecto terminaron en 0,28 s.
- **Diez dispositivos por cuenta.** Al registrar uno más se da de baja el más
  viejo; el que se acaba de registrar nunca es el que sale
  (`PushService.subscribe`, `PushSubscriptionRepository.keep_most_recent`).
- **Mails.** Todo dato que entra en una plantilla pasa por `escape()`
  (`notification/domain/email_templates.py`), y el asunto se limpia de saltos
  de línea y caracteres de control (`resend_email_sender.py`). El test
  `backend/tests/test_mails_escapan_datos.py` recorre todas las plantillas, así
  que una plantilla nueva sin escapar lo rompe.
- **Subidas.** Pedir la firma para subir un archivo tiene tope por cuenta:
  fotos 20 por hora y 60 por día; CV y constancia del comercio 10 por hora y
  20 por día (`backend/app/modules/upload/api/routes.py`). Pasado el tope la
  app muestra el mensaje de «demasiados intentos» que ya existía.

**Por qué así:** sin migración: los dispositivos guardados se limpian al
primer envío. El tope de subidas es por cuenta y no por IP porque varias
personas comparten la red de un mismo local. Cloudinary no ofrece un tamaño
máximo que viaje dentro de la firma (se revisó su documentación), así que el
tamaño lo siguen acotando el plan y el control del navegador.

**Queda abierto:** los topes viven en la memoria de cada proceso, igual que los
demás límites de `core/rate_limit.py`: con más de una instancia cada una
cuenta por separado. Los textos de la verificación de identidad van en un PR
aparte. GitGuardian marcó como clave dos direcciones de ejemplo de un test en commits
intermedios del PR (ya corregidas en el último); se mergeó con ese check en rojo por decisión de
Abril, y marcar los dos avisos como falso positivo queda para Julieta (ítem en `../STATUS.md`).
