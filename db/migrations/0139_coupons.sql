-- Coupons move to a table that holds fixed amounts as well as percentages. coupons_legacy stays, read only, until
-- nothing reads it (spec 3.2 §7).
create table coupons (
  code text primary key,
  kind text not null check (kind in ('percent', 'amount')),
  value integer not null,
  expires_on text
);

insert into coupons (code, kind, value, expires_on)
select code, 'percent', percent_off, expires_on from coupons_legacy;
