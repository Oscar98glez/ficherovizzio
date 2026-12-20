import { useEffect, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Eye, Minus, Plus, PlusCircle, Trash2, UserPlus, X } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { hhmm } from '../lib/availability';
import { occupiesTable, ORDER_SERVICE, RESERVATION_ORIGINS, RESERVATION_PAYMENT, RESERVATION_STATUS } from '../lib/constants';
import { fmtDateFull, fmtMoneyExact, fmtTime } from '../lib/format';
import { BOTTLE_GROUPS, menuPrice, MIXER_GROUPS, type MenuGroup } from '../lib/menu';
import { allBottles, allMixers, extraOrdersTotal, itemsTotal, ordersOf, serviceOf } from '../lib/orders';
import type { OrderItem, Reservation, ReservationOrigin, ReservationPayment, ReservationStatus, StaffOption, VipTable } from '../lib/types';
import { cx, parseAmount, uid } from '../lib/utils';
import { useAuth } from '../auth';
import { Modal, useFeedback } from './overlay';
import { Badge, Button, EmptyState, Field, Input, List, ListRow, Select, Switch, Textarea } from './ui';

const amountText = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','));

/** Cómo se cobra un reservado, en texto: "Tarjeta", "Efectivo" o "Efectivo 50 € · Tarjeta 100 €" */
export function paymentText(r: { payment_method?: ReservationPayment | null; payment_cash?: number | null; payment_card?: number | null }) {
  if (!r.payment_method) return null;
  if (r.payment_method !== 'mixed') return RESERVATION_PAYMENT[r.payment_method].label;
  return `Efectivo ${fmtMoneyExact(r.payment_cash ?? 0)} · Tarjeta ${fmtMoneyExact(r.payment_card ?? 0)}`;
}

/** Forma de pago tal y como se escribe en un formulario (los importes, como texto) */
type PaymentState = { method: ReservationPayment | ''; cash: string; card: string };

const NO_PAYMENT: PaymentState = { method: '', cash: '', card: '' };

/** Lo que se guarda de la forma de pago (los importes sólo en el cobro mixto) */
const paymentValues = (p: PaymentState) => ({
  payment_method: p.method || null,
  payment_cash: p.method === 'mixed' ? parseAmount(p.cash) : null,
  payment_card: p.method === 'mixed' ? parseAmount(p.card) : null,
});

const paymentMissingSplit = (p: PaymentState) => p.method === 'mixed' && !(parseAmount(p.cash) > 0) && !(parseAmount(p.card) > 0);

/**
 * "Se cobra con": Tarjeta / Efectivo / Mixto. Con Mixto salen las dos partes; al escribir una, la otra
 * se completa con lo que falta hasta `total`, y avisa si no suman.
 */
function PaymentPicker({ value, total, onChange }: { value: PaymentState; total: number; onChange: (v: PaymentState) => void }) {
  const splitTotal = round2(parseAmount(value.cash) + parseAmount(value.card));
  const splitOff = total > 0 && splitTotal > 0 && Math.abs(splitTotal - total) >= 0.005;
  // Pulsar otra vez la opción marcada la deja sin marcar
  const choose = (m: ReservationPayment) => onChange(value.method === m ? NO_PAYMENT : { ...value, method: m });
  const setSplit = (k: 'cash' | 'card', v: string) => {
    const other = k === 'cash' ? 'card' : 'cash';
    const rest = round2(total - parseAmount(v));
    onChange({ ...value, [k]: v, ...(total > 0 && v.trim() && rest >= 0 ? { [other]: amountText(rest) } : {}) });
  };
  return (
    <>
      <Field label="Se cobra con">
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Se cobra con">
          {(Object.keys(RESERVATION_PAYMENT) as ReservationPayment[]).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={value.method === m}
              onClick={() => choose(m)}
              className={cx(
                'h-10 rounded-[10px] px-2 text-[14px] font-medium transition',
                value.method === m ? 'bg-accent text-on-accent shadow-sm' : 'bg-fill text-ink hover:bg-fill-2',
              )}
            >
              {RESERVATION_PAYMENT[m].label}
            </button>
          ))}
        </div>
      </Field>
      {value.method === 'mixed' && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="En efectivo (€)">
            <Input inputMode="decimal" value={value.cash} onChange={(e) => setSplit('cash', e.target.value)} placeholder="0" />
          </Field>
          <Field label="Con tarjeta (€)">
            <Input inputMode="decimal" value={value.card} onChange={(e) => setSplit('card', e.target.value)} placeholder="0" />
          </Field>
          {splitTotal > 0 && (
            <p className={cx('col-span-2 -mt-1 px-1 text-[12px]', splitOff ? 'text-orange' : 'text-ink-3')}>
              {splitOff
                ? `Entre las dos partes suman ${fmtMoneyExact(splitTotal)} y el total es ${fmtMoneyExact(total)}`
                : `Suman ${fmtMoneyExact(splitTotal)}`}
            </p>
          )}
        </div>
      )}
    </>
  );
}

const ORIGIN_PREFIX = '__origen_';

export const tableLabel = (t: VipTable) => [t.name, t.zone].filter(Boolean).join(' · ');

/** "2× Grey Goose, 1× Moët" */
export const itemsText = (items: OrderItem[] | null | undefined) =>
  (items ?? []).map((i) => `${i.qty}× ${i.name}${i.courtesy ? ' (cortesía)' : ''}`).join(', ');

/**
 * Pedidos de una reserva, cada uno por separado con sus botellas y sus refrescos (los refrescos de
 * una botella añadida después no se juntan con los del pedido anterior).
 */
function OrdersView({ reservation, onRemove }: { reservation: Reservation; onRemove?: (index: number) => void }) {
  const orders = ordersOf(reservation).filter((o, i) => i > 0 || o.bottles.length || o.mixers.length);
  if (!orders.length) return null;
  const several = (reservation.extra_orders ?? []).length > 0;
  // Cómo va cada pedido, desde que el reservado ha llegado (o si un bandeja ya lo ha tocado)
  const showService = reservation.status === 'arrived' || reservation.status === 'left' || Object.keys(reservation.service ?? {}).length > 0;
  return (
    <div className="space-y-2">
      {orders.map((o) => {
        const sv = serviceOf(reservation, o.key);
        const badge = showService && (
          <Badge tone={ORDER_SERVICE[sv.status].tone}>
            {ORDER_SERVICE[sv.status].label}
            {sv.by && sv.status !== 'pending' ? ` · ${sv.by}` : ''}
          </Badge>
        );
        return (
          <div key={o.n} className="rounded-xl bg-fill/60 px-3.5 py-2.5">
            {(several || badge) && (
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-ink-3">
                  {several && `Pedido ${o.n}`}
                  {o.n > 1 && o.at ? ` · ${fmtTime(o.at)}` : ''}
                  {o.n > 1 && o.by ? ` · ${o.by}` : ''}
                </span>
                <span className="flex items-center gap-1">
                  {badge}
                  {onRemove && o.n > 1 && (
                    <button
                      type="button"
                      onClick={() => onRemove(o.n - 2)}
                      className="grid h-7 w-7 place-items-center rounded-full text-ink-3 hover:bg-fill hover:text-red"
                      aria-label={`Quitar el pedido ${o.n}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </span>
              </div>
            )}
            <div className="text-[14px]">
              <span className="text-ink-2">Botellas: </span>
              {itemsText(o.bottles) || '—'}
            </div>
            <div className="text-[14px]">
              <span className="text-ink-2">Refrescos: </span>
              {itemsText(o.mixers) || '—'}
            </div>
            {o.n > 1 && paymentText(o) && (
              <div className="text-[14px]">
                <span className="text-ink-2">Cobro: </span>
                {paymentText(o)}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Botellas añadidas a un reservado ya apuntado: van en un pedido nuevo, con sus propios refrescos */
export function NewOrderModal({ reservation, onClose, onSaved }: { reservation: Reservation; onClose: () => void; onSaved: () => void }) {
  const { toast } = useFeedback();
  const { profile, employee } = useAuth();
  const [bottles, setBottles] = useState<OrderItem[]>([{ name: '', qty: 1 }]);
  const [mixers, setMixers] = useState<OrderItem[]>([]);
  const [payment, setPayment] = useState<PaymentState>(NO_PAYMENT);
  const [saving, setSaving] = useState(false);
  const total = round2(itemsTotal(bottles) + itemsTotal(mixers));

  async function submit() {
    const b = cleanItems(bottles);
    const m = cleanItems(mixers);
    if (!b.length && !m.length) return toast.error('Añade al menos una botella o un refresco');
    if (paymentMissingSplit(payment)) return toast.error('Pon cuánto se cobra en efectivo y cuánto con tarjeta');
    setSaving(true);
    try {
      // Se parte de la reserva tal y como está ahora (por si otro ha añadido un pedido a la vez)
      const latest = (await api.reservations.get(reservation.id)) ?? reservation;
      const orderTotal = round2(itemsTotal(b) + itemsTotal(m));
      const before = latest.total_amount ?? round2(itemsTotal(allBottles(latest)) + itemsTotal(allMixers(latest)));
      const by = employee ? `${employee.first_name} ${employee.last_name ?? ''}`.trim() : profile?.full_name || null;
      await api.reservations.update(reservation.id, {
        extra_orders: [...(latest.extra_orders ?? []), { id: uid(), at: new Date().toISOString(), by, bottles: b, mixers: m, ...paymentValues(payment) }],
        total_amount: round2(before + orderTotal),
      });
      toast.success('Pedido añadido: les llega un aviso a los camareros de bandeja');
      onSaved();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Nuevo pedido" onSubmit={submit} submitLabel="Añadir" saving={saving}>
      <div className="space-y-4">
        <p className="text-[14px] text-ink-2">
          {reservation.customer_name}: las botellas que añadas aquí van en un pedido aparte, con sus propios refrescos, y se avisa a los camareros de
          bandeja.
        </p>
        <div className="space-y-4 rounded-2xl bg-fill/50 p-3.5">
          <ItemsEditor
            label="Botellas"
            addLabel="Añadir botella"
            items={bottles}
            onChange={setBottles}
            groups={BOTTLE_GROUPS}
            emptyLabel="Elige una botella"
            otherLabel="Otra…"
            placeholder="Escribe la botella"
            courtesy
            editablePrice
          />
          <ItemsEditor
            label="Refrescos de este pedido"
            addLabel="Añadir refresco"
            items={mixers}
            onChange={setMixers}
            groups={MIXER_GROUPS}
            emptyLabel="Elige un refresco"
            otherLabel="Otro…"
            placeholder="Escribe el refresco"
            editablePrice
          />
          {total > 0 && (
            <div className="flex items-center justify-between text-[14px]">
              <span className="text-ink-2">Este pedido</span>
              <span className="tabular font-semibold">{fmtMoneyExact(total)}</span>
            </div>
          )}
        </div>
        <PaymentPicker value={payment} total={total} onChange={setPayment} />
      </div>
    </Modal>
  );
}

/** Qué hacer al pulsar un reservado ocupado */
export type OccupiedChoice = 'add' | 'new' | 'edit';

/**
 * Al pulsar un reservado que ya tiene una reserva: añadir botellas al mismo cliente (pedido nuevo),
 * apuntar a un cliente nuevo porque el anterior ya se ha ido, o ver la reserva.
 */
export function OccupiedTableModal({
  table,
  reservation,
  onChoose,
  onClose,
}: {
  table: VipTable | null;
  reservation: Reservation | null;
  onChoose: (choice: OccupiedChoice) => void;
  onClose: () => void;
}) {
  if (!table || !reservation) return null;
  const st = RESERVATION_STATUS[reservation.status];
  const bottles = itemsText(allBottles(reservation));
  const options: { choice: OccupiedChoice; icon: ReactNode; title: string; text: string; strong?: boolean }[] = [
    {
      choice: 'add',
      icon: <PlusCircle />,
      title: `Añadir botellas a ${reservation.customer_name}`,
      text: 'Es el mismo cliente: van en un pedido nuevo, con sus refrescos.',
      strong: true,
    },
    {
      choice: 'new',
      icon: <UserPlus />,
      title: 'Cliente nuevo',
      text: `${reservation.customer_name} ya se ha ido: su reserva queda como «Se ha ido» y el reservado pasa al nuevo cliente.`,
    },
    { choice: 'edit', icon: <Eye />, title: 'Ver o editar la reserva', text: 'Cambiar sus datos, su estado o sus pedidos.' },
  ];
  return (
    <Modal open onClose={onClose} title={tableLabel(table)}>
      <div className="space-y-4">
        <div className="rounded-2xl bg-fill/60 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-[17px] font-semibold">{reservation.customer_name}</span>
            <Badge tone={st.tone}>{st.label}</Badge>
          </div>
          <div className="mt-0.5 text-[13px] text-ink-2">
            {[
              `${reservation.guests} pers.`,
              hhmm(reservation.arrival_time) && `llegada ${hhmm(reservation.arrival_time)}`,
              paymentText(reservation),
              reservation.rrpp_name,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
          {bottles && <div className="mt-1 text-[13px] text-ink-2">{bottles}</div>}
        </div>
        <div className="px-1 text-[13px] font-medium text-ink-2">Este reservado ya está ocupado. ¿Qué quieres hacer?</div>
        <div className="space-y-2">
          {options.map((o) => (
            <button
              key={o.choice}
              type="button"
              onClick={() => onChoose(o.choice)}
              className={cx(
                'flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left transition active:scale-[0.99]',
                o.strong ? 'bg-accent/10 hover:bg-accent/15' : 'bg-fill/60 hover:bg-fill',
              )}
            >
              <span className={cx('grid h-9 w-9 shrink-0 place-items-center [&>svg]:h-5 [&>svg]:w-5', o.strong ? 'text-accent' : 'text-ink-2')}>
                {o.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cx('block text-[15px] font-semibold', o.strong && 'text-accent')}>{o.title}</span>
                <span className="block text-[13px] text-ink-2">{o.text}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-3" />
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}

const OTHER = '__otro__';
const round2 = (n: number) => Math.round(n * 100) / 100;

export { allBottles, allMixers, extraOrdersTotal, itemsTotal, ordersOf };

/**
 * Lista editable de botellas o refrescos con su cantidad, elegidos de la carta del local
 * (con "Otra…" para escribir una que no esté, con su precio).
 */
function ItemsEditor({
  label,
  addLabel,
  emptyLabel,
  otherLabel,
  items,
  onChange,
  groups,
  placeholder,
  courtesy = false,
  editablePrice = false,
}: {
  label: string;
  addLabel: string;
  emptyLabel: string;
  otherLabel: string;
  items: OrderItem[];
  onChange: (items: OrderItem[]) => void;
  groups: MenuGroup[];
  placeholder: string;
  /** Permite marcar cada línea como cortesía (0 €) */
  courtesy?: boolean;
  /** Permite cambiar el precio de lo que está en la carta (sale el de la carta) */
  editablePrice?: boolean;
}) {
  const set = (i: number, patch: Partial<OrderItem>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const listed = new Map(groups.flatMap((g) => g.items).map((m) => [m.name, m.price]));
  // Filas en las que se ha elegido "Otra…" y aún no se ha escrito nada
  const [typing, setTyping] = useState<Set<number>>(new Set());
  const isOther = (i: number) => typing.has(i) || (!!items[i].name && !listed.has(items[i].name));
  const remove = (i: number) => {
    onChange(items.filter((_, j) => j !== i));
    setTyping((t) => new Set([...t].filter((j) => j !== i).map((j) => (j > i ? j - 1 : j))));
  };
  const total = itemsTotal(items);

  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-medium text-ink-2">{label}</span>
        {total > 0 && <span className="tabular text-[13px] font-medium text-ink-2">{fmtMoneyExact(total)}</span>}
      </div>
      <div className="space-y-2">
        {items.map((it, i) => (
          <div key={i} className="flex items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Select
                value={isOther(i) ? OTHER : it.name}
                onChange={(e) => {
                  const v = e.target.value;
                  setTyping((t) => {
                    const n = new Set(t);
                    if (v === OTHER) n.add(i);
                    else n.delete(i);
                    return n;
                  });
                  set(i, v === OTHER ? { name: '', price: undefined } : { name: v, price: listed.get(v) });
                }}
              >
                <option value="">{emptyLabel}</option>
                {groups.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.items.map((m) => (
                      <option key={m.name} value={m.name}>
                        {m.name} · {courtesy ? fmtMoneyExact(m.price) : m.price > 0 ? `+${fmtMoneyExact(m.price)}` : 'incluido'}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <option value={OTHER}>{otherLabel}</option>
              </Select>
              {isOther(i) && (
                <div className="flex gap-2">
                  <Input
                    value={it.name}
                    onChange={(e) => set(i, { name: e.target.value })}
                    placeholder={placeholder}
                    autoFocus={typing.has(i)}
                    className="min-w-0 flex-1"
                  />
                  <Input
                    inputMode="decimal"
                    defaultValue={it.price != null ? amountText(it.price) : ''}
                    onChange={(e) => set(i, { price: e.target.value.trim() ? parseAmount(e.target.value) : undefined })}
                    placeholder="Precio €"
                    aria-label="Precio"
                    className="w-24 shrink-0"
                  />
                </div>
              )}
              {editablePrice && !!it.name && !isOther(i) && !it.courtesy && (
                <label className="flex w-fit items-center gap-2 text-[13px] text-ink-2">
                  Precio por unidad
                  <Input
                    key={it.name}
                    inputMode="decimal"
                    defaultValue={amountText(it.price ?? listed.get(it.name))}
                    onChange={(e) => set(i, { price: e.target.value.trim() ? parseAmount(e.target.value) : listed.get(it.name) })}
                    onFocus={(e) => e.target.select()}
                    aria-label="Precio por unidad"
                    className="h-9 w-24 py-0"
                  />
                  €
                </label>
              )}
              {courtesy && (
                <label className="flex w-fit cursor-pointer items-center gap-2 text-[13px] text-ink-2">
                  <input
                    type="checkbox"
                    checked={!!it.courtesy}
                    onChange={(e) => set(i, { courtesy: e.target.checked || undefined })}
                    className="h-4 w-4 rounded accent-[rgb(var(--accent))]"
                  />
                  Cortesía <span className="text-ink-3">(0 €)</span>
                </label>
              )}
            </div>
            <div className="flex h-10 shrink-0 items-center rounded-[10px] bg-fill">
              <button
                type="button"
                onClick={() => set(i, { qty: Math.max(1, it.qty - 1) })}
                className="grid h-10 w-8 place-items-center text-ink-2 hover:text-ink"
                aria-label="Una menos"
              >
                <Minus className="h-4 w-4" />
              </button>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={it.qty > 0 ? String(it.qty) : ''}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 3);
                  set(i, { qty: digits ? parseInt(digits, 10) : 0 });
                }}
                onFocus={(e) => e.target.select()}
                onBlur={() => it.qty < 1 && set(i, { qty: 1 })}
                className="tabular h-10 w-9 bg-transparent text-center text-[15px] font-semibold outline-none focus:rounded-md focus:bg-surface"
                aria-label="Cantidad"
              />
              <button
                type="button"
                onClick={() => set(i, { qty: it.qty + 1 })}
                className="grid h-10 w-8 place-items-center text-ink-2 hover:text-ink"
                aria-label="Una más"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => remove(i)}
              className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-fill hover:text-red"
              aria-label="Quitar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => onChange([...items, { name: '', qty: 1 }])}
        className="mt-2 flex items-center gap-1.5 text-[14px] font-medium text-accent hover:opacity-70"
      >
        <Plus className="h-4 w-4" /> {addLabel}
      </button>
    </div>
  );
}

const cleanItems = (items: OrderItem[]): OrderItem[] =>
  items
    .map((i) => {
      const name = i.name.trim();
      const price = i.price ?? menuPrice(name);
      return { name, qty: Math.max(1, Math.round(i.qty) || 1), ...(price != null ? { price } : {}), ...(i.courtesy ? { courtesy: true } : {}) };
    })
    .filter((i) => i.name);

// =====================================================================
//  Reserva
// =====================================================================

interface ReservationFormState {
  date: string;
  table_id: string;
  customer_name: string;
  guests: string;
  arrival_time: string;
  min_spend: string;
  deposit: string;
  /** Cómo se cobra ('' = sin marcar) */
  payment_method: ReservationPayment | '';
  /** Cobro mixto: cuánto en efectivo y cuánto con tarjeta */
  payment_cash: string;
  payment_card: string;
  bottles: OrderItem[];
  mixers: OrderItem[];
  total_amount: string;
  status: ReservationStatus;
  rrpp_id: string;
  host_rrpp_id: string;
  notes: string;
}

const toForm = (date: string, r?: Reservation | null, table?: VipTable | null, rrppId?: string | null): ReservationFormState => ({
  date: r?.date ?? date,
  table_id: r?.table_id ?? table?.id ?? '',
  customer_name: r?.customer_name ?? '',
  guests: String(r?.guests ?? ''),
  arrival_time: hhmm(r?.arrival_time),
  min_spend: amountText(r ? r.min_spend : table?.min_spend),
  deposit: r && r.deposit ? amountText(r.deposit) : '',
  payment_method: r?.payment_method ?? '',
  payment_cash: r?.payment_method === 'mixed' ? amountText(r.payment_cash) : '',
  payment_card: r?.payment_method === 'mixed' ? amountText(r.payment_card) : '',
  bottles: r?.bottles?.length ? r.bottles.map((b) => ({ ...b })) : [{ name: '', qty: 1 }],
  mixers: r?.mixers?.length ? r.mixers.map((m) => ({ ...m })) : [],
  total_amount: amountText(r?.total_amount),
  status: r?.status ?? 'pending',
  // "Otros" y "Empresa" van en el mismo desplegable que los RRPP
  rrpp_id: r ? (r.rrpp_origin ? ORIGIN_PREFIX + r.rrpp_origin : (r.rrpp_id ?? '')) : (rrppId ?? ''),
  host_rrpp_id: r?.host_rrpp_id ?? '',
  notes: r?.notes ?? '',
});

export function ReservationForm({
  open,
  onClose,
  date,
  tables,
  reservations,
  reservation,
  table,
  replaces,
  onAddBottles,
  staff,
  canEdit,
  myEmployeeId,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  /** Noche que se está viendo */
  date: string;
  tables: VipTable[];
  /** Reservas de esa noche (para saber qué reservados están ocupados) */
  reservations: Reservation[];
  reservation?: Reservation | null;
  /** Reservado elegido al crear desde la lista de reservados */
  table?: VipTable | null;
  /** Cliente nuevo en un reservado ocupado: esta reserva pasa a "Se ha ido" al crear la nueva */
  replaces?: Reservation | null;
  /** "Añadir botellas": preguntar antes si es el mismo cliente o uno nuevo (si no, se abre el pedido nuevo) */
  onAddBottles?: (reservation: Reservation) => void;
  /** RRPP que se pueden elegir como "RRPP" y "RRPP que atiende" */
  staff: StaffOption[];
  canEdit: boolean;
  myEmployeeId: string | null;
  onSaved: () => void;
}) {
  const { toast, confirm } = useFeedback();
  const [f, setF] = useState(() => toForm(date, reservation, table));
  const [saving, setSaving] = useState(false);
  // Añadiendo botellas en un pedido nuevo
  const [adding, setAdding] = useState(false);
  // El coste total se calcula con la carta hasta que se escribe a mano
  const [autoTotal, setAutoTotal] = useState(true);
  // Se rellena al abrir (o al cambiar de reserva o de reservado), no cada vez que se recargan los datos
  // de la página: si no, lo que se está escribiendo se borraría con cada actualización
  useEffect(() => {
    if (!open) return;
    setF(toForm(date, reservation, table, myEmployeeId && staff.some((s) => s.id === myEmployeeId) ? myEmployeeId : null));
    setAutoTotal(
      !reservation ||
        reservation.total_amount == null ||
        Math.abs(reservation.total_amount - itemsTotal(allBottles(reservation)) - itemsTotal(allMixers(reservation))) < 0.005,
    );
    setAdding(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, date, reservation?.id, table?.id, myEmployeeId]);
  const set = <K extends keyof ReservationFormState>(k: K, v: ReservationFormState[K]) => setF((s) => ({ ...s, [k]: v }));
  // El total incluye los pedidos añadidos después (que no se editan aquí)
  const menuTotal = (s: Pick<ReservationFormState, 'bottles' | 'mixers'>) =>
    round2(itemsTotal(s.bottles) + itemsTotal(s.mixers) + extraOrdersTotal(reservation));
  const totalText = (n: number) => (n > 0 ? (Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',')) : '');
  const setItems = (k: 'bottles' | 'mixers', v: OrderItem[]) =>
    setF((s) => {
      const next = { ...s, [k]: v };
      return autoTotal ? { ...next, total_amount: totalText(menuTotal(next)) } : next;
    });
  const computed = menuTotal(f);

  // ---- Cobro ----
  const payment: PaymentState = { method: f.payment_method, cash: f.payment_cash, card: f.payment_card };
  const billTotal = f.total_amount.trim() ? parseAmount(f.total_amount) : 0;
  const setPayment = (p: PaymentState) => setF((s) => ({ ...s, payment_method: p.method, payment_cash: p.cash, payment_card: p.card }));

  const taken = new Set(
    f.date === date
      ? reservations
          .filter((r) => r.id !== reservation?.id && r.id !== replaces?.id && r.table_id && occupiesTable(r))
          .map((r) => r.table_id!)
      : [],
  );
  // El cliente anterior se ha ido sólo si el nuevo se sienta en su mismo reservado esa noche
  const leaving = !reservation && replaces && f.table_id === replaces.table_id && f.date === replaces.date ? replaces : null;
  const selected = tables.find((t) => t.id === f.table_id);
  const guests = parseInt(f.guests, 10) || 0;

  function chooseTable(id: string) {
    const t = tables.find((x) => x.id === id);
    setF((s) => ({
      ...s,
      table_id: id,
      min_spend: t?.min_spend != null && (!s.min_spend || !reservation) ? amountText(t.min_spend) : s.min_spend,
    }));
  }

  async function submit() {
    if (!f.customer_name.trim()) return toast.error('Escribe el nombre del cliente');
    if (guests < 1) return toast.error('Indica cuántas personas vienen');
    if (!f.date) return toast.error('Elige la noche');
    if (paymentMissingSplit(payment)) return toast.error('Pon cuánto se cobra en efectivo y cuánto con tarjeta');
    setSaving(true);
    try {
      const values: Partial<Reservation> = {
        date: f.date,
        table_id: f.table_id || null,
        customer_name: f.customer_name.trim(),
        guests,
        arrival_time: f.arrival_time || null,
        min_spend: f.min_spend.trim() ? parseAmount(f.min_spend) : null,
        deposit: parseAmount(f.deposit),
        ...paymentValues(payment),
        bottles: cleanItems(f.bottles),
        mixers: cleanItems(f.mixers),
        total_amount: f.total_amount.trim() ? parseAmount(f.total_amount) : null,
        status: f.status,
        notes: f.notes.trim() || null,
        ...(f.rrpp_id.startsWith(ORIGIN_PREFIX)
          ? { rrpp_id: null, rrpp_origin: f.rrpp_id.slice(ORIGIN_PREFIX.length) as ReservationOrigin }
          : { rrpp_id: f.rrpp_id || null, rrpp_origin: null }),
        host_rrpp_id: f.host_rrpp_id || null,
      };
      if (reservation) await api.reservations.update(reservation.id, values);
      else if (leaving) {
        // Primero se libera el reservado; si la nueva no se puede crear, el anterior vuelve a como estaba
        await api.reservations.update(leaving.id, { status: 'left' });
        try {
          await api.reservations.create(values);
        } catch (e) {
          await api.reservations.update(leaving.id, { status: leaving.status }).catch(() => undefined);
          throw e;
        }
      } else await api.reservations.create(values);
      toast.success(reservation ? 'Reserva actualizada' : leaving ? `Reserva creada · ${leaving.customer_name}: se ha ido` : 'Reserva creada');
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function removeOrder(index: number) {
    if (!reservation) return;
    const order = reservation.extra_orders?.[index];
    if (!order) return;
    if (!(await confirm({ title: `¿Quitar el pedido ${index + 2}?`, message: itemsText(order.bottles) || undefined, confirmLabel: 'Quitar', destructive: true }))) return;
    try {
      const orderTotal = round2(itemsTotal(order.bottles) + itemsTotal(order.mixers));
      await api.reservations.update(reservation.id, {
        extra_orders: (reservation.extra_orders ?? []).filter((_, i) => i !== index),
        total_amount: reservation.total_amount != null ? Math.max(0, round2(reservation.total_amount - orderTotal)) : null,
      });
      toast.success('Pedido quitado');
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function remove() {
    if (!reservation) return;
    if (
      !(await confirm({
        title: '¿Eliminar la reserva?',
        message: 'Si el cliente no viene, mejor márcala como "No vino" o "Cancelada".',
        confirmLabel: 'Eliminar',
        destructive: true,
      }))
    )
      return;
    try {
      await api.reservations.remove(reservation.id);
      toast.success('Reserva eliminada');
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  // Reserva de otro RRPP: sólo consulta
  if (reservation && !canEdit) {
    const t = tables.find((x) => x.id === reservation.table_id);
    const st = RESERVATION_STATUS[reservation.status];
    return (
      <Modal open={open} onClose={onClose} title="Reserva">
        <div className="space-y-4">
          <div className="text-center">
            <div className="text-[22px] font-semibold tracking-tight">{reservation.customer_name}</div>
            <div className="mt-1 text-[14px] text-ink-2">{fmtDateFull(reservation.date)}</div>
            <div className="mt-2">
              <Badge tone={st.tone}>{st.label}</Badge>
            </div>
          </div>
          <List>
            <ListRow title="Reservado" trailing={<span className="text-ink-2">{t ? tableLabel(t) : 'Sin asignar'}</span>} />
            <ListRow title="Número de personas" trailing={<span className="tabular text-ink-2">{reservation.guests}</span>} />
            <ListRow title="Llegada" trailing={<span className="tabular text-ink-2">{hhmm(reservation.arrival_time) || '—'}</span>} />
            <ListRow title="RRPP" trailing={<span className="text-ink-2">{reservation.rrpp_name ?? '—'}</span>} />
            <ListRow title="RRPP que atiende" trailing={<span className="text-ink-2">{reservation.host_rrpp_name ?? '—'}</span>} />
            {reservation.total_amount != null && (
              <ListRow title="Coste total" trailing={<span className="tabular font-semibold">{fmtMoneyExact(reservation.total_amount)}</span>} />
            )}
            <ListRow title="Cobro" trailing={<span className="tabular text-ink-2">{paymentText(reservation) ?? 'Sin marcar'}</span>} />
          </List>
          <OrdersView reservation={reservation} />
          <p className="text-center text-[13px] text-ink-3">Sólo quien la creó, su RRPP, el RRPP que la atiende o un administrador pueden modificarla.</p>
        </div>
      </Modal>
    );
  }

  if (reservation && adding && open)
    return (
      <NewOrderModal
        reservation={reservation}
        onClose={() => setAdding(false)}
        onSaved={() => {
          onSaved();
          onClose();
        }}
      />
    );

  const extras = reservation?.extra_orders ?? [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={reservation ? 'Editar reserva' : 'Nueva reserva'}
      onSubmit={submit}
      submitLabel={reservation ? 'Guardar' : 'Crear'}
      saving={saving}
    >
      <div className="space-y-4">
        {leaving && (
          <p className="rounded-xl bg-fill/60 px-3.5 py-2.5 text-[14px] text-ink-2">
            Al crearla, la reserva de <span className="font-medium text-ink">{leaving.customer_name}</span> queda como «Se ha ido» (sigue
            contando su coste y las comisiones) y el reservado pasa a este cliente.
          </p>
        )}
        <Field label="Cliente">
          <Input
            value={f.customer_name}
            onChange={(e) => set('customer_name', e.target.value)}
            placeholder="Nombre o grupo"
            autoFocus={!reservation}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Número de personas" hint={selected?.capacity && guests > selected.capacity ? `El reservado es para ${selected.capacity}` : undefined}>
            <Input type="number" inputMode="numeric" min={1} value={f.guests} onChange={(e) => set('guests', e.target.value)} />
          </Field>
          <Field label="Hora de llegada">
            <Input type="time" value={f.arrival_time} onChange={(e) => set('arrival_time', e.target.value)} />
          </Field>
        </div>
        <Field label="Noche">
          <Input type="date" value={f.date} onChange={(e) => set('date', e.target.value)} />
        </Field>
        <Field label="Reservado">
          <Select value={f.table_id} onChange={(e) => chooseTable(e.target.value)}>
            <option value="">Sin asignar</option>
            {tables
              .filter((t) => t.active || t.id === f.table_id)
              .map((t) => (
                <option key={t.id} value={t.id} disabled={taken.has(t.id)}>
                  {tableLabel(t)}
                  {t.capacity ? ` · ${t.capacity} pers.` : ''}
                  {taken.has(t.id) ? ' · ocupado' : ''}
                </option>
              ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="RRPP">
            <Select value={f.rrpp_id} onChange={(e) => set('rrpp_id', e.target.value)}>
              <option value="">Sin RRPP</option>
              <optgroup label="RRPP">
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Otros orígenes">
                {(Object.keys(RESERVATION_ORIGINS) as ReservationOrigin[]).map((o) => (
                  <option key={o} value={ORIGIN_PREFIX + o}>
                    {RESERVATION_ORIGINS[o]}
                  </option>
                ))}
              </optgroup>
            </Select>
          </Field>
          <Field label="RRPP que atiende">
            <Select value={f.host_rrpp_id} onChange={(e) => set('host_rrpp_id', e.target.value)}>
              <option value="">Sin asignar</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="space-y-4 rounded-2xl bg-fill/50 p-3.5">
          {extras.length > 0 && <div className="text-[12px] font-semibold uppercase tracking-wide text-ink-3">Pedido 1</div>}
          <ItemsEditor
            label="Botellas"
            addLabel="Añadir botella"
            items={f.bottles}
            onChange={(v) => setItems('bottles', v)}
            groups={BOTTLE_GROUPS}
            emptyLabel="Elige una botella"
            otherLabel="Otra…"
            placeholder="Escribe la botella"
            courtesy
          />
          <ItemsEditor
            label="Refrescos"
            addLabel="Añadir refresco"
            items={f.mixers}
            onChange={(v) => setItems('mixers', v)}
            groups={MIXER_GROUPS}
            emptyLabel="Elige un refresco"
            otherLabel="Otro…"
            placeholder="Escribe el refresco"
          />
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Coste total (€)"
              hint={
                autoTotal ? (
                  computed > 0 && 'Según la carta'
                ) : computed > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAutoTotal(true);
                      set('total_amount', totalText(computed));
                    }}
                    className="font-medium text-accent hover:opacity-70"
                  >
                    Usar precio de carta ({fmtMoneyExact(computed)})
                  </button>
                ) : undefined
              }
            >
              <Input
                inputMode="decimal"
                value={f.total_amount}
                onChange={(e) => {
                  setAutoTotal(false);
                  set('total_amount', e.target.value);
                }}
                placeholder="0"
              />
            </Field>
            <Field label="Señal cobrada (€)">
              <Input inputMode="decimal" value={f.deposit} onChange={(e) => set('deposit', e.target.value)} placeholder="0" />
            </Field>
          </div>
          <PaymentPicker value={payment} total={billTotal} onChange={setPayment} />
        </div>
        {reservation && (
          <div className="space-y-2">
            {extras.length > 0 && (
              <>
                <div className="px-1 text-[13px] font-medium text-ink-2">Pedidos añadidos</div>
                <OrdersView reservation={{ ...reservation, bottles: [], mixers: [] }} onRemove={removeOrder} />
              </>
            )}
            <Button
              variant="secondary"
              className="w-full"
              icon={<PlusCircle />}
              onClick={() => (onAddBottles ? onAddBottles(reservation) : setAdding(true))}
            >
              Añadir botellas
            </Button>
          </div>
        )}
        <Field label="Estado">
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(RESERVATION_STATUS) as ReservationStatus[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => set('status', s)}
                className={cx(
                  'h-9 rounded-[10px] px-2 text-[13px] font-medium transition',
                  f.status === s ? 'bg-accent text-on-accent shadow-sm' : 'bg-fill text-ink hover:bg-fill-2',
                )}
              >
                {RESERVATION_STATUS[s].label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Notas">
          <Textarea rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Botellas, cumpleaños, peticiones…" />
        </Field>
        {reservation && (
          <Button variant="danger-tinted" className="w-full" icon={<Trash2 />} onClick={remove}>
            Eliminar reserva
          </Button>
        )}
      </div>
    </Modal>
  );
}

// =====================================================================
//  Reservados del local (sólo administrador)
// =====================================================================

interface TableFormState {
  name: string;
  zone: string;
  capacity: string;
  min_spend: string;
  active: boolean;
  notes: string;
}

const toTableForm = (t?: VipTable | null): TableFormState => ({
  name: t?.name ?? '',
  zone: t?.zone ?? '',
  capacity: t?.capacity ? String(t.capacity) : '',
  min_spend: amountText(t?.min_spend),
  active: t?.active ?? true,
  notes: t?.notes ?? '',
});

export function VipTablesManager({
  open,
  onClose,
  tables,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  tables: VipTable[];
  onSaved: () => void;
}) {
  const { toast, confirm } = useFeedback();
  // null = lista · 'new' = nuevo reservado · VipTable = edición
  const [editing, setEditing] = useState<VipTable | 'new' | null>(null);
  const [f, setF] = useState(toTableForm());
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) setEditing(null);
  }, [open]);
  const set = <K extends keyof TableFormState>(k: K, v: TableFormState[K]) => setF((s) => ({ ...s, [k]: v }));
  const zones = [...new Set(tables.map((t) => t.zone).filter(Boolean))] as string[];

  function edit(t: VipTable | 'new') {
    setF(toTableForm(t === 'new' ? null : t));
    setEditing(t);
  }

  async function submit() {
    if (!f.name.trim()) return toast.error('Ponle un nombre al reservado');
    setSaving(true);
    try {
      const values: Partial<VipTable> = {
        name: f.name.trim(),
        zone: f.zone.trim() || null,
        capacity: parseInt(f.capacity, 10) || null,
        min_spend: f.min_spend.trim() ? parseAmount(f.min_spend) : null,
        active: f.active,
        notes: f.notes.trim() || null,
      };
      if (editing && editing !== 'new') await api.vipTables.update(editing.id, values);
      else
        await api.vipTables.create({
          ...values,
          sort: Math.max(0, ...tables.map((t) => t.sort)) + 1,
        });
      toast.success(editing === 'new' ? 'Reservado creado' : 'Cambios guardados');
      onSaved();
      setEditing(null);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function remove(t: VipTable) {
    if (
      !(await confirm({
        title: `¿Eliminar ${t.name}?`,
        message: 'Sus reservas se conservan, pero quedarán sin reservado asignado. Si sólo no se usa, mejor desactívalo.',
        confirmLabel: 'Eliminar',
        destructive: true,
      }))
    )
      return;
    try {
      await api.vipTables.remove(t.id);
      toast.success('Reservado eliminado');
      onSaved();
      setEditing(null);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  if (editing)
    return (
      <Modal
        open={open}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Nuevo reservado' : 'Editar reservado'}
        onSubmit={submit}
        submitLabel={editing === 'new' ? 'Crear' : 'Guardar'}
        saving={saving}
      >
        <div className="space-y-4">
          <button type="button" onClick={() => setEditing(null)} className="-mt-1 flex items-center gap-1 text-[15px] text-accent hover:opacity-70">
            <ChevronLeft className="h-4 w-4" /> Reservados
          </button>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nombre">
              <Input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="VIP 1" autoFocus />
            </Field>
            <Field label="Zona">
              <Input value={f.zone} onChange={(e) => set('zone', e.target.value)} placeholder="Pista, Altillo…" list="vip-zones" />
              <datalist id="vip-zones">
                {zones.map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Capacidad (personas)">
              <Input type="number" inputMode="numeric" min={1} value={f.capacity} onChange={(e) => set('capacity', e.target.value)} />
            </Field>
            <Field label="Consumo mínimo (€)">
              <Input inputMode="decimal" value={f.min_spend} onChange={(e) => set('min_spend', e.target.value)} placeholder="0" />
            </Field>
          </div>
          <Field label="Notas">
            <Textarea rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
          </Field>
          <Switch checked={f.active} onChange={(v) => set('active', v)} label="Activo" description="Los reservados inactivos no se pueden reservar" />
          {editing !== 'new' && (
            <Button variant="danger-tinted" className="w-full" icon={<Trash2 />} onClick={() => remove(editing)}>
              Eliminar reservado
            </Button>
          )}
        </div>
      </Modal>
    );

  return (
    <Modal open={open} onClose={onClose} title="Reservados del local">
      <div className="space-y-4">
        {tables.length ? (
          <List>
            {tables.map((t) => (
              <ListRow
                key={t.id}
                onClick={() => edit(t)}
                chevron
                title={
                  <span className={cx(!t.active && 'text-ink-3')}>
                    {t.name}
                    {!t.active && ' · inactivo'}
                  </span>
                }
                subtitle={
                  [t.zone, t.capacity ? `${t.capacity} pers.` : null, t.min_spend != null ? `mín. ${fmtMoneyExact(t.min_spend)}` : null]
                    .filter(Boolean)
                    .join(' · ') || 'Sin detalles'
                }
              />
            ))}
          </List>
        ) : (
          <EmptyState title="Aún no hay reservados" message="Crea los reservados del local para poder asignarlos a las reservas." />
        )}
        <Button className="w-full" icon={<Plus />} onClick={() => edit('new')}>
          Nuevo reservado
        </Button>
      </div>
    </Modal>
  );
}
