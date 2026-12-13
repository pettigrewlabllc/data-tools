select customer_id, segment, tenure from {{ ref('raw_customers') }}
