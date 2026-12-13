select o.order_id, o.region, o.amount, p.segment
from {{ ref('stg_orders') }} o
join {{ ref('int_panel') }} p using (customer_id)
