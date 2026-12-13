create schema staging;
create table staging.orders as select * from read_csv('data/orders.csv');
create table staging.customers as select * from read_csv('data/customers.csv');
