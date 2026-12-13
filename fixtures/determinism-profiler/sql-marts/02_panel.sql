create table staging.panel as
select * from staging.customers using sample 50 percent (bernoulli);
