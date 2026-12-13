create table orders as select * from read_csv('data/orders.csv');
create table customers as select * from 'data/customers.csv';
