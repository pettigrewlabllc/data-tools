CREATE TABLE crm.contacts (
  contact_id INT, full_name VARCHAR, email VARCHAR, phone VARCHAR, ssn_last4 CHAR(4), dl_number VARCHAR,
  dob DATE, gender VARCHAR, ethnicity VARCHAR, job_title VARCHAR, employer VARCHAR,
  fingerprint_hash VARCHAR, lat DOUBLE, lng DOUBLE, health_plan_id VARCHAR
);
