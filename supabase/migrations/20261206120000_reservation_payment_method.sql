-- =====================================================================
--  Reservados: cómo se cobran, con tarjeta o en efectivo.
--  · Se marca al apuntar el reservado (y se puede cambiar después).
--  · Los reservados que ya estaban quedan sin marcar.
-- =====================================================================

alter table public.reservations
  add column if not exists payment_method text
    check (payment_method in ('card', 'cash'));

comment on column public.reservations.payment_method is 'Cómo se cobra el reservado: card (tarjeta) o cash (efectivo)';
