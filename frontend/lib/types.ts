export type UserRole = "worker" | "employer" | "admin";

export type WorkerSkill =
  | "mozo"
  | "bartender"
  | "barista"
  | "runner"
  | "cocinero"
  | "cajero"
  | "recepcionista"
  | "personal_eventos"
  | "ayudante_cocina"
  | "personal_salon"
  // Sumados el 2026-12-11 (espeja `WorkerSkill` del backend).
  | "bachero"
  | "parrillero"
  | "pizzero"
  | "pastelero"
  | "panadero"
  | "sushiman"
  | "ayudante_barra"
  | "sommelier"
  | "encargado_salon"
  | "maestranza";

/**
 * Los puestos en el orden en que se muestran (al publicar, en el perfil, en
 * Buscar): el salón, la barra, la cocina y lo demás. Desde el 2026-12-11 son
 * 20 y van agrupados; antes eran 10 en el orden en que se fueron sumando.
 */
export const WORKER_SKILLS: WorkerSkill[] = [
  // Salón
  "mozo",
  "runner",
  "personal_salon",
  "encargado_salon",
  "recepcionista",
  "cajero",
  // Barra
  "bartender",
  "ayudante_barra",
  "barista",
  "sommelier",
  // Cocina
  "cocinero",
  "ayudante_cocina",
  "parrillero",
  "pizzero",
  "pastelero",
  "panadero",
  "sushiman",
  "bachero",
  // Otros
  "personal_eventos",
  "maestranza",
];

export const SKILL_LABELS: Record<WorkerSkill, string> = {
  mozo: "Mozo/a",
  bartender: "Bartender",
  barista: "Barista",
  runner: "Runner",
  cocinero: "Cocinero/a",
  cajero: "Cajero/a",
  recepcionista: "Recepcionista",
  personal_eventos: "Personal de eventos",
  ayudante_cocina: "Ayudante de cocina",
  personal_salon: "Personal de salón",
  bachero: "Bachero/a",
  parrillero: "Parrillero/a",
  pizzero: "Pizzero/a",
  pastelero: "Pastelero/a",
  panadero: "Panadero/a",
  sushiman: "Sushiman",
  ayudante_barra: "Ayudante de barra",
  sommelier: "Sommelier",
  encargado_salon: "Encargado/a de salón",
  maestranza: "Maestranza y limpieza",
};

export type ShiftStatus =
  | "borrador"
  | "publicado"
  | "buscando_personal"
  | "asignado"
  | "confirmado"
  | "en_camino"
  | "check_in"
  | "trabajando"
  | "check_out"
  | "finalizado"
  | "pagado"
  | "cancelado"
  // ADR-0015: el SISTEMA resuelve solo un turno cuyo período de gracia
  // después de `start_at` se agotó sin llegar a `confirmado` — nunca una
  // persona. Terminal, distinto de `cancelado` a propósito: no hay nadie a
  // quien reclamarle, y la etiqueta no debe sugerir que sí lo hay.
  | "no_cubierto";

export const STATUS_LABELS: Record<ShiftStatus, string> = {
  borrador: "Borrador",
  publicado: "Publicado",
  buscando_personal: "Buscando personal",
  asignado: "Asignado",
  confirmado: "Confirmado",
  en_camino: "En camino",
  check_in: "Llegada marcada",
  trabajando: "Trabajando",
  check_out: "Salida marcada",
  finalizado: "Finalizado",
  pagado: "Pagado",
  cancelado: "Cancelado",
  no_cubierto: "No cubierto",
};

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  status: string;
  is_verified: boolean;
  /** El email está sin confirmar y el mail de confirmación ya le salió:
   * hasta que confirme no puede publicar ni postularse (el servidor responde
   * 403 `email_not_confirmed`). En falso con `is_verified` en falso, el mail
   * todavía no le pudo salir y no se la frena. */
  email_confirmation_required?: boolean;
  /** Sólo en `/auth/me`: admin sin la verificación en dos pasos activada
   * (ADR-0023). Con eso la sesión sólo puede ir al alta. */
  two_factor_setup_required?: boolean;
  /** Sólo en `/auth/me`: los términos cambiaron desde lo último que aceptó;
   * la app le pide aceptar la versión vigente (`components/TerminosNuevos`). */
  terms_acceptance_required?: boolean;
  /** Cuenta de prueba (ADR-0049): sólo se cruza con otras de prueba, y la app
   * no la mide en PostHog. */
  is_test_account?: boolean;
}

export interface Shift {
  id: string;
  company_id: string;
  position: WorkerSkill;
  quantity: number;
  start_at: string;
  end_at: string;
  pay_amount: string;
  currency: string;
  tips: boolean;
  /** "Perso"/comida de personal incluida (beneficio del turno, como `tips`). */
  meal: boolean;
  dress_code: string | null;
  urgent: boolean;
  address: string | null;
  city: string | null;
  /** En qué local del comercio es el turno (ADR-0063). `null` en un evento en
   *  otro lugar y en los turnos de antes de que existieran los locales. Un
   *  servidor anterior no lo manda. */
  location_id?: string | null;
  latitude: number | null;
  longitude: number | null;
  title: string | null;
  description: string | null;
  status: ShiftStatus;
  worker_profile_id: string | null;
  // "Va en camino": última posición del trabajador viajando al turno. `null`
  // salvo mientras efectivamente va en camino — el backend la borra al llegar
  // y en toda transición que lo desasigne. No es un historial: cada reporte
  // pisa al anterior.
  en_route_latitude: number | null;
  en_route_longitude: number | null;
  en_route_at: string | null;
  check_in_latitude: number | null;
  check_in_longitude: number | null;
  check_in_at: string | null;
  check_out_latitude: number | null;
  check_out_longitude: number | null;
  check_out_at: string | null;
  /** Quién marcó la salida si no fue la persona (ADR-0053): el comercio («Ya se
   *  fue») u Oído, a las 12 horas. Ahí `check_out_at` es cuándo se marcó. */
  check_out_by?: "comercio" | "oido" | null;
  paid_at: string | null;
  // «¿Ya cobraste?» (2026-11-27): lo que dijo la persona asignada del cobro de
  // un turno terminado. Sólo llegan al comercio dueño y a la persona asignada
  // (a cualquier otra vista, `null`). `unpaid_report_opens_at`: desde cuándo la
  // persona puede avisar que no cobró; `null` si el turno no terminó.
  worker_confirmed_paid_at?: string | null;
  worker_reported_unpaid_at?: string | null;
  unpaid_report_opens_at?: string | null;
  // «Hubo un problema» (ADR-0057): una de las dos partes avisó que el turno
  // salió mal. Mientras `problem_open` el turno está en pausa: no se cierra ni
  // se cancela. Sólo llegan a las dos partes; el motivo no viaja acá.
  problem_reported_at?: string | null;
  problem_reported_by?: QuienAviso | null;
  problem_resolved_at?: string | null;
  problem_resolution?: ResultadoDeProblema | null;
  problem_open?: boolean | null;
  can_report_problem?: boolean | null;
  // No-show (ADR-0007): registro auditable de cuándo/quién fue marcado
  // ausente antes de que el turno se reabra a `buscando_personal`.
  no_show_at: string | null;
  last_no_show_worker_profile_id: string | null;
  // Publicación masiva para un evento (catering, boda, etc.): turnos que
  // comparten `event_id` se publicaron juntos desde /shifts/new-event.
  event_id: string | null;
  event_name: string | null;
  /** Cuántos lugares iguales abiertos hay contando éste (ADR-0064); `null` si
   *  no es de un evento. Lo traen el listado y el detalle. */
  equal_places_open?: number | null;
  created_at: string | null;
  // Turno reofrecido (U080): se reabrió con el horario ya empezado y se
  // ofrece como urgente hasta `end_at`. Mientras nadie marcó la llegada, el
  // backend manda el valor por hora (`hourly_pay_amount`); al marcarla queda
  // fijo `prorated_pay_amount` (sólo lo reciben el comercio dueño y la
  // persona asignada). Qué mostrar lo decide `payView` (`lib/pay.ts`).
  reoffered_at?: string | null;
  hourly_pay_amount?: string | null;
  prorated_pay_amount?: string | null;
  /** Cuándo confirmó quien tiene el turno ahora (sólo para las partes). */
  confirmed_at?: string | null;
  /** Desde cuándo se espera a quien tiene el turno: el inicio o, si lo tomó
   *  con el turno ya empezado, el momento en que confirmó (`Shift.expected_from`
   *  en el backend; sólo para las partes). Un servidor anterior no lo manda. */
  expected_from?: string | null;
  /** Hasta cuándo puede confirmar quien fue elegido y no contestó todavía
   *  (ADR-0053; sólo para las partes). `null` en cualquier otro estado. */
  confirm_by?: string | null;
  /** Cuándo se publicó: el empujón del panel mide desde acá (ADR-0046). */
  published_at?: string | null;
  /** Puntualidad real (sólo para las partes): la llegada la marcó el comercio
   *  («Ya llegó») y qué dijo, a horario (`true`) o tarde (`false`). */
  arrival_marked_by_company_at?: string | null;
  arrival_on_time?: boolean | null;
  /** Llegada avisada sin ubicación (ADR-0061, sólo para las partes): cuándo
   *  avisó la persona que llegó y si, por falta de respuesta del comercio, lo
   *  está revisando el equipo de Oído. Ver `lib/llegada-avisada.ts`. */
  arrival_reported_at?: string | null;
  arrival_in_review?: boolean | null;
  /** El comercio dijo «Todavía no llegó» cuando ya no quedaba tiempo para
   *  borrar el aviso sin dejarla ausente: decide el equipo de Oído. */
  arrival_declined_at?: string | null;
  /** Hasta cuándo el comercio no puede marcar «No se presentó» porque acaba
   *  de decir «Todavía no llegó»: el rato que tiene la persona para marcar la
   *  llegada o avisar de nuevo. */
  no_show_blocked_until?: string | null;
  /** ADR-0047 (sólo para las partes): lo que respondió el comercio a «¿Llegó
   *  a horario?» al cerrar sin llegada marcada, y si todavía le toca. */
  arrival_on_time_at_close?: boolean | null;
  asks_arrival_at_close?: boolean | null;
  arrival_late_minutes?: number | null;
  /** Sólo en el panel del comercio (`GET /shifts/me`), en los terminados: la
   *  calificación que ya dejó. `null`: falta. Sin el campo, no se sabe. */
  my_review?: MyReview | null;
  /** En los terminados: hasta cuándo se puede calificar (14 días desde que
   *  terminó). */
  review_closes_at?: string | null;
  /** El comercio lo puede corregir: mientras nadie esté asignado. */
  is_editable?: boolean;
  /** Reconfirmación antes del turno (ADR-0031, P3; sólo para las partes).
   *  A la persona: tiene una pregunta «¿Seguís disponible?» sin contestar. */
  reconfirmation_pending?: boolean | null;
  /** Cuándo contestó «Sí, sigo disponible». */
  reconfirmed_at?: string | null;
  /** Cuándo se le avisó al comercio que la persona no contestó. */
  no_reconfirm_alert_sent_at?: string | null;
  /** Cancelar ahora es avisar con tiempo: no suma una cancelación. `null` si
   *  la reconfirmación está apagada o el turno no está confirmado. */
  cancel_with_notice?: boolean | null;
  /** Carril urgente (ADR-0034): postularse ahora compromete («Puedo ir ya»). */
  apply_commits: boolean;
  company_name: string | null;
  company_logo_url: string | null;
  /** Foto del local (fachada/salón). Opcional: mocks y respuestas viejas no la traen. */
  company_cover_url?: string | null;
  /** Sólo llega en `/shifts/me` (el panel del propio comercio): el backend no
   *  lo manda en el feed ni en `/shifts/mine`, que los leen trabajadores. */
  worker_name?: string | null;
  /** Postulaciones PENDIENTES del turno. Como `worker_name`: sólo llega en
   *  `/shifts/me` (el comercio dueño); el feed, el turno público y las rutas
   *  del trabajador no la mandan. Sin dato (`null`/ausente) no se muestra. */
  pending_applicants_count?: number | null;
  /** De esas, cuántas se pueden elegir ya (con la verificación obligatoria,
   *  sólo las de quien verificó su identidad). Sólo en `/shifts/me`. */
  eligible_applicants_count?: number | null;
  /** Invitaciones a este turno (ADR-0046), sólo en `/shifts/me`. */
  invitations_waiting_count?: number | null;
  invitations_declined_count?: number | null;
  invitations_expired_count?: number | null;
  /** Lo cubrió alguien que aceptó una invitación. */
  covered_by_invitation?: boolean | null;
  /** A cuánta gente se le avisó (ADR-0054): cerca, con el puesto y libre a esa
   *  hora. `0`: buscó, también más lejos, y no había nadie. Sin el dato no se
   *  sabe. Sólo para el comercio dueño; qué decir lo resuelve `lib/alcance.ts`. */
  notified_count?: number | null;
  /** De esas personas, cuántas estaban «Disponible ahora» (ADR-0059); el resto
   *  es gente de la zona. Sin el dato (turnos de antes) se dice sólo el total. */
  notified_live_count?: number | null;
  /** Cuándo lo marcó urgente Oído, porque empezaba pronto. `null` si no es
   *  urgente o si lo marcó el comercio. Sólo para el comercio dueño. */
  urgent_at?: string | null;
  /** Pago de referencia (ADR-0012): dónde cae el pago por hora de este turno
   *  respecto de lo típico para ese puesto en esa ciudad. `null` cuando no
   *  hay con qué comparar (muestra insuficiente, sin ciudad) — ahí no se
   *  muestra nada, nunca se inventa una referencia. */
  pay_band?: "por_encima" | "tipico" | "por_debajo" | null;
  // ADR-0011: claim `negocio_verificado` del dueño del comercio. Sin flujo
  // de envío/revisión de evidencias de negocio todavía, así que hoy es
  // `false` para todos — el campo ya está listo para cuando exista.
  company_verified: boolean;
}

/** Campos parciales de `POST /shifts/parse-text` (P2, auditoría de
 * producto 2026-08-10): PRECARGA el wizard de `/shifts/new`, cualquiera
 * puede venir `null` cuando la IA no pudo inferirlo — el comercio revisa y
 * confirma cada paso a mano, esto nunca publica un turno directo. */
export interface ParsedShiftDraft {
  position: WorkerSkill | null;
  start_at: string | null;
  end_at: string | null;
  pay_amount: string | null;
  urgent: boolean;
  meal: boolean;
  tips: boolean;
  dress_code: string | null;
  /** Qué campos obligatorios no alcanzó a definir el texto, ya en palabras
   *  ("a qué hora termina"). Lo calcula el backend en código, no la IA. */
  missing?: string[];
  /** Qué DEDUJO la interpretación y el texto no decía tal cual ("Entendí
   *  18:00 (dijiste "a las 6")", "Calculé el fin: 01:00 del día siguiente (6
   *  horas)"). Frases fijas armadas por el backend, para el chequeo previo. */
  assumptions?: string[];
  /** Sólo cuando lo manda el asistente general (`/assistant`): una línea de
   *  contexto para el chequeo previo («Armé un borrador igual a tu turno
   *  de…», en `repetir_turno`) y de qué turno propio salió. */
  aviso?: string | null;
  /** El día que el texto nombró («AAAA-MM-DD»), aunque no haya dicho la hora. */
  dia_nombrado?: string | null;
  repeated_from_shift_id?: string | null;
}

/** Un rol dentro de un evento (`crear_evento`) — mismo par que una fila del
 * formulario de /shifts/new-event, sin `payAmount` propio: el asistente
 * comparte un único `pay_amount` para todos los roles del evento. */
export interface AssistantEventRole {
  position: WorkerSkill;
  quantity: number;
  /** Desde 2026-12-19 cada rol trae su horario y su pago ya resueltos (los
   *  del evento si el pedido los dio una sola vez, o los propios si dijo
   *  otros), qué le falta y qué se dedujo. */
  start_at?: string | null;
  end_at?: string | null;
  pay_amount?: string | null;
  missing?: string[];
  assumptions?: string[];
}

/** Respuesta de `POST /assistant/query` (asistente general del panel del
 * comercio, pedido de Julieta: "que entienda si es un evento, un turno, y
 * toda la app"). Un único intent viene con datos poblados; el resto queda
 * en `null` — el frontend rama por `intent` (ver `AIAssistantBar.tsx`). */
export interface AssistantQueryResponse {
  intent:
    | "crear_turno"
    | "crear_evento"
    | "consultar_turnos"
    | "buscar_candidatos"
    | "ver_postulantes"
    | "consultar_verificacion"
    | "repetir_turno"
    | "desconocido"
    | "fuera_de_tema";
  message: string | null;
  /** Cuántas consultas le quedan hoy a la cuenta, ya descontada esta. */
  remaining_today?: number | null;
  /** `crear_turno`, `crear_evento` y `repetir_turno`: qué falta definir y qué
   *  dedujo el asistente, para el chequeo previo (ver `ParsedShiftDraft`). */
  missing?: string[] | null;
  assumptions?: string[] | null;
  // `crear_turno` y `repetir_turno` (borrador con los datos del turno
  // original y la fecha nueva; nunca se publica solo)
  position: WorkerSkill | null;
  start_at: string | null;
  end_at: string | null;
  pay_amount: string | null;
  urgent: boolean | null;
  meal: boolean | null;
  tips: boolean | null;
  dress_code: string | null;
  // `crear_evento` (comparte start_at/end_at/pay_amount/urgent/meal/tips/
  // dress_code de arriba)
  event_positions: AssistantEventRole[] | null;
  // `consultar_turnos`
  query_summary: string | null;
  query_count: number | null;
  query_tab: string | null;
  // `buscar_candidatos`
  search_position: WorkerSkill | null;
  // `ver_postulantes`
  matched_shift_id: string | null;
  // `repetir_turno`: de qué turno propio salió el borrador
  repeated_from_shift_id?: string | null;
  // `consultar_verificacion`
  verification_full_name: string | null;
  verification_verified: boolean | null;
}

/** Respuesta de `POST /assistant/worker-query` (asistente del trabajador,
 * pedido de Julieta: "búscame un turno en palermo a menos de 2 kilómetros
 * para hoy tanto para mozo barista y cajero"). A diferencia del asistente
 * del comercio, esto son SIEMPRE filtros estructurados, nunca resultados ya
 * resueltos — el frontend arma la búsqueda con esto (zona -> lat/lng con la
 * tabla de barrios de `lib/locations.ts`, radio, fecha) y la ejecuta contra
 * `GET /shifts/feed`, que ya sabe rankear/filtrar por distancia. */
export interface WorkerAssistantQueryResponse {
  intent: "buscar_turnos" | "desconocido" | "fuera_de_tema";
  message: string | null;
  /** Cuántas consultas le quedan hoy a la cuenta, ya descontada esta. */
  remaining_today?: number | null;
  positions: WorkerSkill[] | null;
  zone_name: string | null;
  radius_km: number | null;
  /** "fecha": un día puntual ("estoy libre el sábado"), que viene en `date`. */
  date_filter: "hoy" | "fecha" | "todos" | null;
  /** Día pedido (YYYY-MM-DD), calculado por el backend. Con "hoy" también viene. */
  date?: string | null;
}

/** `GET /assistant/quota` y `/assistant/worker-quota`: sólo leen. */
export interface AssistantQuota {
  remaining_today: number;
  daily_limit: number;
}

/** Resultado de `POST /shifts/events`: `requested` vs. `shifts.length` —
 *  si son distintos, el plan del comercio se quedó sin cupo a mitad de
 *  camino (publicación parcial). */
export interface EventResult {
  event_id: string;
  requested: number;
  shifts: Shift[];
  /** A cuántas personas distintas se les avisó del evento (ver `Shift`). */
  notified_count?: number | null;
  /** De esas, cuántas estaban «Disponible ahora» (ver `Shift`). */
  notified_live_count?: number | null;
}

// Vista pública de un turno (sin autenticación, GET /shifts/{id}/public):
// sólo los campos seguros para compartir — nada de contacto del comercio,
// postulantes, ni ids internos más allá del propio turno.
export interface ShiftPublic {
  id: string;
  position: WorkerSkill;
  start_at: string;
  end_at: string;
  /** La dirección escrita del local, sólo en un turno publicado en el local
   * (pública desde 2026-11-27). Sin coordenadas. */
  address?: string | null;
  city: string | null;
  pay_amount: string;
  currency: string;
  /** Turno reofrecido (U080): ver `Shift`. */
  reoffered_at?: string | null;
  hourly_pay_amount?: string | null;
  company_name: string | null;
  /** ¿El comercio está verificado por Oído? Sin verificar, la página se abre
   * por su enlace pero no se anuncia a los buscadores (`lib/seo.ts`). */
  company_verified?: boolean;
  // Condiciones del turno (van también sin sesión desde 2026-09-22). La
  // descripción, las coordenadas y el logo siguen fuera.
  tips: boolean;
  meal: boolean;
  dress_code: string | null;
  urgent: boolean;
  /** Cuándo se publicó (para `JobPosting.datePosted`, `lib/seo.ts`). */
  published_at?: string | null;
  /** Foto del local (sí va sin sesión, 2026-09-23; el logo no). */
  company_cover_url?: string | null;
}

export interface CandidateMatch {
  profile_id: string;
  user_id: string;
  full_name: string;
  photo_url: string | null;
  rating: number;
  score: number;
  distance_km: number | null;
  events_completed: number;
  punctuality_rate: number;
  /** Cuántos turnos cuentan para la puntualidad (ADR-0047): el % se muestra con 3 o más. */
  punctuality_samples?: number;
  years_experience: number;
  badges: string[];
  level: string;
  identidad_verificada: boolean;
  /** Verificación obligatoria prendida y sin verificar: todavía no se la puede elegir. */
  falta_verificar: boolean;
  /** ADR-0059: `distance_km` viene sólo de quien está «Disponible ahora»
   *  (`is_live`); del resto viene la zona que eligió (`zone`). */
  is_live?: boolean;
  zone?: string | null;
}

export interface WorkerMapResult {
  profile_id: string;
  user_id: string;
  full_name: string;
  photo_url: string | null;
  rating: number;
  skills: WorkerSkill[];
  latitude: number | null;
  longitude: number | null;
  distance_km: number | null;
  // ADR-0014: si esta posición es "Disponible ahora" (vigente) en vez de la
  // del perfil, y desde cuándo — arma "actualizado hace X min" vs. "zona del
  // perfil".
  is_live: boolean;
  position_updated_at: string | null;
  /** ADR-0059: la zona del perfil. Quien no está en vivo viene sin
   *  `distance_km` y se muestra por su zona («Zona: Palermo»). */
  zone?: string | null;
  /** «Invitar a mi turno» (ADR-0046): con la verificación obligatoria no se
   *  invita a quien no verificó. Opcionales: mocks viejos no los traen. */
  identidad_verificada?: boolean;
  falta_verificar?: boolean;
}

/** Estado de "Disponible ahora" (ADR-0014) del trabajador autenticado. */
export interface AvailableNowStatus {
  active: boolean;
  until: string | null;
  /** ADR-0062: desde cuándo la tarjeta pregunta «¿Seguís disponible?» (los
   * últimos minutos de la ventana). Lo decide el servidor. */
  ask_from?: string | null;
  /** La posición que la persona compartió al prenderlo, sólo mientras sigue
   * vigente (ADR-0043): su Inicio y su Mapa miden desde ahí. Es de ella para
   * ella; ninguna respuesta que vea un comercio la trae. */
  latitude?: number | null;
  longitude?: number | null;
}

export interface FavoriteWorker {
  worker_profile_id: string;
  full_name: string;
  photo_url: string | null;
  rating: number;
  skills: WorkerSkill[];
  is_available: boolean;
  events_completed: number;
  shifts_together: number;
  favorited_at: string | null;
}

/** Referencia al CV subido (privado): lo que devuelve Cloudinary al subirlo.
 * No es una URL; para verlo se pide un link que vence (`lib/cv.ts`). */
export interface CvFileRef {
  public_id: string;
  resource_type: string;
  format: string;
  type: "authenticated";
}

export interface WorkerProfile {
  /** ¿Hace falta la identidad verificada para que te asignen un turno? */
  verificacion_requerida?: boolean;
  /** Ya mandó los documentos y falta que los revisen. */
  verificacion_en_revision?: boolean;
  /** Sigue en revisión y ya pasó el plazo que se le dijo a la persona. */
  verificacion_demorada?: boolean;
  id: string;
  user_id: string;
  full_name?: string | null;
  photo_url: string | null;
  birth_date: string | null;
  age: number | null;
  city: string | null;
  bio: string | null;
  latitude: number | null;
  longitude: number | null;
  skills: WorkerSkill[];
  years_experience: number;
  languages: string[];
  certifications: string[];
  /** Link pegado a mano (Drive, LinkedIn) o un CV viejo todavía público.
   * Sólo lo recibe el dueño: los demás piden un link que vence (`lib/cv.ts`). */
  cv_url: string | null;
  cv_filename: string | null;
  /** El CV subido, privado (ADR-0021, actualización 2026-11-19). Sólo lo
   * recibe el dueño, para mandarlo de vuelta al guardar: no abre el archivo.
   * Opcional porque una respuesta vieja (o un mock) puede no traerlo. */
  cv_file?: CvFileRef | null;
  /** Qué CV hay, para quien lo puede ver: «file» (subido) o «link» (pegado).
   * `null` si no hay o si quien mira no lo puede ver. */
  cv_kind?: "file" | "link" | null;
  is_available: boolean;
  rating: number;
  events_completed: number;
  punctuality_rate: number;
  /** Cuántos turnos cuentan para la puntualidad (ADR-0047): el % se muestra con 3 o más. */
  punctuality_samples?: number;
  cancellations: number;
  no_shows: number;
  badges: string[];
  level: string;
  identidad_verificada: boolean;
}

/** Respuesta de `GET /workers/me/earnings` (pedido de Julieta: "un resumen
 * de ganancias acumuladas en el perfil ... por mes"). Cuenta turnos
 * FINALIZADO/PAGADO — ya trabajados, cuenten o no todavía como "cobrados"
 * en el sistema (mismo criterio que `shifts_together` en favoritos). Los
 * montos vienen como string (`Decimal` del backend, ver `ShiftResponse`). */
export interface WorkerEarnings {
  total_earned: string;
  this_month_earned: string;
  shifts_completed: number;
}

/** «Hubo un problema» (ADR-0057). Espejan `shift/domain/problema.py`. */
export type QuienAviso = "persona" | "comercio";
export type MotivoDeProblema =
  | "me_mandaron_antes"
  | "no_era_lo_acordado"
  | "se_fue_antes"
  | "no_hizo_el_trabajo"
  | "maltrato"
  | "otro";
export type ResultadoDeProblema = "trabajado" | "parcial" | "persona_se_fue" | "comercio_no_dejo";

/** Un aviso de problema abierto, como lo ve la administración. */
export interface ShiftProblem {
  shift_id: string;
  title: string | null;
  position: WorkerSkill;
  start_at: string;
  end_at: string;
  status: ShiftStatus;
  check_in_at: string | null;
  check_out_at: string | null;
  check_out_by: "comercio" | "oido" | null;
  pay_amount: string;
  company_name: string | null;
  company_user_id: string | null;
  worker_name: string | null;
  worker_user_id: string | null;
  reported_at: string;
  reported_by: QuienAviso;
  reason: MotivoDeProblema | null;
  reason_label: string | null;
  ticket_id: string | null;
  respond_by: string;
  closes_alone_at: string;
}

/** Una llegada avisada sin ubicación que espera a la administración
 *  (`GET /admin/arrival-reviews`, ADR-0061): el comercio no contestó, o dijo
 *  «Todavía no llegó» sin tiempo por delante. */
export interface ArrivalReview {
  shift_id: string;
  title: string | null;
  position: WorkerSkill;
  start_at: string;
  end_at: string;
  status: ShiftStatus;
  company_name: string | null;
  company_user_id: string | null;
  worker_name: string | null;
  worker_user_id: string | null;
  /** Cuántas veces esa persona avisó sin ubicación, contando ésta. */
  worker_arrival_reports: number;
  reported_at: string;
  /** Cuándo el comercio dijo «Todavía no llegó». Vacío = no contestó. */
  declined_at?: string | null;
  review_since: string;
  closes_alone_at: string;
}

export type NotificationType =
  | "shift_assigned"
  | "shift_confirmed"
  | "shift_rejected"
  | "shift_checked_out"
  | "shift_paid"
  | "shift_finished"
  | "shift_auto_finished"
  | "shift_finish_reminder"
  // ADR-0053: el plazo para confirmar y la salida que nadie marcó.
  | "confirm_reminder"
  | "assignment_ended"
  | "check_out_reminder"
  | "worker_not_checked_out"
  | "check_out_marked"
  // ADR-0057: «hubo un problema». Al que no avisó, y a los dos al resolverse.
  | "problem_reported"
  | "worker_reported_problem"
  | "problem_resolved"
  | "shift_problem_resolved"
  | "shift_reopened"
  | "chat_message"
  | "review_received"
  | "new_applicant"
  | "shift_no_show"
  | "shift_cancelled_late"
  | "shift_cancelled"
  | "applied_shift_cancelled"
  | "applications_withdrawn"
  | "applied_shift_changed"
  | "new_positions"
  | "shift_not_covered"
  | "shift_invitation"
  | "shift_invitations_unanswered"
  | "checkin_reminder"
  | "worker_not_checked_in"
  | "arrival_marked_by_company"
  | "arrival_reported"
  | "arrival_report_answered"
  | "available_now_expiring"
  | "departure_reminder"
  | "reconfirm_request"
  | "worker_not_reconfirmed"
  | "worker_en_route"
  | "new_shift_nearby"
  | "urgent_shift_nearby"
  | "support_reply"
  // Al equipo de Oído: alguien no cobró, pide ayuda, espera la revisión de su
  // identidad o se publicó un turno donde no hay a quién avisarle (ADR-0054).
  | "admin_alert"
  | "verification_decided"
  // «Subí tu constancia» al comercio, «Verificá tu identidad» a quien trabaja.
  | "verification_reminder"
  | "subscription_paid"
  | "subscription_expiring"
  | "subscription_expired"
  | "subscription_refunded";

export type ApplicationStatus =
  | "pendiente"
  | "aceptada"
  | "rechazada"
  | "retirada"
  // Tuvo el turno asignado y lo dejó: lleva su `motivo` (G4).
  | "desasignada";

/** Por qué dejó el turno quien lo tenía asignado (`status: "desasignada"`).
 *  Las dos últimas (ADR-0053) son de quien no llegó a confirmar: se le pasó el
 *  plazo (se puede volver a postular) o el comercio no esperó más. */
export type UnassignedReason = "rechazo" | "cancelacion" | "ausencia" | "sin_respuesta" | "cambio";

export interface ShiftApplication {
  id: string;
  shift_id: string;
  worker_profile_id: string;
  status: ApplicationStatus;
  /** Sólo con `status: "desasignada"`. */
  motivo?: UnassignedReason | null;
  created_at: string | null;
  /** Carril urgente: se ofreció para ya (sólo lo calcula `GET /applications/mine`). */
  se_ofrecio_para_ya: boolean;
  // Turno embebido en GET /applications/mine para pintar la tarjeta sin un
  // GET /shifts/{id} por postulación (ver backend ApplicationResponse.shift).
  shift?: Shift | null;
}

export interface Applicant {
  application_id: string;
  worker_profile_id: string;
  full_name: string;
  photo_url: string | null;
  rating: number;
  is_available: boolean;
  status: ApplicationStatus;
  /** Sólo con `status: "desasignada"`: va al final de la lista, con su marca. */
  motivo?: UnassignedReason | null;
  created_at: string | null;
  events_completed: number;
  punctuality_rate: number;
  /** Cuántos turnos cuentan para la puntualidad (ADR-0047): el % se muestra con 3 o más. */
  punctuality_samples?: number;
  years_experience: number;
  badges: string[];
  level: string;
  /** Documento aprobado por un admin (mismo sello que en los recomendados). */
  identidad_verificada: boolean;
  /** Verificación obligatoria prendida y sin verificar: todavía no se la puede elegir. */
  falta_verificar: boolean;
  /** Ya se comprometió con otro turno a esa hora (ADR-0053): no se la puede
   *  elegir y va al final. No se dice cuál es el otro turno. */
  ocupado_a_esa_hora?: boolean;
  /** Por qué está donde está en la lista (ADR-0031): la ordena el backend. */
  es_favorito: boolean;
  /** Ya terminó al menos un turno en este comercio. */
  trabajo_aca: boolean;
  /** Turnos terminados en Oído en el puesto de este turno. */
  turnos_en_el_puesto: number;
  /** Carril urgente (ADR-0034): se postuló con el turno a menos de 6 horas. Aceptarla lo deja confirmado. */
  se_ofrecio_para_ya: boolean;
  /** Sello «Nuevo en Oído · identidad verificada»: sin turnos hechos, con la
   *  identidad verificada y sin ausencias. */
  nuevo_verificado: boolean;
}

export interface Review {
  id: string;
  shift_id: string;
  reviewer_user_id: string;
  reviewee_user_id: string;
  rating: number;
  comment: string | null;
  /** La administración ocultó el comentario: lo sabe sólo quien lo escribió. */
  comment_hidden?: boolean;
  created_at: string;
  /** Cuándo se le empezó a mostrar a la otra parte. `null`: todavía no (falta
   *  que califique o que cierre el plazo). Sin el campo, no se sabe. */
  published_at?: string | null;
  /** Cierre del plazo para calificar ese turno: ese día se publica sola. */
  window_closes_at?: string | null;
}

/** Una reseña en el perfil de una persona o de un comercio, como la ve
 *  cualquiera con sesión (`GET /reviews/workers/{id}` y
 *  `/reviews/companies/{id}`): sin autor y sin turno. */
export type PublicReview = Pick<Review, "id" | "rating" | "comment" | "comment_hidden" | "created_at">;

/** Una reseña en la ficha de una persona (`GET /admin/users/{id}/reviews`). */
export interface AdminReview {
  id: string;
  shift_id: string;
  /** La dejó la persona de la ficha; si no, la recibió. */
  written_by_them: boolean;
  other_user_id: string;
  /** `null`: la cuenta ya no existe. */
  other_name: string | null;
  rating: number;
  comment: string | null;
  comment_hidden: boolean;
  created_at: string;
  /** `null`: todavía no se le muestra a quien la recibió ni cuenta en su
   *  promedio (falta que califique la otra parte o que cierre el plazo). */
  published_at?: string | null;
}

/** Lo que hace falta de la calificación propia para mostrarla en la fila del turno. */
export type MyReview = Pick<
  Review,
  "rating" | "comment" | "comment_hidden" | "published_at" | "window_closes_at"
>;

export interface ChatMessage {
  id: string;
  shift_id: string;
  sender_user_id: string;
  body: string;
  read: boolean;
  created_at: string;
}

export interface Conversation {
  shift_id: string;
  shift_title: string;
  other_party_name: string;
  other_party_photo: string | null;
  last_message: string;
  last_message_at: string;
  unread_count: number;
  /** `false`: el chat está abierto (hay alguien elegido) y nadie escribió
   *  todavía; `last_message` va vacío. */
  has_messages?: boolean;
}

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  read: boolean;
  /** Pantalla que abre el aviso al tocarlo. `null` en avisos viejos. */
  link: string | null;
  created_at: string | null;
}

export interface AdminUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  status: string;
  is_verified: boolean;
  created_at: string | null;
  photo_url: string | null;
  /** Cuenta de prueba (ADR-0049): la marca la admin desde la ficha. */
  is_test_account?: boolean;
  /** La última actividad: postularse o tener un turno asignado quien trabaja
   *  (por un turno asignado que todavía no empezó puede ser una fecha futura);
   *  publicar un turno el comercio. `null` = nunca hizo nada. No es el último
   *  ingreso, que no se guarda. Viene en la lista y en la ficha. */
  last_activity_at?: string | null;
  // Lo que sigue viene en la lista (`GET /admin/users`) y en la ficha; las
  // acciones sobre una cuenta (suspender, verificar…) contestan sin estos datos.
  /** De quien trabaja: el oficio principal, que es el primero de `skills`.
   *  `null` si no cargó el perfil, o si es un comercio o una admin. */
  main_skill?: string | null;
  /** Los oficios de quien trabaja, en el orden en que los cargó. */
  skills?: string[];
  /** Del comercio: el nombre del local. `null` sin perfil. */
  company_name?: string | null;
  /** Del comercio: el rubro (`CompanyCategory`), que es opcional en el perfil. */
  company_category?: string | null;
  /** La ciudad o el barrio del perfil (de quien trabaja o del comercio). */
  zone?: string | null;
  /** Hay algo que mirar en la cuenta. Hoy: le falta confirmar el email (cuenta
   *  de trabajador o comercio, activa y real). La lista ya viene con éstas
   *  primero, ordenadas en el servidor. */
  needs_attention?: boolean;
}

// Ficha de una persona en el panel de admin (`GET /admin/users/{id}`).
export interface AdminWorkerSummary {
  city: string | null;
  skills: string[];
  years_experience: number;
  is_available: boolean;
  rating: number;
  events_completed: number;
  punctuality_rate: number;
  /** Cuántos turnos cuentan para la puntualidad (ADR-0047): el % se muestra con 3 o más. */
  punctuality_samples?: number;
  cancellations: number;
  no_shows: number;
  /** Cuántas veces avisó que llegó sin ubicación (ADR-0061). Un servidor anterior no lo manda. */
  arrival_reports?: number;
  level: string;
}

export interface AdminCompanySummary {
  name: string;
  category: string | null;
  address: string | null;
  city: string | null;
  rating: number;
  events_published: number;
  on_time_payment_rate: number;
  /** Pagos registrados detrás de la tasa; 0 = «Pago a tiempo» sin datos. Falta en respuestas viejas/cacheadas. */
  payments_recorded?: number;
  late_cancellations: number;
}

export interface AdminUserDetail {
  user: AdminUser;
  worker: AdminWorkerSummary | null;
  company: AdminCompanySummary | null;
  recent_shifts: {
    id: string;
    title: string | null;
    position: string;
    start_at: string;
    status: string;
    pay_amount: string;
    /** Lo que se cobra (`Shift.amount_due`): difiere de `pay_amount` en un
     *  turno reofrecido con la llegada marcada (U080). */
    amount_due?: string;
    /** La persona de la ficha faltó a este turno (ya no figura asignada). */
    absent?: boolean;
    /** «Cerrar turno» (decisión 21): sólo en la ficha de una cuenta
     * suspendida y en los turnos donde aplica; lo decide el backend. */
    admin_close?: AdminCloseAction | null;
  }[];
  tickets: { id: string; subject: string; status: string; created_at: string | null }[];
  /** Sólo en la ficha de un comercio (medición de la beta, M6). */
  subscription?: AdminSubscriptionSummary | null;
  /** La identidad (documento o constancia del negocio), aparte del email
   *  (`user.is_verified`): `verificada`, `pendiente`, `rechazada`, `expirada`
   *  o `no_presentada`. `null` en la ficha de una admin. */
  identity_status?: string | null;
  /** Sólo de quien trabaja: el último «Recordarle» y desde cuándo se puede
   *  volver a tocar. */
  identity_reminded_at?: string | null;
  identity_remind_after?: string | null;
  /** Invitado o de prueba: no es de nadie, no se le recuerda. */
  shared_account?: boolean;
}

/** Bloque «Plan» de la ficha de un comercio. */
export interface AdminSubscriptionSummary {
  plan_code: string;
  plan_name: string;
  /** El plan que eligió en los precios de la landing al darse de alta. */
  chosen_plan_code: string | null;
  chosen_plan_name: string | null;
  chosen_plan_at: string | null;
  /** Compromiso de pago («precio fundador») que registró la admin. */
  commitment: {
    at: string;
    plan_code: string;
    plan_name: string;
    price_ars: number | string;
  } | null;
}

/** Qué haría «Cerrar turno» de la admin en un turno empezado de una cuenta
 * suspendida (decisión 21, ADR-0024). */
export interface AdminCloseAction {
  /** Marca la salida en nombre del trabajador suspendido. */
  check_out: boolean;
  /** Cierra el turno en nombre del comercio suspendido. */
  finish: boolean;
  /** A quién se le avisa: sólo a la parte con la cuenta activa. */
  notifies: "company" | "worker" | null;
}

/** Respuesta de `POST /admin/shifts/{id}/close`. */
export interface AdminShiftClosure extends AdminCloseAction {
  shift_id: string;
  status: string;
  checked_out_at: string | null;
}

/** Cuántos turnos toca suspender una cuenta (ADR-0024), antes de confirmar. */
export interface SuspensionPreview {
  /** Turnos abiertos del comercio que dejan de verse (vuelven si se reactiva). */
  hidden: number;
  /** Turnos del comercio con alguien asignado o confirmado: se cancelan con aviso. */
  cancelled: number;
  /** Turnos del trabajador que vuelven a buscar personal, con aviso al comercio. */
  reopened: number;
}

export interface TestAccount {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
}

export interface PlatformStats {
  total_users: number;
  workers: number;
  employers: number;
  admins: number;
  active: number;
  suspended: number;
  verified: number;
  // Promesa central del negocio ("cubrir un puesto en menos de 10
  // minutos", PRODUCT.md): null hasta que haya al menos un turno cubierto
  // después de que se empezó a medir (sin backfill de turnos viejos).
  coverage_sample_size: number;
  avg_time_to_fill_minutes: number | null;
  pct_filled_under_10_min: number | null;

  // Métricas de producto (docs/audits/OBSERVABILITY_AND_PRODUCT_ANALYTICS.md
  // §6), ya calculadas por el backend — `null` sin muestra (denominador 0).
  shift_assignment_rate_sample_size: number;
  shift_assignment_rate_pct: number | null;

  shift_completion_rate_sample_size: number;
  shift_completion_rate_pct: number | null;

  application_acceptance_sample_size: number;
  application_to_acceptance_rate_pct: number | null;

  no_show_sample_size: number;
  no_show_rate_pct: number | null;

  worker_completion_repeat_sample_size: number;
  worker_completion_repeat_rate_pct: number | null;

  /** Comercios con un turno cubierto que publicaron otro dentro de los 30 días. */
  employer_return_30d_sample_size: number;
  employer_return_30d_rate_pct: number | null;

  // Cabecera de «Personas» (2026-12-29).
  /** Quienes trabajan, por oficio principal (el primero de su perfil), el de
   *  más gente primero. Sólo cuentas activas y reales: no suma `workers`, que
   *  cuenta también las suspendidas y las eliminadas. */
  workers_by_skill?: Record<string, number>;
  /** Cuentas de trabajador activas y reales que no cargaron ningún oficio. */
  workers_without_skill?: number;
  /** Cuántas cuentas necesitan atención (las filas con `needs_attention`):
   *  el mismo número que «emails sin confirmar» de «Hoy en números». */
  needs_attention_count?: number;
  /** Comercios reales que publicaron al menos un turno en los últimos 7 días:
   *  «Locales activos» de Métricas con el período de 7 días. */
  companies_published_7d?: number;
}

/** Alguien con «Disponible ahora» prendido, en "Turnos en vivo"
 * (`GET /admin/live-shifts`, `available_now`). Sin coordenadas, a propósito:
 * el tablero dice qué tan lejos está de cada turno, no dónde (ADR-0014 §3,
 * nota del 2026-12-29 en el ADR-0062). */
export interface AvailablePerson {
  user_id: string;
  full_name: string;
  skills: WorkerSkill[];
  /** La ciudad o el barrio de su perfil. */
  zone: string | null;
  /** Hasta cuándo dura su «Disponible ahora». */
  available_until: string;
  identity_verified: boolean;
}

/** Una persona de `LiveShiftsBoard.available_now` que está cerca de un turno
 * (a menos de 3 km). */
export interface NearbyAvailable {
  user_id: string;
  /** La distancia pública, la misma que ve el comercio en «Buscar personas»:
   *  desde el punto desplazado, redondeada a 0,1 km. */
  distance_km: number;
  /** El puesto del turno está entre sus oficios. */
  same_position: boolean;
}

/** Un turno de "Turnos en vivo" (`GET /admin/live-shifts`): publicado y
 * todavía sin nadie confirmado. */
export interface LiveShift {
  id: string;
  title: string | null;
  position: WorkerSkill;
  status: ShiftStatus;
  start_at: string;
  end_at: string;
  city: string | null;
  company_name: string | null;
  /** Lo marcó el comercio o empieza en menos de 6 horas (ADR-0054). */
  urgent: boolean;
  /** A cuánta gente cerca se le avisó: `0` es que no había a quién. */
  notified_count?: number | null;
  published_at: string;
  /** Minutos desde que se publicó, calculados por el backend. */
  minutes_open: number;
  /** Postulaciones no retiradas. */
  applications: number;
  /** Cuándo se marcó la ausencia (sólo si el turno tuvo una). */
  no_show_at?: string | null;
  /** Cuenta (usuario) del comercio: la tarjeta lleva a su ficha en Personas. */
  company_user_id?: string | null;
  /** Quién de `available_now` está cerca, la más cercana primero (hasta 20).
   *  `null`: el turno no tiene punto contra el que medir. */
  nearby_available?: NearbyAvailable[] | null;
}

export interface LiveShiftsBoard {
  generated_at: string;
  /** Totales de la lista completa, sin el filtro pedido. */
  total: number;
  urgent: number;
  /** Publicados sin nadie cerca a quien avisarle (`notified_count` en cero). */
  nobody_near?: number;
  /** Ausencias del día argentino de hoy. */
  no_shows?: number;
  /** Cuántos entraron en la lista, con el filtro puesto. Si llegó a `limit` y
   *  es menor que el total de ese filtro, faltan los más viejos. */
  shown_live?: number;
  limit?: number;
  shifts: LiveShift[];
  /** Quién tiene «Disponible ahora» prendido, primero a quien más tiempo le
   *  queda (hasta 200). No depende del filtro de turnos. */
  available_now?: AvailablePerson[];
}

interface PeopleReach {
  /** Cuentas reales, activas y disponibles. */
  people: number;
  /** De esas, cuántas tienen los avisos del teléfono prendidos. */
  with_push: number;
}

export interface SkillReach extends PeopleReach {
  skill: WorkerSkill;
}

export interface ZoneReach extends PeopleReach {
  /** `null`: no cargaron su zona. */
  zone: string | null;
  skills: SkillReach[];
}

/** «Gente por zona» de Métricas (`GET /admin/people-by-zone`): a cuánta gente
 *  se le puede avisar de un turno, por zona y puesto. */
export interface PeopleByZone extends PeopleReach {
  zones: ZoneReach[];
}

/** «Hoy en números» de la portada (`GET /admin/today-numbers`): lo del día
 *  argentino en curso y, de las cuentas sin confirmar, el total vigente. */
export interface AdminTodayNumbers {
  signups_workers: number;
  signups_companies: number;
  shifts_published: number;
  shifts_covered: number;
  applications: number;
  unconfirmed_accounts: number;
}

/** Un paso del embudo de «Métricas» (`GET /admin/funnel`). */
export interface FunnelStep {
  key: string;
  count: number;
  /** `null` sin muestra (el paso anterior en cero) y en el primer paso. */
  pct_of_previous: number | null;
  pct_of_signups: number | null;
}

export interface Funnel {
  days: number;
  start: string;
  end: string;
  workers: FunnelStep[];
  employers: FunnelStep[];
  /** La verificación de identidad, aparte: no es un paso del embudo. Los `%`
   * son sobre «perfil completo/creado» y sobre las altas. */
  workers_verification: FunnelStep[];
  employers_verification: FunnelStep[];
}

/** Contadores extra de "Hoy" (`GET /admin/today`). */
export interface AdminTodayCounts {
  urgent_uncovered: number;
  no_shows_today: number;
  /** Turnos en pausa por un aviso de problema (ADR-0057). Un servidor anterior no lo manda. */
  open_problems?: number;
  /** Llegadas avisadas sin ubicación que el comercio no contestó (ADR-0061). Ídem. */
  arrival_reviews?: number;
}

export interface PeriodSummary {
  start: string;
  end: string;
  shifts_published: number;
  shifts_covered: number;
  covered_pct: number | null;
  covered_under_10_min_pct: number | null;
  avg_minutes_to_cover: number | null;
  applications: number;
  /** Cubierto = la persona confirmó. */
  median_minutes_to_cover: number | null;
  /** Cubiertos de un turno que empezaba dentro de las 24 h de publicado. */
  short_notice_covered: number;
  short_notice_under_10_min_pct: number | null;
  /** Pedidos para ya: publicados con menos de 6 horas de anticipación. Los
   *  `urgent_covered_in_*` son los confirmados dentro de 10, 30 y 60 minutos
   *  (cada uno incluye al anterior); el porcentaje es sobre TODOS los pedidos,
   *  también los que nadie tomó. `urgent_withdrawn`: los que el comercio canceló
   *  antes de que nadie confirmara; van aparte, fuera de `urgent_published`.
   *  Opcionales: un servidor anterior no los manda. */
  urgent_published?: number;
  urgent_covered_in_10?: number;
  urgent_covered_in_30?: number;
  urgent_covered_in_60?: number;
  urgent_not_covered?: number;
  urgent_withdrawn?: number;
  urgent_covered_in_10_pct?: number | null;
  /** Cubiertos con check-in en el local. */
  fulfilled: number;
  fulfilled_pct: number | null;
  /** Comercios distintos que publicaron en el período. */
  active_companies: number;
  companies_with_covered: number;
}

/** "Métricas" con período (`GET /admin/period-metrics?period=7|30`). */
/** Altas del período que llegaron por un origen (`?ref=`, `utm_*` o
 *  «directo»). `origin: null` = cuentas de antes de que se guardara. */
export interface SignupsByOrigin {
  origin: string | null;
  workers: number;
  companies: number;
  total: number;
}

export interface PeriodMetrics {
  days: number;
  current: PeriodSummary;
  previous: PeriodSummary;
  /** Fase 0 del plan de crecimiento; falta en un backend anterior. */
  signups_by_origin?: SignupsByOrigin[];
}

/** Una semana de la serie M7 (`GET /admin/weekly-metrics`): de lunes a
 *  domingo en hora argentina, con las mismas definiciones que el período y
 *  cada turno en la semana en que se publicó. */
export interface WeekSummary {
  start: string;
  end: string;
  /** Es la semana de hoy: todavía no terminó. */
  in_progress: boolean;
  shifts_published: number;
  shifts_covered: number;
  covered_pct: number | null;
  fulfilled: number;
  fulfilled_pct: number | null;
  median_minutes_to_cover: number | null;
  short_notice_covered: number;
  short_notice_under_10_min_pct: number | null;
  active_companies: number;
  companies_with_covered: number;
  signups_workers: number;
  signups_companies: number;
  signups_by_origin: SignupsByOrigin[];
  /** Pedidos para ya: publicados con menos de 6 horas de anticipación. Los
   *  `urgent_covered_in_*` son los confirmados dentro de 10, 30 y 60 minutos
   *  (cada uno incluye al anterior); el porcentaje es sobre TODOS los pedidos,
   *  también los que nadie tomó. `urgent_withdrawn`: los que el comercio canceló
   *  antes de que nadie confirmara; van aparte, fuera de `urgent_published`.
   *  Opcionales: un servidor anterior no los manda. */
  urgent_published?: number;
  urgent_covered_in_10?: number;
  urgent_covered_in_30?: number;
  urgent_covered_in_60?: number;
  urgent_not_covered?: number;
  urgent_withdrawn?: number;
  urgent_covered_in_10_pct?: number | null;
}

/** Serie semanal M7: de la semana más vieja a la de hoy. */
export interface WeeklyMetrics {
  weeks: WeekSummary[];
}

export interface SubscriptionStats {
  mrr_ars: number | string;
  total_companies: number;
  /** Cantidad de comercios por `plan_code` (incluye a los que todavía no
   * tienen fila en `subscriptions`, contados en el plan por defecto, `inicial`). */
  companies_by_plan: Record<string, number>;
  companies_at_plan_limit: number;
  /** Comercios por plan elegido al darse de alta (sin cuentas de prueba). */
  companies_with_chosen_plan?: Record<string, number>;
  /** Comercios con compromiso de pago y suma de sus precios mensuales. */
  committed_companies?: number;
  committed_mrr_ars?: number | string;
  /** False mientras no haya credenciales de Mercado Pago: `mrr_ars` es
   * entonces un monto POTENCIAL (lo que se cobraría), nunca ingreso real —
   * el panel lo tiene que mostrar distinguible (auditoría 2026-08-15, F1). */
  billing_enabled: boolean;
}

// Fase 1 de ADR-0005 (mensualidad al comercio). Contrato de API congelado,
// construido en paralelo por el backend — no inventar campos ni endpoints.
export type SubscriptionStatus = "pendiente" | "activa" | "vencida" | "cancelada" | string;

export interface Subscription {
  plan_code: string;
  status: SubscriptionStatus;
  period_end: string | null;
  price_ars: number | string;
  /** `null` = ilimitado. */
  max_turnos_mes: number | null;
  turnos_usados_mes: number;
  /** Cobro real con Mercado Pago prendido (ADR-0022). En false, el resto de
   * los campos de cobro no aplica y la pantalla se ve como en la beta. */
  billing_enabled?: boolean;
  /** Hasta cuándo está pago el plan (con el cobro prendido). */
  paid_until?: string | null;
  /** False = dio de baja: no renueva, sigue hasta `paid_until`. */
  renews?: boolean;
  /** Si hoy puede publicar turnos por el plan (pago y vigente). */
  can_publish?: boolean;
  /** ¿El tope de turnos se hace cumplir? En la beta es false: el uso se
   * cuenta pero no hay tope (G11). Ausente = como si se exigiera. */
  limite_exigido?: boolean;
  /** Último día (AAAA-MM-DD, hora argentina) para arrepentirse; null si no aplica. */
  withdrawal_until?: string | null;
}

export interface SubscriptionPlan {
  code: string;
  name: string;
  price_ars: number | string;
  /** `null` = ilimitado. */
  max_turnos_mes: number | null;
  features: string[];
}

export interface CompanyProfile {
  id: string;
  user_id: string;
  // Nombre del titular de la cuenta. La API lo manda sólo al propio comercio,
  // a la admin y a quien trabaja con un turno vigente asignado o confirmado
  // de este comercio; para el resto viene nulo.
  owner_full_name?: string | null;
  name: string;
  logo_url: string | null;
  cover_photo_url?: string | null;
  category: string | null;
  description: string | null;
  address: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  capacity: number | null;
  opening_hours: string | null;
  rating: number;
  events_published: number;
  on_time_payment_rate: number;
  /** Pagos registrados detrás de la tasa; 0 = «Pago a tiempo» sin datos. Falta en respuestas viejas/cacheadas. */
  payments_recorded?: number;
  late_cancellations: number;
}

export type TicketCategory =
  | "general"
  | "cv_documentos"
  | "pagos"
  | "cuenta"
  | "turno"
  | "comercio"
  | "otro";
export type TicketStatus = "abierto" | "cerrado";

export const TICKET_CATEGORY_LABELS: Record<TicketCategory, string> = {
  general: "General",
  cv_documentos: "CV / Documentos",
  pagos: "Pagos",
  cuenta: "Mi cuenta",
  turno: "Un turno",
  comercio: "Un comercio",
  otro: "Otro",
};

export interface SupportMessage {
  id: string;
  ticket_id: string;
  sender_user_id: string;
  body: string;
  created_at: string | null;
}

export interface SupportTicket {
  id: string;
  user_id: string;
  category: TicketCategory;
  subject: string;
  status: TicketStatus;
  /** U110: turno y/o comercio al que se refiere el ticket (opcionales). */
  shift_id?: string | null;
  company_id?: string | null;
  created_at: string | null;
  updated_at: string | null;
}

/** Lo que un ticket tiene atado, para mostrarlo (`GET /support/reference` y el detalle). */
export interface SupportReferences {
  shift: { id: string; title: string; start_at: string; company_name: string | null } | null;
  company: {
    id: string;
    name: string;
    /** Cuenta dueña del comercio: sólo la ve el admin (su ficha). */
    user_id: string | null;
  } | null;
}

export interface SupportTicketDetail extends SupportTicket {
  messages: SupportMessage[];
  references?: SupportReferences | null;
  /** Quién abrió el ticket: sólo viene para el admin (no-disclosure). */
  opened_by?: { user_id: string; full_name: string; role: string } | null;
}

/** Sugerencia interna de IA para un ticket (sólo admin) — nunca se le manda
 * directo al usuario, sólo precarga el campo de respuesta para revisar. */
export interface TicketSuggestion {
  summary: string;
  suggested_reply: string;
  /** En cuántos casos ya resueltos se apoyó (la memoria del soporte). */
  precedents_used?: number;
}

export interface AdminSupportTicket {
  id: string;
  user_id: string;
  user_full_name: string;
  user_email: string;
  user_role: string;
  category: TicketCategory;
  subject: string;
  status: TicketStatus;
  message_count: number;
  last_message_at: string | null;
  created_at: string | null;
  shift_id?: string | null;
  shift_title?: string | null;
  shift_start_at?: string | null;
  company_id?: string | null;
  company_name?: string | null;
}

// Comercios a captar para la beta (`/admin/leads`, ADR-0019).
export type LeadStatus =
  | "nuevo"
  | "contactado"
  | "visitado"
  | "interesado"
  | "alta"
  | "descartado";

export type LeadKind = "restaurante" | "bar" | "cafe" | "comida_rapida" | "heladeria";

export interface Lead {
  id: string;
  osm_ref: string;
  name: string;
  kind: LeadKind;
  barrio: string;
  latitude: number;
  longitude: number;
  address: string | null;
  phone: string | null;
  website: string | null;
  instagram: string | null;
  email: string | null;
  status: LeadStatus;
  notes: string;
  priority: number;
  contacted_at: string | null;
  updated_at: string | null;
}

export interface LeadSummary {
  counts: Record<LeadStatus, number>;
  total: number;
  /** De cuándo es la copia de OpenStreetMap de cada barrio que tiene una
   *  (ISO, UTC). Un barrio que no está todavía no tiene copia (ADR-0029). */
  snapshots?: Record<string, string>;
}

export interface LeadImportResult {
  barrio: string;
  found: number;
  created: number;
  updated: number;
  /** De cuándo es la copia de OpenStreetMap que se importó (ISO, UTC). */
  fetched_at?: string | null;
}
