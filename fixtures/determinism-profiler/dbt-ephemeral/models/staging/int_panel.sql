{{ config(materialized='ephemeral') }}
-- a "representative panel" of customers
select * from {{ ref('stg_customers') }} using sample 50 percent (bernoulli)
