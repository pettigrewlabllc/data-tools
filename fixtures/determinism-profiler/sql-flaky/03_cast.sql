create table amounts as
select event_id, cast(note as integer) as n from picks;
