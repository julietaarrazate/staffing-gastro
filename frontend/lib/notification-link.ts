import type { Notification, NotificationType } from "@/lib/types";

/**
 * Destino genérico por tipo, para los avisos creados antes de que existiera
 * `link` (ver migración 0016). Espeja `deep_link_for` del backend.
 */
const BY_TYPE: Record<NotificationType, string> = {
  shift_assigned: "/my-shifts",
  shift_paid: "/my-shifts",
  // Cerró el turno: a calificar al comercio, en Mis turnos.
  shift_finished: "/my-shifts",
  // La ausencia se ve en el perfil (ausencias y cancelaciones), no en Turnos.
  shift_no_show: "/profile",
  shift_cancelled_late: "/my-shifts",
  // El comercio canceló antes de que confirmara: el turno sigue en
  // «Asignados», marcado como cancelado.
  shift_cancelled: "/my-shifts",
  checkin_reminder: "/my-shifts",
  arrival_marked_by_company: "/my-shifts",
  worker_not_checked_in: "/shifts",
  // ADR-0061. Llegada avisada sin ubicación: cada aviso trae su turno.
  arrival_reported: "/shifts",
  arrival_report_answered: "/my-shifts",
  // ADR-0062. «¿Seguís disponible?»: la tarjeta que pregunta está en el Perfil.
  available_now_expiring: "/profile",
  departure_reminder: "/my-shifts",
  applied_shift_changed: "/my-shifts",
  // Novedad de la app: cada aviso trae su link (perfil o publicar turno).
  new_positions: "/profile",
  reconfirm_request: "/my-shifts",
  worker_not_reconfirmed: "/shifts",
  new_applicant: "/shifts",
  shift_confirmed: "/shifts",
  shift_rejected: "/shifts",
  shift_checked_out: "/shifts",
  // Oído cerró solo un turno que el comercio no cerró (decisión 24): queda
  // marcarlo como pagado en el panel.
  shift_auto_finished: "/shifts",
  // Le falta cerrar un turno con la salida marcada (decisión 24): el panel.
  shift_finish_reminder: "/shifts",
  // ADR-0053. Falta que confirme, falta la salida o ya la marcó otro.
  confirm_reminder: "/my-shifts",
  check_out_reminder: "/my-shifts",
  check_out_marked: "/my-shifts",
  // ADR-0057. «Hubo un problema»: cada aviso trae su turno; éste es el respaldo.
  problem_reported: "/my-shifts",
  problem_resolved: "/my-shifts",
  worker_reported_problem: "/shifts",
  shift_problem_resolved: "/shifts",
  // Ya no es suyo: el aviso trae el turno si se puede volver a postular; el
  // respaldo es el Inicio, con otros turnos.
  assignment_ended: "/feed",
  // La persona no marcó la salida: «Ya se fue» está en el panel.
  worker_not_checked_out: "/shifts",
  shift_reopened: "/shifts",
  worker_en_route: "/shifts",
  // Sólo al comercio (ADR-0015): si había un trabajador asignado sin
  // confirmar, no se le avisa nada — mismo criterio que el backend
  // (`deep_link_for` en notification/domain/value_objects.py).
  shift_not_covered: "/shifts",
  // Invitar a un turno (ADR-0046): cada aviso trae su link; éste es el respaldo.
  shift_invitation: "/my-shifts?tab=invitaciones",
  shift_invitations_unanswered: "/shifts",
  // Sólo para avisos viejos sin `link`: los nuevos traen `/turno/<id>`.
  new_shift_nearby: "/feed",
  // El mismo aviso con un turno urgente (ADR-0054): mismo destino, todavía no es suyo.
  urgent_shift_nearby: "/feed",
  // Se canceló un turno al que estaba postulado: esa postulación ya no figura
  // en ninguna lista suya, lo útil es el Inicio con los otros turnos.
  applied_shift_cancelled: "/feed",
  // Al confirmar un turno se retiraron postulaciones del mismo horario
  // (U123): «Mis turnos», con el confirmado y lo que sigue postulado.
  applications_withdrawn: "/my-shifts",
  chat_message: "/chats",
  review_received: "/profile",
  support_reply: "/support",
  // Al equipo de Oído (ADR-0054): cada aviso trae su link; éste es el respaldo.
  admin_alert: "/admin",
  // Un admin aprobó o rechazó una verificación: el resultado y el motivo se
  // ven en el perfil, donde se vuelve a mandar si hizo falta.
  verification_decided: "/profile",
  verification_reminder: "/profile",
  // Cobro mensual del comercio (ADR-0022): pago, vencimiento, reembolso.
  subscription_paid: "/subscription",
  subscription_expiring: "/subscription",
  subscription_expired: "/subscription",
  subscription_refunded: "/subscription",
};

/** Pantalla que debe abrir una notificación al tocarla. */
export function notificationHref(notification: Notification): string {
  return notification.link || BY_TYPE[notification.type] || "/";
}
