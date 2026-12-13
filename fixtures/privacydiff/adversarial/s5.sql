CREATE TABLE payees (
  payee_id BIGINT, org_id BIGINT, legal_name VARCHAR, display_name VARCHAR, work_email VARCHAR, title VARCHAR,
  mail_addr VARCHAR, mail_city VARCHAR, mail_state VARCHAR, mail_postal VARCHAR, country_code CHAR(2),
  tin VARCHAR, tin_type VARCHAR, acct_no VARCHAR, routing_no VARCHAR, iban VARCHAR,
  id_doc_type VARCHAR, id_doc_number VARCHAR, selfie_s3_key VARCHAR, face_match_score FLOAT, dob DATE, nationality VARCHAR,
  license_no VARCHAR, serial_number VARCHAR, account_number VARCHAR, salary NUMERIC
);
CREATE TABLE audit_log (event_id BIGINT, actor_user_id BIGINT, ip_addr VARCHAR, user_agent VARCHAR, cookie VARCHAR, routing_key VARCHAR, cell VARCHAR, union_all_flag BOOLEAN);
