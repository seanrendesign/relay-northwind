alter table orders add column coupon_code text references coupons (code);
