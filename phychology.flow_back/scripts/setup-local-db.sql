\set ON_ERROR_STOP on

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('flow_app', 'flow_test_app')) THEN
    RAISE EXCEPTION 'A project database role already exists; inspect it before provisioning';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_database WHERE datname IN ('phychology_flow_dev', 'phychology_flow_test')) THEN
    RAISE EXCEPTION 'A project database already exists; inspect it before provisioning';
  END IF;
END
$$;

CREATE ROLE flow_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE flow_test_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
\password flow_app
\password flow_test_app

CREATE DATABASE phychology_flow_dev OWNER flow_app;
CREATE DATABASE phychology_flow_test OWNER flow_test_app;
REVOKE CONNECT ON DATABASE phychology_flow_dev FROM PUBLIC;
REVOKE CONNECT ON DATABASE phychology_flow_test FROM PUBLIC;
GRANT CONNECT ON DATABASE phychology_flow_dev TO flow_app;
GRANT CONNECT ON DATABASE phychology_flow_test TO flow_test_app;
