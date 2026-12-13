-- old-style comma join, the way a lot of analysts still write it
create table panel_orders as
select o.order_id, o.region, o.amount, p.segment
from big_orders o, panel p
where o.customer_id = p.customer_id;
