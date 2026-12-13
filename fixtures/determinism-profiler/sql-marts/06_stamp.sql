create table run_info as select now() as run_at;
create table tagged as select w.*, (select run_at from run_info) as loaded_at from wide w;
