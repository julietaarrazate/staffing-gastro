# Los avisos llegan, dicen la verdad y abren lo que cuentan

**Pedido:** Julieta (2026-12-23), segunda tanda de la auditoría previa a la beta
(puntos 6 a 9 del informe). Decisión: [ADR-0054](../adr/ADR-0054-avisos-que-dicen-la-verdad.md),
que reemplaza a la 0009.

## Qué pasaba

- Se publicaba un turno donde no había nadie, se avisaba a **0 personas** y el
  comercio leía que ya le habíamos avisado a la gente de la zona. La
  administración tampoco se enteraba.
- A los 8 minutos **todo turno sin cubrir pasaba a «urgente»**, también uno para
  dentro de 20 días.
- Un «no cobré», una consulta a soporte y una identidad que frenaba un turno
  esperaban a que alguien entrara al panel.
- Tocar un aviso no llevaba al turno del que hablaba.

## Qué cambió

| Qué | Dónde |
|---|---|
| El comercio lee a cuánta gente le llegó, o que todavía no encontramos a nadie cerca, con «Compartir el turno» y «Buscar de nuevo» | `Shift.notified_count`; al publicar, panel, Candidatos y evento |
| Tres tandas de avisos (al publicar, a los 8 minutos y 6 horas antes); si no hay nadie a 25 km, la de 40 km sale en el momento; de 0 a 8 no sale nada que pueda esperar | `shift/domain/tandas_de_avisos.py` |
| No se le avisa a quien ya tiene otro turno a esa hora ni a quien ya contestó sobre ése | mismo archivo y `shift/application/services.py` |
| «Urgente» es lo que marca el comercio o lo que empieza en menos de 6 horas | `shift/domain/urgente.py` |
| La administración recibe aviso en la app, en el teléfono y por mail de «no cobré», soporte, identidad de quien ya se postuló y turno sin gente cerca; el mail tiene freno | puerto `AdminAlerts` |
| «Sin gente cerca» en Turnos en vivo y «Gente por zona» en Métricas | `app/admin/en-vivo`, `app/admin/metricas` |
| El aviso abre su turno, en la pestaña donde está, y lo marca unos segundos. El enlace es obligatorio al crear un aviso de turno: faltaba en ocho («confirmó», «salió para tu local», «terminó el turno», «te pagaron»…) | `app/shifts`, `app/my-shifts`, `lib/notification-link.ts`, `shift/application/services.py` |
| «Turnos en vivo» filtra antes de cortar en 200: con muchos urgentes, «Sin gente cerca» salía vacío | `list_live`, `app/admin/en-vivo` |

## Para tener en cuenta

- Los turnos que la versión anterior ya había marcado urgentes quedan así: no hay
  registro de quién los marcó.
- El número es de cuando salió el aviso, no de ahora. Por eso dice «no
  encontramos» y no «no hay».
- Suma cuatro columnas opcionales (migración 0082).
- **Lo que queda para más adelante:** un registro de a quién se le avisó de qué
  turno, para no repetir gente entre tandas. Conviene cuando haya volumen.
