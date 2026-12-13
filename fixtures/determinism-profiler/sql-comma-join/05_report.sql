with by_region as (
  select region, segment, sum(amount) as total
  from panel_orders
  group by region, segment
),
ranked as (
  select *, row_number() over (partition by region order by total desc) as rn
  from by_region
)
select region, segment, total from ranked where rn = 1 order by region;
