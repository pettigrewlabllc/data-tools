-- deterministic view
create view big_orders as
select * from orders where amount > 50;
