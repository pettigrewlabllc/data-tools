CREATE TABLE dim_customer (
  cust_id BIGINT PRIMARY KEY,
  usr_eml VARCHAR(255),
  email_hash CHAR(64),
  fname VARCHAR, lname VARCHAR,
  ph VARCHAR(20),
  mobile_os VARCHAR,
  bill_addr1 VARCHAR, bill_city VARCHAR, bill_state CHAR(2), bill_zip VARCHAR(10),
  bday DATE,
  age INT,
  gndr CHAR(1),
  hh_income INT,
  loyalty_tier VARCHAR,
  email_template_id INT,
  marketing_opt_in BOOLEAN,
  attrs JSON,
  created_at TIMESTAMP
);
CREATE TABLE fct_orders (
  order_id BIGINT, cust_id BIGINT, order_state VARCHAR, ship_addr_id BIGINT, ship_zip VARCHAR,
  card_last4 CHAR(4), card_brand VARCHAR, total_amt DECIMAL(10,2), position INT, long_description TEXT
);
CREATE TABLE web_sessions (
  session_id VARCHAR, anon_id VARCHAR, cust_id BIGINT, client_ip VARCHAR, ua VARCHAR, device_fp VARCHAR,
  screen_orientation VARCHAR, geo_country CHAR(2), geo_region VARCHAR, geo_city VARCHAR, geo_lat DOUBLE, geo_lon DOUBLE,
  page_url VARCHAR, referrer VARCHAR, party_id BIGINT
);
