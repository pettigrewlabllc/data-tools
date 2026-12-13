CREATE TABLE patients (
  patient_id INT, mrn VARCHAR, pt_name VARCHAR, addr1 VARCHAR, addr2 VARCHAR, city VARCHAR, st CHAR(2), zip5 CHAR(5),
  hm_phone VARCHAR, cell VARCHAR, eml VARCHAR, dob DATE, ssn VARCHAR(11), gender CHAR(1), race_cd VARCHAR, pref_lang VARCHAR,
  ins_carrier VARCHAR, ins_member_id VARCHAR, group_no VARCHAR, guardian_name VARCHAR, guardian_phone VARCHAR, is_minor BOOLEAN,
  emerg_contact_nm VARCHAR, employer VARCHAR
);
CREATE TABLE visits (
  visit_id INT, patient_id INT, visit_dt DATE, dx_code VARCHAR, cpt VARCHAR, rx_name VARCHAR, provider_npi VARCHAR,
  clinical_notes TEXT, xray_image_path VARCHAR, bp_systolic INT
);
CREATE TABLE payments (
  pmt_id INT, patient_id INT, cc_num VARCHAR, cc_exp VARCHAR, cardholder_name VARCHAR, card_type VARCHAR, card_last4 CHAR(4), amt NUMERIC
);
CREATE TABLE portal_sessions (sid VARCHAR, patient_id INT, ip VARCHAR, user_agent VARCHAR, cookie_id VARCHAR, login_ts TIMESTAMP);
