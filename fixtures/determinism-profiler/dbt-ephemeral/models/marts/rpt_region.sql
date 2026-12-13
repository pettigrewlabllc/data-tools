select region, count(*) as orders, sum(amount) as revenue
from {{ ref('fct_panel_orders') }}
group by region
