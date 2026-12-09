-- Northwind checkout's first schema (sample).
create table orders (
  id integer primary key,
  total integer not null, -- minor units
  currency text not null,
  created_at text not null
);

create table coupons_legacy (
  code text primary key,
  percent_off integer not null,
  expires_on text
);
