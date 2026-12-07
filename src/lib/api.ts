import { IS_DEMO } from './config';
import { normalizeCategory } from './constants';
import { demoAddMyTimeEntry, demoClockIn, demoClockOut, demoCorrectMyTimeEntry, demoFiles, demoGetVenue, demoSaveVenue, demoSetRrppName, demoMarkMessageRead, demoMarkRepliesRead, demoReplyMessage, demoRespondShift, demoRespondTask, demoRepo, demoReservationStaff, demoSession, demoSetReservationService, type TableName } from './demo';
import { blobToDataUrl } from './image';
import { kickNotifications } from './push';
import { fmtDistance, type Position } from './geo';
import { entryCost, uid } from './utils';
import { supabase } from './supabase';
import type { AdminLedgerDay, AdminLedgerExpense, AdminLedgerMonth, AdminLedgerYear, Availability, ClaudeConnector, ClubEvent, Employee, FourvenuesRrppNight, Invoice, LeaveRequest, Message, MessageRecipient, MessageReply, MyTimeEntry, OrderService, OrderServiceStatus, Profile, Reservation, Shift, ShiftResponse, StaffOption, Supplier, TicketSale, TimeEntry, Transaction, VenueLocation, VipTable, CommissionRate, WageExtraEntry } from './types';

type Scalar = string | number | boolean | null;

export interface Query {
  eq?: Record<string, Scalar>;
  in?: [string, string[]];
  gte?: [string, string];
  lt?: [string, string];
  order?: [string, 'asc' | 'desc'];
  limit?: number;
}

export interface Repo<T extends { id: string }> {
  list(q?: Query): Promise<T[]>;
  get(id: string): Promise<T | null>;
  create(values: Partial<T>): Promise<T>;
  createMany(values: Partial<T>[]): Promise<T[]>;
  update(id: string, patch: Partial<T>): Promise<T>;
  remove(id: string): Promise<void>;
}

// ---------- Mensajes de error legibles ----------

const ERRORS: [RegExp, string | ((m: RegExpMatchArray) => string)][] = [
  [/EMAIL_NOT_AUTHORIZED/i, 'Este email no está autorizado. Pide al administrador que te dé de alta primero.'],
  [/Database error saving new user/i, 'No se ha podido crear la cuenta. Inténtalo de nuevo o avisa al administrador.'],
  [/ALREADY_CLOCKED_IN|time_entries_one_open/i, 'Ya hay un fichaje abierto para este empleado.'],
  [/NOT_CLOCKED_IN/i, 'No tienes ningún fichaje abierto.'],
  [/SERVICE_NOT_ALLOWED/i, 'Sólo los camareros de bandeja, el hoster y el administrador pueden marcar cómo va un pedido.'],
  [/SERVICE_NOT_FOUND/i, 'Ese pedido ya no existe: puede que lo hayan quitado. Actualiza la página.'],
  [/payment_cash|payment_card|reservations_payment_method_check/i, 'Falta aplicar en Supabase la migración del cobro mixto de los reservados (20261206130000_reservation_payment_mixed.sql).'],
  [/payment_method/i, 'Falta aplicar en Supabase la migración del cobro de los reservados (20261206120000_reservation_payment_method.sql).'],
  [/set_reservation_service|reservations\.service/i, 'Falta aplicar en Supabase la migración del estado de los pedidos (20261127120000_reservation_service.sql).'],
  [/CORRECTION_NOT_ALLOWED/i, 'Sólo los camareros pueden corregir sus fichajes. Pide al encargado que lo cambie.'],
  [/CORRECTION_NOT_FOUND/i, 'No se ha encontrado ese fichaje.'],
  [/CORRECTION_TOO_LATE/i, 'Sólo puedes corregir los fichajes de los últimos 3 días. Para uno más antiguo, pídeselo al encargado.'],
  [/CORRECTION_FUTURE/i, 'La hora no puede ser posterior a ahora.'],
  [/CORRECTION_NEEDS_OUT/i, 'Pon también la hora de salida.'],
  [/CORRECTION_ORDER/i, 'La salida tiene que ser después de la entrada.'],
  [/CORRECTION_TOO_LONG/i, 'El turno no puede pasar de 14 horas. Revisa las horas.'],
  [/CORRECTION_TOO_FAR/i, 'La hora está muy lejos de cuando fichaste (más de 12 horas). Revisa la hora o pídeselo al encargado.'],
  [/CORRECTION_OVERLAP/i, 'Esas horas se pisan con otro fichaje tuyo.'],
  [/LOCATION_REQUIRED/i, 'Para fichar la entrada hace falta tu ubicación. Activa la ubicación del móvil y da permiso a la app.'],
  [
    /OUTSIDE_VENUE(?::(\d+))?/i,
    (m) => `Estás ${m[1] ? `a ${fmtDistance(Number(m[1]))} del local` : 'fuera del local'}: la entrada sólo se puede fichar desde el trabajo.`,
  ],
  [/BAD_LOCATION/i, 'La ubicación del móvil no es válida. Vuelve a intentarlo.'],
  [/public.venue_location|clock_in_lat|clock_in\(p_accuracy|clock_out\(p_accuracy/i, 'Falta aplicar en Supabase la migración de ubicación de fichajes (20261009120000_clock_location.sql).'],
  [/NO_EMPLOYEE/i, 'Tu usuario no está vinculado a ninguna ficha de empleado activa.'],
  [/SHIFT_CLOSED/i, 'Este turno ya ha empezado o está cancelado: ya no se puede responder.'],
  [/SHIFT_NOT_FOUND/i, 'No se ha encontrado el turno.'],
  [/respond_shift/i, 'Falta aplicar en Supabase la migración 20261008130000_shift_responses.sql.'],
  [/TASK_NOT_FOUND/i, 'No se ha encontrado la tarea.'],
  [/MESSAGE_NOT_FOUND/i, 'No se ha encontrado el mensaje.'],
  [/EMPTY_REPLY/i, 'Escribe una respuesta.'],
  [/public.message_replies|reply_message|mark_replies_read/i, 'Falta aplicar en Supabase la migración de respuestas (20261008150000_message_replies.sql).'],
  [/public.messages|public.message_recipients|respond_task|mark_message_read/i, 'Falta aplicar en Supabase la migración de mensajes (20261008140000_messages_and_push.sql).'],
  [/email rate limit exceeded|over_email_send_rate_limit/i, 'Ahora mismo no se pueden enviar más emails de confirmación. Espera unos minutos y vuelve a intentarlo, o avisa al administrador.'],
  [/rate limit|too many requests/i, 'Demasiados intentos seguidos. Espera un par de minutos y vuelve a intentarlo.'],
  [/Invalid login credentials/i, 'Email o contraseña incorrectos.'],
  [/User already registered/i, 'Ya existe una cuenta con este email.'],
  [/Email not confirmed/i, 'Confirma tu email antes de iniciar sesión (revisa tu bandeja de entrada).'],
  [/Password should be at least/i, 'La contraseña debe tener al menos 6 caracteres.'],
  [/should be different from the old password|same_password/i, 'La nueva contraseña tiene que ser distinta de la actual.'],
  [/Password should contain|weak_password|known to be weak|easy to guess|pwned/i, 'La contraseña es demasiado débil. Usa una más larga mezclando mayúsculas, minúsculas, números y algún símbolo.'],
  [/requires reauthentication|reauthentication_needed/i, 'Por seguridad hace falta tu contraseña actual. Escríbela y vuelve a intentarlo.'],
  [/Auth session missing|session_not_found/i, 'Tu sesión ha caducado. Cierra sesión y vuelve a entrar.'],
  [/otp_expired|Email link is invalid or has expired/i, 'El enlace del email ha caducado o ya se ha usado. Pide otro desde «¿Has olvidado la contraseña?».'],
  [/employees_email_unique/i, 'Ya existe un empleado con ese email.'],
  [/out_after_in|end_after_start/i, 'La hora de salida debe ser posterior a la de entrada.'],
  [/public.availability/i, 'Falta crear la tabla de disponibilidad en Supabase (ejecuta la migración 20260930130000_availability.sql).'],
  [/suppliers_name_unique/i, 'Ya existe un proveedor con ese nombre.'],
  [/public.claude_connectors/i, 'Falta aplicar en Supabase la migración del conector de Claude (20261006140000_claude_connector.sql).'],
  [/public.suppliers|supplier_id/i, 'Falta aplicar en Supabase la migración de proveedores (20261006130000_suppliers.sql).'],
  [/public.invoices/i, 'Falta crear el apartado de facturas en Supabase (ejecuta la migración 20260930160000_invoices.sql).'],
  [/Bucket not found|set_my_photo|photo_url/i, 'Falta aplicar en Supabase la última migración (fotos de perfil).'],
  [/exceeded the maximum allowed size|Payload too large/i, 'El archivo es demasiado grande (máximo 15 MB).'],
  [/mime type .* is not supported/i, 'Tipo de archivo no permitido. Sube un PDF o una imagen (JPG, PNG, WEBP o HEIC).'],
  [/admin_ledger_expenses/i, 'Falta aplicar en Supabase la migración de los pagos de Administración (20261029120000_admin_ledger_expenses.sql).'],
  [/admin_ledger_years/i, 'Falta aplicar en Supabase la migración del resumen anual de Administración (20261028140000_admin_ledger_years.sql).'],
  [/admin_ledger/i, 'Falta aplicar en Supabase la migración de la hoja de caja de Administración (20261028130000_admin_ledger.sql).'],
  [/reservations_table_night/i, 'Ese reservado ya tiene una reserva esa noche. Elige otro o deja la reserva sin reservado asignado.'],
  [/fourvenues_rrpp_names/i, 'Falta aplicar en Supabase la migración de nombres de RRPP (20261009130000_fourvenues_rrpp_names.sql).'],
  [/fourvenues_rrpp_nights/i, 'Falta aplicar en Supabase la migración del desglose por RRPP (20261008180000_fourvenues_rrpp_nights.sql).'],
  [/fourvenues|tickets_sold|tickets_entered|external_id/i, 'Falta aplicar en Supabase la migración de Fourvenues (20261008160000_fourvenues.sql).'],
  [/rrpp_bottle_pct|rrpp_ticket_pct|rrpp_list_fee|list_fee|list_quantity/i, 'Falta aplicar en Supabase la migración de comisiones propias de RRPP (20261005180000_rrpp_personal_commissions.sql).'],
  [/rrpp_commission_rates|rrpp_ticket_sales/i, 'Falta aplicar en Supabase la migración de comisiones de RRPP (20261005170000_rrpp_commissions.sql).'],
  [/rrpp_origin/i, 'Falta aplicar en Supabase la migración de origen de reservas (20261005160000_reservation_origin.sql).'],
  [/reservation_staff|host_rrpp/i, 'Falta aplicar en Supabase la migración de "RRPP que atiende" (20261005150000_reservation_host_rrpp.sql).'],
  [/map_x|total_amount|bottles|mixers/i, 'Falta aplicar en Supabase la migración del mapa de reservados (20261005130000_vip_map_and_orders.sql).'],
  [/public.reservations|public.vip_tables|profiles_role_check/i, 'Falta aplicar en Supabase la migración de RRPP y reservados (20261005120000_rrpp_reservations.sql).'],
  [/availability_one_per_day/i, 'Ya hay disponibilidad guardada para ese día.'],
  [/row-level security|permission denied/i, 'No tienes permisos para realizar esta acción.'],
  [/Failed to fetch|NetworkError/i, 'Sin conexión con el servidor. Revisa tu conexión a internet.'],
];

export function errorMessage(e: unknown): string {
  const raw = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String(e.message) : String(e);
  for (const [re, msg] of ERRORS) {
    const m = raw.match(re);
    if (m) return typeof msg === 'string' ? msg : msg(m);
  }
  return raw;
}

const fail = (e: { message: string }) => new Error(errorMessage(e));

const locationArgs = (pos?: Position | null) => ({ p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null, p_accuracy: pos?.accuracy ?? null });

// ---------- Implementación Supabase ----------

function sb() {
  if (!supabase) throw new Error('Supabase no está configurado');
  return supabase;
}

function sbRepo<T extends { id: string }>(table: TableName | 'my_time_entries'): Repo<T> {
  const PAGE = 1000;
  return {
    async list(q = {}) {
      const out: T[] = [];
      for (let page = 0; ; page++) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let query: any = sb().from(table).select('*');
        for (const [k, v] of Object.entries(q.eq ?? {})) query = v === null ? query.is(k, null) : query.eq(k, v);
        if (q.in) query = query.in(q.in[0], q.in[1]);
        if (q.gte) query = query.gte(q.gte[0], q.gte[1]);
        if (q.lt) query = query.lt(q.lt[0], q.lt[1]);
        if (q.order) query = query.order(q.order[0], { ascending: q.order[1] !== 'desc' });
        query = query.order('id');
        const from = page * PAGE;
        const to = q.limit ? Math.min(q.limit, from + PAGE) - 1 : from + PAGE - 1;
        const { data, error } = await query.range(from, to);
        if (error) throw fail(error);
        out.push(...(data as T[]));
        if (data.length < PAGE || (q.limit && out.length >= q.limit)) break;
      }
      return out;
    },
    async get(id) {
      const { data, error } = await sb().from(table).select('*').eq('id', id).maybeSingle();
      if (error) throw fail(error);
      return data as T | null;
    },
    async create(values) {
      const { data, error } = await sb().from(table).insert(values as never).select().single();
      if (error) throw fail(error);
      return data as T;
    },
    async createMany(values) {
      if (!values.length) return [];
      const { data, error } = await sb().from(table).insert(values as never).select();
      if (error) throw fail(error);
      return data as T[];
    },
    async update(id, patch) {
      const { data, error } = await sb().from(table).update(patch as never).eq('id', id).select().single();
      if (error) throw fail(error);
      return data as T;
    },
    async remove(id) {
      const { error } = await sb().from(table).delete().eq('id', id);
      if (error) throw fail(error);
    },
  };
}

async function sbRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb().rpc(fn, args);
  if (error) throw fail(error);
  return data as T;
}

// ---------- Archivos (almacenamiento privado de Supabase) ----------

const BUCKET = 'invoices';

export const files = {
  async upload(path: string, file: File) {
    if (IS_DEMO) return demoFiles.upload(path, file);
    const { error } = await sb().storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (error) throw fail(error);
  },
  /** Enlace temporal (1 hora) para ver o descargar el archivo */
  async url(path: string, download?: string) {
    if (IS_DEMO) {
      const blob = await demoFiles.get(path);
      if (!blob) throw new Error('Archivo no encontrado');
      return URL.createObjectURL(blob);
    }
    const { data, error } = await sb().storage.from(BUCKET).createSignedUrl(path, 3600, download ? { download } : undefined);
    if (error) throw fail(error);
    return data.signedUrl;
  },
  async remove(path: string) {
    if (IS_DEMO) return demoFiles.remove(path);
    const { error } = await sb().storage.from(BUCKET).remove([path]);
    if (error) throw fail(error);
  },
};

// ---------- Datos propios del trabajador (sin la tarifa €/h) ----------

/** Si aún no se ha aplicado la migración de las vistas, se usan las tablas como antes */
const missingView = (e: unknown) => /my_employee|my_time_entries|schema cache|does not exist/i.test(e instanceof Error ? e.message : String(e));
const withoutRate = <T extends { hourly_rate?: number }>(x: T): T => ({ ...x, hourly_rate: 0 });

/** Ficha del trabajador conectado, sin la tarifa ni las notas internas */
async function myEmployee(userId: string): Promise<Employee | null> {
  let emp: Employee | null = null;
  if (IS_DEMO) emp = (await demoRepo<Employee>('employees').list({ eq: { user_id: userId } }))[0] ?? null;
  else {
    const { data, error } = await sb().from('my_employee').select('*').maybeSingle();
    if (error && !missingView(error)) throw fail(error);
    emp = error ? (await sbRepo<Employee>('employees').list({ eq: { user_id: userId } }))[0] ?? null : (data as Employee | null);
  }
  return emp && { ...withoutRate(emp), guest_rate: null, daily_cap: null, notes: null };
}

/** Lo ganado en un fichaje cerrado (null mientras siga abierto) */
const earnedOf = (e: TimeEntry) => (e.clock_out ? Math.round(entryCost(e) * 100) / 100 : null);

/** Fichajes del trabajador conectado, sin la tarifa aplicada pero con lo ganado en cada uno */
async function myTimeEntries(q: Query = {}): Promise<MyTimeEntry[]> {
  const fromTable = (list: TimeEntry[]) => list.map((e) => ({ ...withoutRate(e), earned: earnedOf(e) }));
  if (IS_DEMO) return fromTable(await demoRepo<TimeEntry>('time_entries').list(q));
  try {
    return (await sbRepo<MyTimeEntry>('my_time_entries').list(q)).map((e) => ({
      ...withoutRate(e),
      earned: e.earned == null ? e.earned : Number(e.earned),
    }));
  } catch (e) {
    if (!missingView(e)) throw e;
    return fromTable(await sbRepo<TimeEntry>('time_entries').list(q));
  }
}

// ---------- Fotos de perfil ----------

const AVATARS = 'avatars';

export const avatars = {
  /** Sube la foto (ya recortada) y devuelve su URL */
  async upload(employeeId: string, image: Blob): Promise<string> {
    if (IS_DEMO) return blobToDataUrl(image);
    const path = `${employeeId}/${uid()}.jpg`;
    const { error } = await sb().storage.from(AVATARS).upload(path, image, { contentType: 'image/jpeg', upsert: false });
    if (error) throw fail(error);
    return sb().storage.from(AVATARS).getPublicUrl(path).data.publicUrl;
  },
  /** Borra el archivo de una foto anterior (si es de nuestro almacenamiento) */
  async remove(url: string | null | undefined) {
    if (IS_DEMO || !url) return;
    const marker = `/object/public/${AVATARS}/`;
    const i = url.indexOf(marker);
    if (i < 0) return;
    await sb().storage.from(AVATARS).remove([decodeURIComponent(url.slice(i + marker.length))]);
  },
};

/** El trabajador cambia (o quita) su propia foto */
async function setMyPhoto(url: string | null) {
  if (IS_DEMO) {
    const userId = demoSession.get();
    const [emp] = await demoRepo<Employee>('employees').list({ eq: { user_id: userId } });
    if (emp) await demoRepo<Employee>('employees').update(emp.id, { photo_url: url });
    return;
  }
  await sbRpc<null>('set_my_photo', { p_url: url });
}

// ---------- API pública ----------

const repo = <T extends { id: string }>(table: TableName) => (IS_DEMO ? demoRepo<T>(table) : sbRepo<T>(table));

/** Aplica `fix` a todo lo que devuelve un repositorio (p. ej. renombrar categorías antiguas). */
function mapped<T extends { id: string }>(r: Repo<T>, fix: (row: T) => T): Repo<T> {
  return {
    ...r,
    list: async (q) => (await r.list(q)).map(fix),
    get: async (id) => {
      const row = await r.get(id);
      return row && fix(row);
    },
    create: async (v) => fix(await r.create(v)),
    createMany: async (v) => (await r.createMany(v)).map(fix),
    update: async (id, p) => fix(await r.update(id, p)),
  };
}

/** Tras cada cambio, pide al servidor que envíe los avisos pendientes (los crea la base de datos) */
function notifying<T extends { id: string }>(r: Repo<T>): Repo<T> {
  const after = async <R,>(p: Promise<R>) => {
    const out = await p;
    kickNotifications();
    return out;
  };
  return {
    ...r,
    create: (v) => after(r.create(v)),
    createMany: (v) => after(r.createMany(v)),
    update: (id, p) => after(r.update(id, p)),
    remove: (id) => after(r.remove(id)),
  };
}

const withCurrentCategory = (t: Transaction) => {
  const category = normalizeCategory(t.category);
  return category === t.category ? t : { ...t, category };
};

export const api = {
  profiles: repo<Profile>('profiles'),
  employees: repo<Employee>('employees'),
  events: repo<ClubEvent>('events'),
  timeEntries: repo<TimeEntry>('time_entries'),
  shifts: notifying(repo<Shift>('shifts')),
  transactions: mapped(repo<Transaction>('transactions'), withCurrentCategory),
  requests: repo<LeaveRequest>('leave_requests'),
  availability: repo<Availability>('availability'),
  invoices: repo<Invoice>('invoices'),
  suppliers: repo<Supplier>('suppliers'),
  wageExtras: repo<WageExtraEntry>('wage_extras'),
  ledgerDays: repo<AdminLedgerDay>('admin_ledger_days'),
  ledgerExpenses: repo<AdminLedgerExpense>('admin_ledger_expenses'),
  ledgerMonths: repo<AdminLedgerMonth>('admin_ledger_months'),
  ledgerYears: repo<AdminLedgerYear>('admin_ledger_years'),
  claudeConnectors: repo<ClaudeConnector>('claude_connectors'),
  vipTables: repo<VipTable>('vip_tables'),
  /** Al apuntar un reservado, la base de datos crea el aviso para los camareros de bandeja y se envía */
  reservations: notifying(repo<Reservation>('reservations')),
  commissionRates: repo<CommissionRate>('rrpp_commission_rates'),
  ticketSales: repo<TicketSale>('rrpp_ticket_sales'),
  /** Desglose por RRPP de cada noche (lo escribe la sincronización con Fourvenues) */
  fourvenuesRrppNights: repo<FourvenuesRrppNight>('fourvenues_rrpp_nights'),
  messages: repo<Message>('messages'),
  /** Al añadir destinatarios, la base de datos crea el aviso de cada uno y se envía */
  messageRecipients: notifying(repo<MessageRecipient>('message_recipients')),
  /** Conversaciones: se leen aquí; se escriben con replyMessage */
  messageReplies: repo<MessageReply>('message_replies'),

  /** Fichar entrada del usuario conectado (hora del servidor), con su ubicación si la hay. */
  clockIn: (pos?: Position | null, notes?: string) =>
    IS_DEMO ? demoClockIn(pos, notes) : sbRpc<TimeEntry>('clock_in', { p_notes: notes ?? null, ...locationArgs(pos) }),

  /** Los camareros corrigen la entrada y la salida de un fichaje suyo de los últimos días */
  correctMyTimeEntry: (id: string, clockIn: string, clockOut: string | null) =>
    IS_DEMO
      ? demoCorrectMyTimeEntry(id, clockIn, clockOut)
      : sbRpc<null>('correct_my_time_entry', { p_id: id, p_clock_in: clockIn, p_clock_out: clockOut }),

  /** Los camareros añaden el fichaje de una noche en la que se les olvidó fichar */
  addMyTimeEntry: (clockIn: string, clockOut: string) =>
    IS_DEMO ? demoAddMyTimeEntry(clockIn, clockOut) : sbRpc<null>('add_my_time_entry', { p_clock_in: clockIn, p_clock_out: clockOut }),

  /** Los camareros de bandeja aceptan un pedido de un reservado y dicen cómo va ("main" = el pedido 1) */
  setReservationService: (reservationId: string, order: string, status: OrderServiceStatus) =>
    IS_DEMO
      ? demoSetReservationService(reservationId, order, status)
      : sbRpc<Record<string, OrderService>>('set_reservation_service', { p_id: reservationId, p_order: order, p_status: status }),

  /** Fichar salida del usuario conectado (hora del servidor), con su ubicación si la hay. */
  clockOut: (pos?: Position | null, notes?: string) =>
    IS_DEMO ? demoClockOut(pos, notes) : sbRpc<TimeEntry>('clock_out', { p_notes: notes ?? null, ...locationArgs(pos) }),

  /** Pone a mano el nombre de un RRPP de Fourvenues (el desglose de sus noches se actualiza solo) */
  setFourvenuesRrppName: async (fourvenuesUserId: string, name: string): Promise<void> => {
    if (IS_DEMO) return demoSetRrppName(fourvenuesUserId, name);
    const { error } = await sb()
      .from('fourvenues_rrpp_names')
      .upsert({ fourvenues_user_id: fourvenuesUserId, name, manual: true, updated_at: new Date().toISOString() } as never);
    if (error) throw fail(error);
  },

  /** Ubicación del local (sólo administradores); null si no está puesta */
  getVenue: async (): Promise<VenueLocation | null> => {
    if (IS_DEMO) return demoGetVenue();
    const { data, error } = await sb().from('venue_location').select('*').maybeSingle();
    if (error) throw fail(error);
    return data as VenueLocation | null;
  },

  saveVenue: async (v: VenueLocation | null): Promise<void> => {
    if (IS_DEMO) return demoSaveVenue(v);
    const { error } = v
      ? await sb().from('venue_location').upsert({ id: true, ...v, updated_at: new Date().toISOString() } as never)
      : await sb().from('venue_location').delete().eq('id', true);
    if (error) throw fail(error);
  },

  myEmployee,
  myTimeEntries,

  /** Vincula la cuenta con la ficha sin cuenta que tenga su mismo email; devuelve si hay ficha */
  linkMyEmployee: async (): Promise<boolean> => {
    if (IS_DEMO) return false;
    const { data, error } = await sb().rpc('link_my_employee');
    return !error && !!data;
  },
  setMyPhoto,

  /** RRPP que se pueden elegir en una reserva (sólo id y nombre) */
  /** El trabajador acepta o rechaza uno de sus turnos */
  respondShift: (shiftId: string, response: ShiftResponse, note?: string): Promise<Shift> =>
    IS_DEMO ? demoRespondShift(shiftId, response, note) : sbRpc<Shift>('respond_shift', { p_shift: shiftId, p_response: response, p_note: note ?? null }),

  /** El trabajador marca como leído un mensaje suyo */
  markMessageRead: (recipientId: string): Promise<void> =>
    IS_DEMO ? demoMarkMessageRead(recipientId) : sbRpc<void>('mark_message_read', { p_recipient: recipientId }),

  /** El trabajador acepta o rechaza una tarea suya */
  respondTask: (recipientId: string, response: ShiftResponse, note?: string): Promise<MessageRecipient> =>
    IS_DEMO
      ? demoRespondTask(recipientId, response, note)
      : sbRpc<MessageRecipient>('respond_task', { p_recipient: recipientId, p_response: response, p_note: note ?? null }),

  /** Responde en la conversación de un destinatario (trabajador o administrador) y avisa al otro lado */
  replyMessage: async (recipientId: string, body: string): Promise<MessageReply> => {
    const reply = IS_DEMO ? await demoReplyMessage(recipientId, body) : await sbRpc<MessageReply>('reply_message', { p_recipient: recipientId, p_body: body });
    kickNotifications();
    return reply;
  },

  /** Marca como leídas las respuestas del otro lado en una conversación */
  markRepliesRead: (recipientId: string): Promise<void> =>
    IS_DEMO ? demoMarkRepliesRead(recipientId) : sbRpc<void>('mark_replies_read', { p_recipient: recipientId }),

  reservationStaff: (): Promise<StaffOption[]> => (IS_DEMO ? demoReservationStaff() : sbRpc<StaffOption[]>('reservation_staff', {})),
};
