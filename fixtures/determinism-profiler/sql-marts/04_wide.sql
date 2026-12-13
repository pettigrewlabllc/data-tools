create table wide as
pivot joined on region using sum(amount) group by segment;
