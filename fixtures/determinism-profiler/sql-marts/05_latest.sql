create table latest as
select customer_id, arg_max(order_id, items) as biggest_order from staging.orders group by customer_id;
