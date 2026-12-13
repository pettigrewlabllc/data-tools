create schema staging;
create table staging.stg_orders as select range as id, (range % 7) as grp, random() as noise from range(1000);
create table by_grp as select grp, count(*) as n, sum(noise) as s from staging.stg_orders group by grp;
