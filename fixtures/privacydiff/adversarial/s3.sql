CREATE TABLE app_users (
  uid UUID, first_nm VARCHAR, email VARCHAR, pwd_hash VARCHAR, avatar_url VARCHAR,
  yob SMALLINT, height_cm INT, weight_kg NUMERIC, sex CHAR(1), idfa VARCHAR, last_login_ip INET, device_model VARCHAR
);
CREATE TABLE workouts (
  workout_id UUID, uid UUID, start_lat DOUBLE PRECISION, start_lng DOUBLE PRECISION, route_geojson JSONB,
  avg_hr INT, max_heart_rate INT, steps INT, calories INT, city VARCHAR, notes TEXT
);
CREATE TABLE invites (invite_id UUID, inviter_uid UUID, invitee_email VARCHAR, sent_at TIMESTAMP);
