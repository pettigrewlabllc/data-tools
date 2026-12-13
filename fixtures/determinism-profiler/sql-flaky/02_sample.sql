-- spot check 20 events
create table picks as
select * from events using sample 20 rows;
