-- =====================================================================
--  Reservados: cobro mixto, una parte en efectivo y otra con tarjeta.
--  · payment_method admite 'mixed' además de 'card' y 'cash'.
--  · payment_cash / payment_card: cuánto se cobra de cada forma
--    (sólo en los mixtos; en los demás quedan vacíos).
-- =====================================================================

alter table public.reservations drop constraint if exists reservations_payment_method_check;
alter table public.reservations
  add constraint reservations_payment_method_check check (payment_method in ('card', 'cash', 'mixed'));

alter table public.reservations
  add column if not exists payment_cash numeric(10,2) check (payment_cash >= 0),
  add column if not exists payment_card numeric(10,2) check (payment_card >= 0);

comment on column public.reservations.payment_method is 'Cómo se cobra el reservado: card (tarjeta), cash (efectivo) o mixed (parte y parte)';
comment on column public.reservations.payment_cash is 'Cobro mixto: parte en efectivo (€)';
comment on column public.reservations.payment_card is 'Cobro mixto: parte con tarjeta (€)';
