-- the cause: an unseeded sample of customers
create table panel as
select * from customers using sample 50 percent (bernoulli);
