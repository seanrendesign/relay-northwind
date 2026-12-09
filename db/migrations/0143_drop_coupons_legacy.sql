-- coupons replaced coupons_legacy in release 41, and 0139 copied its rows into coupons. Nothing reads it now, so it
-- goes (spec 3.2 §7).
drop table coupons_legacy;
