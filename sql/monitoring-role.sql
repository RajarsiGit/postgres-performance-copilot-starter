-- Run as an administrator on the PostgreSQL instance being monitored.
-- Change the password before use.

CREATE ROLE pgcopilot_monitor
  LOGIN
  PASSWORD 'CHANGE_ME'
  NOSUPERUSER
  NOCREATEDB
  NOCREATEROLE
  INHERIT;

GRANT pg_read_all_stats TO pgcopilot_monitor;
GRANT pg_read_all_settings TO pgcopilot_monitor;

-- Repeat CONNECT for every monitored database.
GRANT CONNECT ON DATABASE postgres TO pgcopilot_monitor;

-- pg_stat_statements itself must be enabled by an administrator.
-- Typical setup:
--
-- shared_preload_libraries = 'pg_stat_statements'
-- compute_query_id = on
--
-- Then, in each database being monitored:
-- CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
