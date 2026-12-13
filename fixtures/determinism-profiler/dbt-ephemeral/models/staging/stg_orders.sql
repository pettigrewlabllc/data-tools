select order_id, customer_id, region, amount, items
from {{ ref('raw_orders') }}
