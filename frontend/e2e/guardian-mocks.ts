import type { Page, Route } from "@playwright/test";
import { deContrato } from "./contrato";
import { blockExternalHosts, injectSession, isoEnDias, mockEmptyNotifications, mockWsTicket, setTheme, skipSplash } from "./mocks";

/**
 * Datos y API simulada del guardián de diseño (`guardian-diseno.spec.ts`).
 *
 * Una sola capa para las tres cuentas: parte de las respuestas REALES del
 * backend (`e2e/contrato`) y suma, copiadas de los specs de cada área, las
 * que el contrato todavía no trae (admin, chats, soporte, favoritos, fichas).
 * Todo lo que no se conoce contesta `[]` (GET) o pasa de largo (el resto).
 */
export type Rol = "trabajador" | "comercio" | "admin" | "publico";

const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const haceMin = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

export const ID_TURNO = "shift-1";
/** El que espera que la persona elegida confirme (ADR-0053). */
export const ID_POR_CONFIRMAR = "c4";

/** Un turno del contrato con fechas relativas a hoy (los de contrato están en el pasado). */
const turno = (o: Record<string, unknown> = {}) =>
  deContrato("feed", [
    {
      id: ID_TURNO,
      company_name: "Bar Lavalle",
      position: "mozo",
      status: "publicado",
      start_at: isoEnDias(1, "21:00"),
      end_at: isoEnDias(2, "02:00"),
      ...o,
    },
  ])[0];

const FEED = () => [
  turno({ urgent: true, start_at: isoEnDias(0, "23:00"), end_at: isoEnDias(1, "04:00") }),
  turno({ id: "shift-2", position: "bartender", company_name: "La Vermutería del Pasaje" }),
  turno({ id: "shift-3", position: "cocinero", company_name: "Bodegón Don Pepe", start_at: isoEnDias(2, "12:00"), end_at: isoEnDias(2, "17:00") }),
];

// Los estados de ADR-0053 (plazo para confirmar, salida sin marcar, cancelado con la
// persona ya en el local): van en las mismas pantallas, así el guardián también los mide.
const porConfirmar = () => ({ status: "asignado", worker_profile_id: "wp-1", start_at: isoEnDias(1, "20:00"), end_at: isoEnDias(2, "01:00"), confirm_by: haceMin(-45) });
const yaTermino = () => ({ worker_profile_id: "wp-1", start_at: haceMin(480), end_at: haceMin(180), check_in_at: haceMin(482) });
// «Hubo un problema» (ADR-0057): el turno en pausa mientras Oído lo revisa, visto por cada parte.
const enPausa = (avisa: "persona" | "comercio") => ({ status: "check_out", ...yaTermino(), check_out_at: haceMin(175), problem_open: true, problem_reported_by: avisa, problem_reported_at: haceMin(60), can_report_problem: false });

const MIS_TURNOS_TRABAJADOR = () => [
  turno({ id: "hoy", position: "bartender", status: "confirmado", start_at: isoEnDias(0, "21:00"), end_at: isoEnDias(1, "02:00"), worker_profile_id: "wp-1" }),
  turno({ id: "s1", position: "mozo", status: "confirmado", start_at: isoEnDias(2, "21:00"), end_at: isoEnDias(3, "02:00"), worker_profile_id: "wp-1" }),
  turno({ id: "s2", position: "mozo", status: "pagado", start_at: isoEnDias(-3, "21:00"), end_at: isoEnDias(-2, "02:00"), worker_profile_id: "wp-1" }),
  turno({ id: "s3", position: "mozo", ...porConfirmar() }),
  turno({ id: "s4", position: "mozo", status: "cancelado", ...yaTermino(), unpaid_report_opens_at: haceMin(180) }),
  turno({ id: "s5", position: "mozo", company_name: "Bodegón Don Pepe", ...enPausa("comercio") }),
];

const delEvento = {
  status: "publicado",
  event_id: "evento-guardian",
  event_name: "Cena de fin de año",
  start_at: isoEnDias(0, "23:00"),
  end_at: isoEnDias(1, "04:00"),
};
const PANEL_COMERCIO = () => [
  turno({ id: ID_TURNO, status: "publicado", pending_applicants_count: 2 }),
  turno({ id: "c2", status: "confirmado", worker_profile_id: "wp-1", worker_name: "Sofía Ramírez", start_at: isoEnDias(1, "20:00"), end_at: isoEnDias(2, "01:00") }),
  turno({ id: "c3", status: "finalizado", worker_profile_id: "wp-1", worker_name: "Sofía Ramírez", start_at: isoEnDias(-2, "20:00"), end_at: isoEnDias(-1, "01:00") }),
  turno({ id: ID_POR_CONFIRMAR, worker_name: "Sofía Ramírez", ...porConfirmar() }),
  turno({ id: "c5", status: "check_in", worker_name: "Lucas Medina", ...yaTermino() }),
  turno({ id: "c6", status: "cancelado", worker_name: "Lucas Medina", ...yaTermino(), worker_reported_unpaid_at: haceMin(60) }),
  turno({ id: "c7", worker_name: "Ana Gómez", ...enPausa("persona") }),
  turno({ id: "c8", position: "bachero", status: "no_cubierto" }),
  // Un evento, para la tarjeta que se abre: dos lugares en un puesto y uno cubierto en otro.
  turno({ id: "ev1", position: "bartender", ...delEvento, pending_applicants_count: 2 }),
  turno({ id: "ev2", position: "bartender", ...delEvento }),
  turno({ id: "ev3", position: "cocinero", ...delEvento, status: "confirmado", worker_profile_id: "wp-1", worker_name: "Sofía Ramírez" }),
];

const FOTO = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

const CHATS = [
  { shift_id: "s1", shift_title: "bartender", other_party_name: "Bar Mirasol", other_party_photo: null, last_message: "Dale, te esperamos 19:45 para el armado.", last_message_at: haceMin(0), unread_count: 2 },
  { shift_id: "s2", shift_title: "mozo", other_party_name: "La Vermutería del Pasaje", other_party_photo: null, last_message: "¿Hay que llevar delantal?", last_message_at: haceMin(3000), unread_count: 0 },
];
const MENSAJES = [
  { id: "m1", shift_id: "s1", sender_user_id: "user-2", body: "Hola, ¿venís?", created_at: haceMin(30), read: true },
  { id: "m2", shift_id: "s1", sender_user_id: "user-1", body: "Sí, llego 19:45.", created_at: haceMin(20), read: true },
];

const TICKET = (id: string, subject: string, status: string) => ({
  id, user_id: "u", user_full_name: "Ana Mozo", user_email: "ana@mail.com", user_role: "worker",
  category: "cv_documentos", subject, status, message_count: 2, last_message_at: "2026-11-10T12:20:00-03:00",
  created_at: "2026-11-10T12:00:00-03:00", updated_at: "2026-11-10T12:00:00-03:00",
});
const TICKETS = [TICKET("t1", "No puedo subir mi CV", "abierto"), TICKET("t2", "Me cobraron dos veces", "cerrado")];
const TICKET_DETALLE = {
  ...TICKETS[0],
  references: null,
  messages: [
    { id: "m1", ticket_id: "t1", sender_user_id: "user-1", body: "No me deja subir el PDF.", created_at: "2026-11-10T12:00:00-03:00" },
    { id: "m2", ticket_id: "t1", sender_user_id: "otro", body: "Probá con una foto.", created_at: "2026-11-10T12:20:00-03:00" },
  ],
};

const FAVORITOS = [
  { worker_profile_id: "wp-1", full_name: "Juana Pérez", photo_url: null, rating: 4.5, skills: ["mozo"], is_available: true, events_completed: 3, shifts_together: 2, favorited_at: "2026-08-01T12:00:00-03:00" },
];

const TRABAJADORA = {
  ...deContrato("perfil_trabajador"),
  id: "wp-1", full_name: "Vera Mozo", photo_url: null, city: "Palermo, CABA", skills: ["mozo", "bartender"],
  years_experience: 6, rating: 4.6, events_completed: 12, punctuality_rate: 0.95, level: "plata", is_available: true,
  bio: "Seis años en salón y barra.",
};
const COMERCIO = {
  id: "c-1", user_id: "u-7", owner_full_name: "Julieta Demo", name: "Bar Lavalle", logo_url: null, cover_photo_url: null, category: "bar",
  description: "Bar de barrio con música en vivo los jueves.", address: "Lavalle 1234, CABA", city: "Palermo, CABA", latitude: -34.6, longitude: -58.43,
  capacity: 80, opening_hours: "Lun a sáb de 18 a 2", rating: 4.7, events_published: 23, on_time_payment_rate: 0.96, payments_recorded: 18, late_cancellations: 1,
};

// --- Admin (copiado de admin-suave.spec.ts) ---
const NOMBRES = ["Ana Mozo", "Pepe Bodegón", "Beto Cocina", "Caro Barra", "Dante Salón"];
const USERS = NOMBRES.map((n, i) => ({
  id: `u${i}`, email: `${n.split(" ")[0].toLowerCase()}@mail.com`, full_name: n, role: i % 3 === 1 ? "employer" : "worker",
  status: "active", is_active: true, is_verified: i % 2 === 0, created_at: "2026-10-01T12:00:00Z",
  // «Personas» (2026-12-29): qué hace, dónde, cuándo estuvo y si hay algo que mirar.
  main_skill: [ "mozo", null, "cocinero", "bartender", null ][i], skills: [],
  company_name: i % 3 === 1 ? "Bodegón Don Pepe" : null, company_category: null,
  zone: ["Palermo", "Almagro", "Villa Crespo", "San Telmo", "Caballito"][i],
  last_activity_at: i === 4 ? null : `2026-11-${String(20 - i * 4).padStart(2, "0")}T15:00:00Z`, needs_attention: i % 2 === 1,
}));
const STATS = { total_users: 120, workers: 70, employers: 40, admins: 1, active: 110, suspended: 3, verified: 90, coverage_sample_size: 15, avg_time_to_fill_minutes: 8, pct_filled_under_10_min: 80, shift_assignment_rate_sample_size: 10, shift_assignment_rate_pct: 70, shift_completion_rate_sample_size: 10, shift_completion_rate_pct: 50, application_acceptance_sample_size: 20, application_to_acceptance_rate_pct: 35, no_show_sample_size: 8, no_show_rate_pct: 12.5, worker_completion_repeat_sample_size: 6, worker_completion_repeat_rate_pct: 66, employer_return_30d_sample_size: 4, employer_return_30d_rate_pct: 25, workers_by_skill: { mozo: 34, cocinero: 22, bartender: 14 }, workers_without_skill: 3, needs_attention_count: 2, companies_published_7d: 5 };
const PS = (n: number) => ({ start: "2026-11-14", end: "2026-11-21", shifts_published: n, shifts_covered: n - 2, covered_pct: 80, covered_under_10_min_pct: 60, avg_minutes_to_cover: 12, applications: 40, median_minutes_to_cover: 9, short_notice_covered: 5, short_notice_under_10_min_pct: 50, fulfilled: 6, fulfilled_pct: 90, active_companies: 8, companies_with_covered: 6 });
const WEEKS = Array.from({ length: 6 }, (_, i) => ({ start: `2026-10-${12 + i * 7}`, end: `2026-10-${18 + i * 7}`, in_progress: i === 5, shifts_published: 10 + i, shifts_covered: 8 + i, covered_pct: 80, fulfilled: 6, fulfilled_pct: 85, median_minutes_to_cover: 9, short_notice_covered: 3, short_notice_under_10_min_pct: 50, active_companies: 6, companies_with_covered: 5, signups_workers: 4 + i, signups_companies: 2, signups_by_origin: [] }));
const DETALLE_USUARIO = {
  user: USERS[0],
  identity_status: "no_presentada",
  worker: { city: "Palermo", skills: ["mozo", "bartender"], years_experience: 3, is_available: true, rating: 4.6, events_completed: 12, punctuality_rate: 0.92, cancellations: 1, no_shows: 0, level: "plata" },
  company: null,
  recent_shifts: [1, 2].map((k) => ({ id: `s${k}`, title: "Mozo para cena", position: "mozo", start_at: "2026-10-18T23:00:00Z", status: "finalizado", pay_amount: "25000.00" })),
  tickets: [{ id: "t1", subject: "No me llegan avisos", status: "abierto", created_at: "2026-10-19T12:00:00Z" }],
};
/** Las reseñas de la ficha: una con un comentario largo, una oculta y una sin comentario. */
const RESENAS_DE_PERSONA = [
  { rating: 2, comment: "Llegó tarde y se fue antes de cerrar la caja, así que tuvimos que resolverlo entre los que quedábamos en el salón esa noche." },
  { rating: 1, comment: "Un comentario que no corresponde.", comment_hidden: true, written_by_them: true },
  { rating: 5, comment: null, other_user_id: "u1", other_name: null },
].map((r, i) => ({ id: `r${i}`, shift_id: `s${i}`, written_by_them: false, other_user_id: "u1", other_name: "Bodegón Pepe", comment_hidden: false, created_at: "2026-10-19T12:00:00Z", ...r }));
const DISPONIBLES = [
  { user_id: "u0", full_name: "Ana Mozo", skills: ["mozo", "runner"], zone: "Palermo", available_until: "2026-11-21T20:40:00-03:00", identity_verified: true },
  { user_id: "u2", full_name: "Beto Cocina", skills: ["cocinero"], zone: "Villa Crespo", available_until: "2026-11-21T20:15:00-03:00", identity_verified: false },
];
const VIVO = { available_now: DISPONIBLES, generated_at: "2026-11-21T15:00:00Z", total: 2, urgent: 1, nobody_near: 1, no_shows: 0, shifts: [1, 2].map((k) => ({ id: `l${k}`, title: "Barra", position: "mozo", status: "publicado", start_at: "2026-11-21T22:00:00Z", end_at: "2026-11-22T02:00:00Z", city: "Palermo", company_name: "Bodegón Pepe", urgent: k === 1, notified_count: k === 1 ? 0 : 12, published_at: "2026-11-21T14:00:00Z", minutes_open: 25 * k, applications: k, nearby_available: k === 1 ? [{ user_id: "u0", distance_km: 0.6, same_position: true }, { user_id: "u2", distance_km: 2.1, same_position: false }] : [] })) };
const LEADS = [1, 2].map((k) => ({ id: `ld${k}`, osm_ref: `n${k}`, name: `Bar ${k}`, kind: "restaurante", barrio: "Palermo", latitude: -34.5, longitude: -58.4, address: "Thames 1234", phone: "+5411", website: null, instagram: "@bar", email: null, status: "nuevo", notes: "", priority: 1, contacted_at: null, updated_at: null }));
const PENDIENTES = ["Ana", "Beto"].map((n, i) => ({ claim_id: `c${i}`, user_id: `u${i}`, claim_type: "documento_verificado", full_name: `${n} Prueba`, company_name: null, submitted_at: "2026-10-20T12:00:00Z", evidences: [] }));


// --- Admin: embudo, «Hoy» y servicios (copiado de admin-embudo-inactivos-hoy.spec.ts y admin-servicios.spec.ts) ---
export const GENTE_POR_ZONA = {
  people: 9, with_push: 5,
  zones: [
    { zone: "Palermo, CABA", people: 6, with_push: 4, skills: [{ skill: "mozo", people: 4, with_push: 3 }, { skill: "bachero", people: 3, with_push: 1 }] },
    { zone: "San Isidro, Buenos Aires", people: 2, with_push: 0, skills: [{ skill: "mozo", people: 2, with_push: 0 }] },
    { zone: null, people: 1, with_push: 1, skills: [{ skill: "mozo", people: 1, with_push: 1 }] },
  ],
};
const HOY = { signups_workers: 3, signups_companies: 1, shifts_published: 5, shifts_covered: 2, applications: 9, unconfirmed_accounts: 14 };
const paso = (key: string, count: number, prev: number | null, altas: number) => ({
  key, count, pct_of_previous: prev ? (count / prev) * 100 : null, pct_of_signups: altas === 0 ? null : (count / altas) * 100,
});
const serie = (keys: string[], counts: number[]) => keys.map((k, i) => paso(k, counts[i], i === 0 ? null : counts[i - 1], counts[0]));
const rama = (keys: string[], counts: number[], perfil: number, altas: number) => keys.map((k, i) => paso(k, counts[i], perfil, altas));
const w = [9, 7, 7, 3, 2];
const e = [8, 7, 6, 2, 1];
const EMBUDO = {
  days: 7, start: "2026-12-13T03:00:00Z", end: "2026-12-20T03:00:00Z",
  workers: serie(["signups", "email_confirmed", "profile_complete", "first_application", "first_shift_confirmed"], w),
  employers: serie(["signups", "email_confirmed", "profile_created", "first_shift_published", "first_shift_covered"], e),
  workers_verification: rama(["identity_submitted", "identity_verified"], [5, 4], w[2], w[0]),
  employers_verification: rama(["verification_submitted", "verified"], [5, 4], e[2], e[0]),
};
const medicion = (nombre: string, porcentaje: number, semaforo: string, detalle: string) => ({ nombre, porcentaje, detalle, al_tope: "se corta hasta el mes que viene; no cobra", semaforo });
const servicio = (clave: string, nombre: string, semaforo: string, mediciones: unknown[], extra: Record<string, unknown> = {}) => ({
  clave, nombre, para_que: "Para algo", plan: "Gratis", panel_url: `https://panel.example/${clave}`, medido: true, que_mirar: "", semaforo, mediciones, ...extra,
});
const SERVICIOS = {
  aviso_porcentaje: 80, critico_porcentaje: 95,
  servicios: [
    servicio("neon", "Neon", "rojo", [medicion("Neon, espacio de la base", 41, "verde", "420 de 1024 MB"), medicion("Neon, horas de cómputo", 96.4, "rojo", "96.4 de 100 horas")]),
    servicio("resend", "Resend", "amarillo", [medicion("Mails de hoy", 82, "amarillo", "78 de 95 mails de hoy")]),
    servicio("cloudflare", "Cloudflare", "a_mano", [], { medido: false, que_mirar: "Los pedidos del mes del Worker." }),
  ],
  // El almanaque de vencimientos (2026-12-26): hoy es el 13 de enero de 2027. Hay un día
  // con dos fichas (una de marca y una con la inicial, en dólares y en pesos), uno que
  // cae hoy, uno que ya pasó (apagado y con tilde) y un recordatorio sin importe.
  hoy: "2027-01-13", almanaque_desde: "2026-01-01", almanaque_hasta: "2029-01-31",
  vencimientos: [
    { id: "v2", servicio: "Neon", concepto: "Base de datos", vence: "2026-11-13", nota: null, importe: "5.00", moneda: "USD", repite: "mensual", proximo: "2027-01-13", dias: 0, semaforo: "rojo",
      fechas: ["2026-11-13", "2026-12-13", "2027-01-13", "2027-02-13", "2027-03-13"] },
    { id: "v1", servicio: "NIC Argentina", concepto: "Dominio oido.com.ar", vence: "2027-01-18", nota: "Se renueva con la clave fiscal", importe: "9800.00", moneda: "ARS", repite: "anual", proximo: "2027-01-18", dias: 5, semaforo: "rojo",
      fechas: ["2027-01-18", "2028-01-18", "2029-01-18"] },
    { id: "v3", servicio: "Cloudflare", concepto: "La web", vence: "2026-12-18", nota: null, importe: "6.20", moneda: "USD", repite: "mensual", proximo: "2027-01-18", dias: 5, semaforo: "rojo",
      fechas: ["2026-12-18", "2027-01-18", "2027-02-18", "2027-03-18"] },
    { id: "v4", servicio: "Resend", concepto: "Revisar el plan", vence: "2027-02-04", nota: null, importe: null, moneda: "USD", repite: "no", proximo: "2027-02-04", dias: 22, semaforo: "amarillo",
      fechas: ["2027-02-04"] },
    { id: "v5", servicio: "Render", concepto: "Servidor", vence: "2026-10-05", nota: null, importe: "7.00", moneda: "USD", repite: "mensual", proximo: "2027-02-05", dias: 23, semaforo: "amarillo",
      fechas: ["2026-10-05", "2026-11-05", "2026-12-05", "2027-01-05", "2027-02-05", "2027-03-05"] },
  ],
};

const ME: Record<Exclude<Rol, "publico">, () => unknown> = {
  trabajador: () => deContrato("auth_me_worker"),
  comercio: () => deContrato("auth_me_employer", { full_name: "Julieta Demo" }),
  admin: () => deContrato("auth_me_admin"),
};

/**
 * Las listas que se vacían en la variante «vacía» de una pantalla (`vacio: true` en
 * `PANTALLAS`): así el guardián mide también los estados vacíos (una sola acción en
 * tomate, contraste, y que digan qué hacer). Lo demás (la sesión, el perfil) sigue igual.
 */
/** Un aviso de problema sin resolver, como lo lista `GET /admin/shift-problems`. */
const PROBLEMAS = () => [
  {
    shift_id: "c7",
    title: null,
    position: "mozo",
    status: "check_out",
    start_at: haceMin(480),
    end_at: haceMin(180),
    pay_amount: "48000.00",
    company_name: "Bar Lavalle",
    company_user_id: "u1",
    worker_name: "Ana Gómez",
    worker_user_id: "u0",
    check_in_at: haceMin(482),
    check_out_at: haceMin(175),
    check_out_by: "comercio",
    reported_at: haceMin(60),
    reported_by: "persona",
    reason: "me_mandaron_antes",
    reason_label: "Me mandaron a casa antes de terminar",
    ticket_id: "t1",
    respond_by: haceMin(-47 * 60),
    closes_alone_at: haceMin(-(7 * 24 - 1) * 60),
  },
];

/** Una llegada avisada sin ubicación que el comercio no contestó (`GET /admin/arrival-reviews`, ADR-0061). */
export const LLEGADAS_SIN_CONFIRMAR = () => [
  {
    shift_id: "c9",
    title: null,
    position: "bartender",
    status: "confirmado",
    start_at: haceMin(150),
    end_at: haceMin(-330),
    company_name: "Bar Lavalle",
    company_user_id: "u1",
    worker_name: "Ana Gómez",
    worker_user_id: "u0",
    worker_arrival_reports: 2,
    reported_at: haceMin(155),
    declined_at: null,
    review_since: haceMin(30),
    closes_alone_at: haceMin(-(7 * 24 * 60 - 30)),
  },
];

const VACIABLES: RegExp[] = [
  /^\/shifts\/(feed|mine|me)$/,
  /^\/applications\/mine$/,
  /^\/applications\/shifts\//,
  /^\/shifts\/[^/]+\/candidates$/,
  /^\/favorites$/,
  /^\/chats$/,
  /^\/support\/tickets(\/mine)?$/,
  /^\/admin\/(leads|users|shift-problems|arrival-reviews)$/,
  /^\/identity\/claims\/pending$/,
];

/** Los locales del comercio (ADR-0063): uno en cada estado. */
const local = (id: string, name: string, address: string, status: string, extra: Record<string, unknown> = {}) => ({
  id, name, address, city: `${name}, CABA`, latitude: -34.587, longitude: -58.43, is_main: false,
  status, rejection_reason: null, reviewed_at: null, created_at: haceMin(900), updated_at: haceMin(60), ...extra,
});
const LOCALES = () => [
  local("l1", "Palermo", "Thames 1810", "validado", { is_main: true }),
  local("l2", "Colegiales", "Conde 1002", "en_revision"),
  local("l3", "Chacarita", "Av. Corrientes 6271", "rechazado", { rejection_reason: "La dirección está incompleta" }),
];
// Uno listo y uno esperando la constancia (los listos primero).
const LOCALES_PENDIENTES = () => ({
  total: 1,
  waiting_verification: 1,
  items: ["Colegiales", "Chacarita"].map((name, i) => ({
    ...local(`lp${i}`, name, i ? "Av. Corrientes 6271" : "Conde 1002", "en_revision"),
    company_id: `c-${i}`, company_user_id: "u1", company_name: "La Esquina", business_verified: i === 0, company_validated_locations: i,
  })),
});

/** Quién llama: decide qué contesta cada endpoint (`/shifts/me`, el panel, etc.). */
function contestar(rol: Rol, route: Route, vacio = false) {
  const req = route.request();
  const url = new URL(req.url());
  const ruta = url.pathname.replace(/^.*\/api\/v1/, "");
  const metodo = req.method();
  if (metodo !== "GET") {
    // Las escrituras no pasan en una recorrida de sólo lectura: se aceptan sin efecto.
    return route.fulfill(json({}));
  }
  const ok = (b: unknown) => route.fulfill(json(b));
  if (vacio && VACIABLES.some((r) => r.test(ruta))) return ok([]);
  if (vacio && ruta === "/admin/live-shifts") return ok({ ...VIVO, total: 0, urgent: 0, nobody_near: 0, shifts: [], available_now: [] });
  if (vacio && ruta === "/admin/servicios") return ok({ ...SERVICIOS, vencimientos: [] });
  if (vacio && ruta === "/admin/leads/summary") return ok({ counts: { nuevo: 0, contactado: 0, visitado: 0, interesado: 0, alta: 0, descartado: 0 }, total: 0 });

  if (ruta === "/auth/me") return rol === "publico" ? route.fulfill(json(deContrato("error_401_sin_sesion"), 401)) : ok(ME[rol]());
  if (ruta === "/auth/2fa") return ok({ enabled: true, enabled_at: null, recovery_codes_left: 8 });
  if (ruta === "/auth/guest") return ok({ enabled: false });
  if (ruta === "/shifts/feed") return ok(FEED());
  if (ruta === "/shifts/mine") return ok(MIS_TURNOS_TRABAJADOR());
  if (ruta === "/shifts/publish-rules") return ok({ locales_validados_obligatorio: false });
  if (ruta === "/shifts/me") return ok(PANEL_COMERCIO());
  if (ruta === "/shifts/invitations/mine") return ok([]);
  if (ruta === `/shifts/${ID_TURNO}` || /^\/shifts\/[a-z0-9-]+$/.test(ruta) && !["/shifts/events"].includes(ruta)) {
    const id = ruta.split("/").pop();
    return ok(turno({ id, company_id: "c-1", status: "publicado", ...(id === ID_POR_CONFIRMAR ? porConfirmar() : {}) }));
  }
  if (/^\/shifts\/[^/]+\/public$/.test(ruta)) return ok(deContrato("turno_publico"));
  if (/^\/shifts\/[^/]+\/candidates$/.test(ruta)) return ok(deContrato("candidatos_recomendados"));
  if (/^\/applications\/shifts\//.test(ruta)) {
    // Con la elegida todavía sin confirmar, la otra persona ya tiene un turno a esa hora.
    const espera = ruta.endsWith(`/${ID_POR_CONFIRMAR}`);
    return ok(
      deContrato("postulantes", [
        { full_name: "Sofía Ramírez", ...(espera ? { status: "aceptada", worker_profile_id: "wp-1" } : {}) },
        { application_id: "application-3", worker_profile_id: "wp-3", full_name: "Lucas Medina", ocupado_a_esa_hora: espera },
      ])
    );
  }
  if (ruta === "/applications/mine") return ok(deContrato("postulaciones_mias"));
  if (ruta === "/workers/me/profile") return ok(TRABAJADORA);
  if (ruta === "/workers/me/available-now") return ok({ is_available_now: false });
  if (/^\/workers\/[^/]+$/.test(ruta)) return ok(TRABAJADORA);
  if (ruta === "/companies/me/locations") return ok(vacio ? [] : LOCALES());
  if (ruta === "/admin/locations/pending/summary") return ok({ total: vacio ? 0 : 1, waiting_verification: vacio ? 0 : 1 });
  if (ruta === "/admin/locations/pending") return ok(vacio ? { total: 0, waiting_verification: 0, items: [] } : LOCALES_PENDIENTES());
  if (ruta === "/companies/me/profile") return ok(deContrato("perfil_comercio", { name: "Bar Lavalle" }));
  if (/^\/companies\/[^/]+$/.test(ruta)) return ok(COMERCIO);
  if (/^\/reviews\//.test(ruta)) return ok([]);
  if (ruta === "/identity/me") return ok({ user_id: "u", assurance_level: "L0", identidad_verificada: false, claims: [] });
  if (ruta === "/subscription") return ok(deContrato("suscripcion_comercio"));
  if (ruta === "/subscription/plans") return ok(deContrato("planes"));
  if (ruta === "/favorites") return ok(FAVORITOS);
  if (ruta === "/chats") return ok(CHATS);
  if (/^\/chats\/[^/]+\/messages$/.test(ruta)) return ok(MENSAJES);
  if (ruta === "/support/tickets/mine") return ok(TICKETS);
  if (/^\/support\/tickets\/[^/]+$/.test(ruta)) return ok(TICKET_DETALLE);
  if (ruta === "/support/tickets") return ok(TICKETS.map((t) => ({ ...t, user_name: "Ana" })));
  if (ruta === "/notifications") return ok(deContrato(rol === "comercio" ? "avisos_comercio" : "avisos_trabajador"));

  // Admin
  if (ruta === "/admin/stats") return ok(STATS);
  if (ruta === "/admin/today-numbers") return ok(HOY);
  if (ruta === "/admin/funnel") return ok(EMBUDO);
  if (ruta === "/admin/servicios") return ok(SERVICIOS);
  if (ruta === "/identity/claims/pending/summary") return ok({ total: 2, oldest_submitted_at: "2026-10-20T12:00:00Z", waiting_application: 1 });
  if (ruta === "/admin/today") return ok({ urgent_uncovered: 2, no_shows_today: 1, open_problems: 1 });
  if (ruta === "/admin/shift-problems") return ok(PROBLEMAS());
  if (ruta === "/admin/arrival-reviews") return ok(LLEGADAS_SIN_CONFIRMAR());
  if (ruta === "/admin/users") return ok(USERS);
  if (/^\/admin\/users\/[^/]+$/.test(ruta)) return ok(DETALLE_USUARIO);
  if (/^\/admin\/users\/[^/]+\/reviews$/.test(ruta)) return ok(RESENAS_DE_PERSONA);
  if (ruta === "/admin/period-metrics") return ok({ days: 7, current: PS(10), previous: PS(8), signups_by_origin: [{ origin: "instagram", workers: 3, companies: 1, total: 4 }] });
  if (ruta === "/admin/weekly-metrics") return ok({ weeks: WEEKS });
  if (ruta === "/admin/people-by-zone") return ok(GENTE_POR_ZONA);
  if (ruta === "/admin/subscription-stats") return ok({ mrr_ars: "150000", total_companies: 40, companies_by_plan: { inicial: 30, pro: 10 }, companies_at_plan_limit: 2, billing_enabled: false, companies_with_chosen_plan: { inicial: 3 }, committed_companies: 3, committed_mrr_ars: "45000" });
  if (ruta === "/admin/live-shifts") return ok(VIVO);
  if (ruta === "/admin/leads") return ok(LEADS);
  if (ruta === "/admin/leads/summary") return ok({ counts: { nuevo: 14, contactado: 3, visitado: 0, interesado: 1, alta: 0, descartado: 2 }, total: 20 });
  if (ruta === "/identity/claims/pending") return ok(PENDIENTES);
  return ok([]);
}

export async function prepararGuardian(page: Page, rol: Rol, tema: "light" | "dark", { vacio = false } = {}) {
  await setTheme(page, tema);
  if (rol !== "publico") await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockWsTicket(page);
  await page.route("**/api/v1/**", (r) => contestar(rol, r, vacio));
  await mockEmptyNotifications(page);
}
export { FOTO };
