create table joined as
select o.*, c.segment
from staging.orders o, staging.panel c
where o.customer_id = c.customer_id;
