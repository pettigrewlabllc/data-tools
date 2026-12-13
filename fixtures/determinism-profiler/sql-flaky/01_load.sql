create table events as select * from read_csv('data/events.csv', all_varchar = true);
