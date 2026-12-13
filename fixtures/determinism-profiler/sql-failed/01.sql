create table t as select range as id, random() as r from range(100);
create table picked as select * from t using sample 10 rows;
select count(*), sum(r) from pickd;
