/**
 * admin = administrador · worker = camarero/trabajador · rrpp = relaciones públicas (ficha y gestiona reservados) ·
 * tech = DJ / técnico y ambassador = embajadora (como los camareros) ·
 * office = administrativo/a (sólo su apartado de Administración; no ficha)
 */
export type Role = 'admin' | 'worker' | 'rrpp' | 'tech' | 'tray' | 'ambassador' | 'office';
export type Department =
  | 'direccion'
  | 'barra'
  | 'sala'
  | 'seguridad'
  | 'cabina'
  | 'relaciones'
  | 'embajadoras'
  | 'taquilla'
  | 'guardarropa'
  | 'limpieza';
export type ContractType = 'fijo' | 'fijo_discontinuo' | 'temporal' | 'extra' | 'autonomo';
export type EventKind = 'sesion' | 'evento_privado' | 'concierto' | 'especial';
export type TxKind = 'income' | 'expense';
export type PaymentMethod = 'efectivo' | 'tarjeta' | 'transferencia' | 'bizum' | 'otro';
export type ShiftStatus = 'planned' | 'confirmed' | 'cancelled';
/** Respuesta del trabajador al turno */
export type ShiftResponse = 'accepted' | 'declined';
export type RequestKind = 'vacaciones' | 'ausencia' | 'cambio_turno' | 'baja' | 'otro';
export type RequestStatus = 'pending' | 'approved' | 'rejected';

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  role: Role;
  created_at: string;
}

export interface Employee {
  id: string;
  user_id: string | null;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  position: string;
  department: Department;
  contract_type: ContractType;
  hourly_rate: number;
  hire_date: string | null;
  active: boolean;
  color: string;
  notes: string | null;
  /** Foto de perfil (URL pública) */
  photo_url: string | null;
  /** RRPP: comisiones propias (null = se usa la del día de la semana) */
  rrpp_bottle_pct?: number | null;
  rrpp_ticket_pct?: number | null;
  /** RRPP: € por cada persona que entra por su lista */
  rrpp_list_fee?: number | null;
  /** RRPP: su usuario de Fourvenues (las entradas que vende con su enlace) */
  fourvenues_user_id?: string | null;
  created_at: string;
  /** Gestiona todos los reservados (el hoster): puede modificar cualquier reserva */
  manages_reservations?: boolean;
  /** DJ / técnicos: tarifa (€/h) las noches que viene de invitado (null: no tiene) */
  guest_rate?: number | null;
  /** Máximo que cobra por noche trabajada (null: sin tope) */
  daily_cap?: number | null;
}

export interface ClubEvent {
  id: string;
  name: string;
  date: string;
  kind: EventKind;
  expected_attendance: number | null;
  notes: string | null;
  /** Evento de Fourvenues asociado (la noche se sincroniza con él) */
  fourvenues_id?: string | null;
  /** Fourvenues: personas con entrada y cuántas han entrado ya */
  tickets_sold?: number | null;
  tickets_entered?: number | null;
  /** Fourvenues: de ellas, con entrada de pago y con QR gratis / invitación */
  tickets_paid?: number | null;
  tickets_free?: number | null;
  /** Fourvenues: reservados (reservas de mesa, sin canceladas) */
  bookings?: number | null;
  fourvenues_synced_at?: string | null;
  created_at: string;
}

export interface TimeEntry {
  id: string;
  employee_id: string;
  clock_in: string;
  clock_out: string | null;
  break_minutes: number;
  hourly_rate: number;
  event_id: string | null;
  source: 'app' | 'manual';
  notes: string | null;
  created_at: string;
  /** DJ / técnicos: esa noche vino de invitado (su tarifa es la de invitado) */
  guest?: boolean;
  /** Tope de lo ganado en este fichaje (copiado del máximo por noche de la ficha) */
  max_amount?: number | null;
  /** Dónde se fichó desde la app (null: sin ubicación). distance: metros al local; outside: fuera del local */
  clock_in_lat?: number | null;
  clock_in_lng?: number | null;
  clock_in_accuracy?: number | null;
  clock_in_distance?: number | null;
  clock_in_outside?: boolean | null;
  clock_out_lat?: number | null;
  clock_out_lng?: number | null;
  clock_out_accuracy?: number | null;
  clock_out_distance?: number | null;
  clock_out_outside?: boolean | null;
  /** Si el trabajador corrigió las horas: lo que fichó al principio y cuándo lo corrigió */
  original_clock_in?: string | null;
  original_clock_out?: string | null;
  corrected_at?: string | null;
  /** Lo añadió el propio trabajador porque se le olvidó fichar */
  added_by_worker?: boolean;
}

/** Ubicación del local para comprobar dónde se ficha */
export interface VenueLocation {
  lat: number;
  lng: number;
  /** Metros alrededor del local que cuentan como "en el local" */
  radius_m: number;
  /** No se puede fichar la entrada fuera del local ni sin ubicación */
  enforce: boolean;
  updated_at?: string;
}

/** Fichaje propio del trabajador: sin tarifa, con lo ganado (calculado en el servidor; null si sigue abierto) */
export interface MyTimeEntry extends TimeEntry {
  /** undefined si la base de datos aún no tiene la migración que lo calcula */
  earned?: number | null;
}

export interface Shift {
  id: string;
  employee_id: string;
  event_id: string | null;
  start_at: string;
  /** Hora de salida: se rellena sola cuando el empleado ficha la salida */
  end_at: string | null;
  position: string | null;
  status: ShiftStatus;
  notes: string | null;
  /** Lo acepta (asistirá) o lo rechaza; null mientras no responda */
  response?: ShiftResponse | null;
  responded_at?: string | null;
  /** Motivo del rechazo (opcional) */
  response_note?: string | null;
  created_at: string;
}

export type MessageKind = 'message' | 'task';

/** Mensaje o tarea que el administrador envía a uno o varios trabajadores */
export interface Message {
  id: string;
  kind: MessageKind;
  title: string;
  body: string | null;
  /** Fecha límite (sólo tareas, opcional) */
  due_date: string | null;
  created_by: string | null;
  created_at: string;
}

/** Cada trabajador que recibe un mensaje: si lo ha leído y, en las tareas, si la acepta o la rechaza */
export interface MessageRecipient {
  id: string;
  message_id: string;
  employee_id: string;
  read_at: string | null;
  response: ShiftResponse | null;
  responded_at: string | null;
  response_note: string | null;
  created_at: string;
}

/** Respuesta dentro de la conversación de un destinatario con la administración */
export interface MessageReply {
  id: string;
  recipient_id: string;
  author_id: string | null;
  /** true: la escribe la administración; false: el trabajador */
  from_admin: boolean;
  body: string;
  created_at: string;
  /** Cuándo la leyó el otro lado */
  read_at: string | null;
}

export interface Transaction {
  id: string;
  date: string;
  kind: TxKind;
  category: string;
  amount: number;
  method: PaymentMethod;
  description: string | null;
  event_id: string | null;
  employee_id: string | null;
  period: string | null;
  /** Movimiento importado (p. ej. "fourvenues:entradas:<evento>"): se actualiza solo */
  external_id?: string | null;
  created_at: string;
}

export interface LeaveRequest {
  id: string;
  employee_id: string;
  kind: RequestKind;
  start_date: string;
  end_date: string;
  reason: string | null;
  status: RequestStatus;
  reviewed_at: string | null;
  created_at: string;
}

export interface Availability {
  id: string;
  employee_id: string;
  /** YYYY-MM-DD: la noche de ese día */
  date: string;
  available: boolean;
  /** HH:MM(:SS) o null = toda la noche */
  start_time: string | null;
  end_time: string | null;
  note: string | null;
  updated_at: string;
}

export type InvoiceKind = 'received' | 'issued';
export type InvoiceStatus = 'pending' | 'paid';

export interface Invoice {
  id: string;
  /** received = factura de proveedor (gasto) · issued = factura emitida a un cliente (ingreso) */
  kind: InvoiceKind;
  /** Proveedor o cliente */
  party: string;
  number: string | null;
  date: string;
  due_date: string | null;
  amount: number;
  tax: number | null;
  category: string | null;
  status: InvoiceStatus;
  notes: string | null;
  file_path: string;
  file_name: string;
  file_size: number | null;
  mime_type: string | null;
  transaction_id: string | null;
  /** Proveedor (facturas recibidas) */
  supplier_id: string | null;
  created_at: string;
}

/** Enlace con el que Claude (conector MCP) accede a Finanzas y Facturas */
export interface ClaudeConnector {
  id: string;
  label: string;
  token_hash: string;
  token_hint: string | null;
  created_by: string | null;
  created_at: string;
  last_used_at: string | null;
}

/** Proveedor del local: cada uno tiene su apartado de facturas */
export interface Supplier {
  id: string;
  name: string;
  /** Categoría de gasto por defecto de sus facturas */
  category: string | null;
  /** CIF / NIF */
  tax_id: string | null;
  contact: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  created_at: string;
}

export interface VipTable {
  id: string;
  /** "VIP 1", "Palco 2"... */
  name: string;
  zone: string | null;
  capacity: number | null;
  /** Consumo mínimo */
  min_spend: number | null;
  active: boolean;
  sort: number;
  notes: string | null;
  /** Posición en el plano (null = sin ubicar) */
  map_x: number | null;
  map_y: number | null;
  map_w: number | null;
  map_h: number | null;
  created_at: string;
}

/** RRPP que se puede elegir en una reserva */
export interface StaffOption {
  id: string;
  name: string;
}

/** Una línea de la consumición: botella o refresco, cuántas y su precio unitario */
export interface OrderItem {
  name: string;
  qty: number;
  /** Precio por unidad (el de la carta, o el escrito a mano si no está en ella) */
  price?: number;
  /** Cortesía: la regala el local y cuenta 0 € */
  courtesy?: boolean;
}

export type ReservationOrigin = 'otros' | 'empresa';

/** Botellas añadidas a un reservado ya apuntado, con sus propios refrescos */
export interface ReservationOrder {
  id: string;
  /** Cuándo se añadió (ISO) */
  at: string;
  /** Quién lo añadió */
  by?: string | null;
  bottles: OrderItem[];
  mixers: OrderItem[];
  /** Cómo se cobra este pedido (los importes, sólo en el cobro mixto) */
  payment_method?: ReservationPayment | null;
  payment_cash?: number | null;
  payment_card?: number | null;
}

export type ReservationStatus = 'pending' | 'confirmed' | 'arrived' | 'left' | 'cancelled' | 'no_show';

/** Cómo va un pedido de un reservado: lo acepta un camarero de bandeja y lo marca en preparación o servido */
export type OrderServiceStatus = 'pending' | 'accepted' | 'preparing' | 'served';

export interface OrderService {
  status: Exclude<OrderServiceStatus, 'pending'>;
  /** Quién lo cambió por última vez */
  by?: string | null;
  /** Cuándo (ISO) */
  at?: string | null;
}

/** Cómo se cobra un reservado */
export type ReservationPayment = 'card' | 'cash' | 'mixed';

export interface Reservation {
  id: string;
  /** YYYY-MM-DD: la noche */
  date: string;
  table_id: string | null;
  customer_name: string;
  customer_phone: string | null;
  guests: number;
  /** HH:MM(:SS) */
  arrival_time: string | null;
  /** Consumo mínimo acordado */
  min_spend: number | null;
  /** Señal cobrada */
  deposit: number;
  /** Cómo se cobra: tarjeta, efectivo o mixto (sin marcar en los antiguos) */
  payment_method?: ReservationPayment | null;
  /** Cobro mixto: parte en efectivo */
  payment_cash?: number | null;
  /** Cobro mixto: parte con tarjeta */
  payment_card?: number | null;
  /** Botellas pedidas */
  bottles: OrderItem[];
  /** Refrescos pedidos */
  mixers: OrderItem[];
  /** Pedidos añadidos después (el pedido 1 son bottles / mixers), cada uno con sus refrescos */
  extra_orders?: ReservationOrder[] | null;
  /** Importe total del reservado */
  total_amount: number | null;
  status: ReservationStatus;
  /** Cómo va cada pedido ("main" = el pedido 1; el resto, por el id del pedido añadido) */
  service?: Record<string, OrderService> | null;
  notes: string | null;
  /** RRPP de la reserva (quien la trae) */
  rrpp_id: string | null;
  rrpp_name: string | null;
  /** La reserva no la trae un RRPP sino "Otros" o "Empresa" */
  rrpp_origin: ReservationOrigin | null;
  /** RRPP que atiende el reservado esa noche */
  host_rrpp_id: string | null;
  host_rrpp_name: string | null;
  /** Usuario que creó la reserva */
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** % de comisión de los RRPP para un día de la semana (0 = domingo … 6 = sábado) */
export interface CommissionRate {
  id: string;
  weekday: number;
  bottle_pct: number;
  ticket_pct: number;
  /** € por persona de lista */
  list_fee: number;
  updated_at: string;
}

/** Entradas vendidas por un RRPP en una noche */
export interface TicketSale {
  id: string;
  /** YYYY-MM-DD: la noche */
  date: string;
  employee_id: string;
  quantity: number;
  /** Precio de venta de cada entrada */
  unit_price: number;
  /** Personas que entran por su lista */
  list_quantity: number;
  notes: string | null;
  /** Entradas traídas de Fourvenues (la lista sigue siendo a mano) */
  fourvenues_synced_at?: string | null;
  created_at: string;
}

/** Desglose por RRPP de una noche sincronizada con Fourvenues */
export interface FourvenuesRrppNight {
  id: string;
  event_id: string;
  /** Usuario de Fourvenues ('' = sin RRPP) */
  fourvenues_user_id: string;
  /** Nombre que tiene en Fourvenues */
  name: string | null;
  /** Personas con entrada de pago */
  tickets: number;
  /** Personas en sus listas (QR gratis); null si la clave no tiene acceso a las listas */
  lists: number | null;
  /** Sus reservados en Fourvenues; null si la clave no tiene acceso a las reservas */
  bookings?: number | null;
  /** Desglose: entradas por tipo y precio, listas y reservados (cortesía o pagados) */
  detail?: RrppNightDetail | null;
  synced_at: string;
}

export interface RrppNightDetail {
  tickets: { rate: string; price: number; people: number; entered: number; amount: number }[];
  lists: { rate: string; people: number; entered: number }[] | null;
  bookings: { kind: 'cortesia' | 'pagado'; zone: string; count: number; people: number; amount: number }[] | null;
  /** Cada reserva de Fourvenues (cliente, zona, personas y precio), para cotejarla con Reservados */
  bookingItems?: { name: string | null; phone: string | null; zone: string; people: number; price: number; courtesy: boolean }[];
}

/** Resumen de una sincronización con Fourvenues (supabase/functions/fourvenues-sync) */
export interface FourvenuesResult {
  from: string;
  to: string;
  events: number;
  created: number;
  linked: number;
  moved: number;
  /** Entradas vendidas y QR gratis (las versiones anteriores de la función no las traen) */
  paid?: number;
  free?: number;
  bookings?: number;
  /** Venta online (para las comisiones de los RRPP) */
  tickets: number;
  revenue: number;
  rrpp: number;
  rrppLinked: number;
  /** RRPP de Fourvenues con ventas que no están asociados a ninguna ficha */
  unmatched: { id: string; name: string | null; email: string | null; tickets: number; revenue: number }[];
  warnings: string[];
}

export interface FourvenuesSync {
  running_since: string | null;
  last_run_at: string | null;
  last_ok_at: string | null;
  last_error: string | null;
  last_result: FourvenuesResult | null;
}

/** Usuario de Fourvenues (para asociar los RRPP a su ficha) */
export interface FourvenuesUser {
  id: string;
  name: string | null;
  email: string | null;
}

/** Secciones de los sobres de Sueldos */
export type WageSectionKey = 'camareras' | 'bandejas' | 'dj' | 'embajadoras' | 'otros' | 'porteros';

/** Hoja de caja de Administración: lo que entró una noche, por columna de ingresos (src/lib/ledger.ts) */
export interface AdminLedgerDay {
  id: string;
  date: string;
  /** { columna: importe }, y el texto del rappel */
  data: Record<string, number | string>;
  /** Lo que viene de los ingresos de Finanzas (ya sumado en data); lo mantiene la base de datos */
  finance?: Record<string, number>;
  updated_at?: string;
  created_at?: string;
}

/** Cómo se paga un gasto de la hoja de caja */
export type LedgerMethod = 'cash' | 'bank';

/** Hoja de caja de Administración: un pago (sueldos, RRPP, un proveedor...) apuntado en un día */
export interface AdminLedgerExpense {
  id: string;
  date: string;
  /** Columna de gastos de src/lib/ledger.ts (porteros, cocacola, alquiler...) */
  concept: string;
  amount: number;
  method: LedgerMethod;
  note: string | null;
  /** Gasto que viene de Finanzas (se cambia solo al cambiar el movimiento) */
  transaction_id?: string | null;
  updated_at?: string;
  created_at?: string;
}

/** Hoja de caja de Administración: arrastres del mes anterior y ajustes del mes */
export interface AdminLedgerMonth {
  id: string;
  /** Día 1 del mes (YYYY-MM-01) */
  month: string;
  cash_carry: number | null;
  bank_carry: number | null;
  cash_adjust: number | null;
  bank_adjust: number | null;
  note: string | null;
  updated_at?: string;
  created_at?: string;
}

/** Hoja de caja de Administración: el reparto del año */
export interface AdminLedgerYear {
  id: string;
  year: number;
  reparto: number | null;
  updated_at?: string;
  created_at?: string;
}

/** Extra de los sobres: alguien sin ficha ni cuenta que trabajó una noche */
export interface WageExtraEntry {
  id: string;
  /** La noche (día en que empieza) */
  date: string;
  section: WageSectionKey;
  name: string;
  /** HH:MM, hora española (null si sólo se saben las horas) */
  clock_in: string | null;
  clock_out: string | null;
  hours: number;
  /** €/h (0 hasta que el administrador lo pone) */
  rate: number;
  /** Importe fijo de la noche, en lugar de horas × precio */
  amount: number | null;
  /** Lo máximo que cobra esa noche con horas × precio (embajadoras: 20 €) */
  max_amount?: number | null;
  notes: string | null;
  created_at: string;
}
