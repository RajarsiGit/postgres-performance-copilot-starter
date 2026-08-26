import type { Pool } from "pg";
import type {
  ActivityStat,
  BlockingStat,
  DatabaseHealth,
  IndexStat,
  QueryStat,
  TableStat,
  TelemetrySnapshot
} from "@pgcopilot/shared";
import { redactQuery } from "./redact.js";

const n = (v: unknown): number => Number(v ?? 0);

async function collectDatabaseHealth(pool: Pool): Promise<DatabaseHealth> {
  const { rows } = await pool.query(`
    SELECT
      current_setting('server_version') AS version,
      current_database() AS current_database,
      (SELECT count(*) FROM pg_stat_activity) AS active_connections,
      current_setting('max_connections')::int AS max_connections,
      CASE WHEN (blks_hit + blks_read) = 0 THEN NULL
           ELSE blks_hit::numeric / (blks_hit + blks_read)
      END AS cache_hit_ratio,
      temp_bytes,
      deadlocks
    FROM pg_stat_database
    WHERE datname = current_database()
  `);

  const r = rows[0];
  return {
    version: r.version,
    currentDatabase: r.current_database,
    activeConnections: n(r.active_connections),
    maxConnections: n(r.max_connections),
    cacheHitRatio: r.cache_hit_ratio == null ? null : Number(r.cache_hit_ratio),
    tempBytes: n(r.temp_bytes),
    deadlocks: n(r.deadlocks)
  };
}

async function collectActivity(pool: Pool): Promise<ActivityStat[]> {
  const { rows } = await pool.query(`
    SELECT
      pid,
      usename,
      datname,
      state,
      wait_event_type,
      wait_event,
      EXTRACT(EPOCH FROM (clock_timestamp() - query_start)) AS query_age_seconds,
      CASE WHEN xact_start IS NULL THEN NULL
           ELSE EXTRACT(EPOCH FROM (clock_timestamp() - xact_start))
      END AS transaction_age_seconds,
      query
    FROM pg_stat_activity
    WHERE pid <> pg_backend_pid()
      AND state IS DISTINCT FROM 'idle'
    ORDER BY query_start NULLS LAST
    LIMIT 100
  `);

  return rows.map(r => ({
    pid: n(r.pid),
    user: r.usename,
    database: r.datname,
    state: r.state,
    waitEventType: r.wait_event_type,
    waitEvent: r.wait_event,
    queryAgeSeconds: n(r.query_age_seconds),
    transactionAgeSeconds:
      r.transaction_age_seconds == null ? null : n(r.transaction_age_seconds),
    query: redactQuery(r.query ?? "")
  }));
}

async function collectBlocking(pool: Pool): Promise<BlockingStat[]> {
  const { rows } = await pool.query(`
    SELECT
      a.pid AS blocked_pid,
      pg_blocking_pids(a.pid) AS blocking_pids,
      EXTRACT(EPOCH FROM (clock_timestamp() - a.query_start)) AS blocked_seconds,
      a.query AS blocked_query
    FROM pg_stat_activity a
    WHERE cardinality(pg_blocking_pids(a.pid)) > 0
    ORDER BY a.query_start
    LIMIT 100
  `);

  return rows.map(r => ({
    blockedPid: n(r.blocked_pid),
    blockingPids: (r.blocking_pids ?? []).map((x: unknown) => n(x)),
    blockedSeconds: n(r.blocked_seconds),
    blockedQuery: redactQuery(r.blocked_query ?? "")
  }));
}

async function collectQueries(pool: Pool): Promise<QueryStat[]> {
  const ext = await pool.query(`
    SELECT EXISTS (
      SELECT 1
      FROM pg_extension
      WHERE extname = 'pg_stat_statements'
    ) AS enabled
  `);

  if (!ext.rows[0]?.enabled) return [];

  const { rows } = await pool.query(`
    SELECT
      queryid::text,
      query,
      calls,
      total_exec_time,
      mean_exec_time,
      rows,
      shared_blks_hit,
      shared_blks_read,
      temp_blks_written
    FROM pg_stat_statements
    WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
    ORDER BY total_exec_time DESC
    LIMIT 100
  `);

  return rows.map(r => ({
    queryId: r.queryid,
    query: redactQuery(r.query ?? ""),
    calls: n(r.calls),
    totalExecMs: n(r.total_exec_time),
    meanExecMs: n(r.mean_exec_time),
    rows: n(r.rows),
    sharedBlksHit: n(r.shared_blks_hit),
    sharedBlksRead: n(r.shared_blks_read),
    tempBlksWritten: n(r.temp_blks_written)
  }));
}

async function collectTables(pool: Pool): Promise<TableStat[]> {
  const { rows } = await pool.query(`
    SELECT
      schemaname,
      relname,
      n_live_tup,
      n_dead_tup,
      seq_scan,
      seq_tup_read,
      idx_scan,
      last_autovacuum,
      last_autoanalyze
    FROM pg_stat_user_tables
    ORDER BY n_dead_tup DESC
    LIMIT 500
  `);

  return rows.map(r => ({
    schema: r.schemaname,
    table: r.relname,
    liveTuples: n(r.n_live_tup),
    deadTuples: n(r.n_dead_tup),
    seqScan: n(r.seq_scan),
    seqTupleRead: n(r.seq_tup_read),
    idxScan: r.idx_scan == null ? null : n(r.idx_scan),
    lastAutoVacuum: r.last_autovacuum?.toISOString?.() ?? r.last_autovacuum ?? null,
    lastAutoAnalyze: r.last_autoanalyze?.toISOString?.() ?? r.last_autoanalyze ?? null
  }));
}

async function collectIndexes(pool: Pool): Promise<IndexStat[]> {
  const { rows } = await pool.query(`
    SELECT
      s.schemaname,
      s.relname,
      s.indexrelname,
      s.idx_scan,
      pg_relation_size(s.indexrelid) AS size_bytes
    FROM pg_stat_user_indexes s
    ORDER BY pg_relation_size(s.indexrelid) DESC
    LIMIT 1000
  `);

  return rows.map(r => ({
    schema: r.schemaname,
    table: r.relname,
    index: r.indexrelname,
    scans: n(r.idx_scan),
    sizeBytes: n(r.size_bytes)
  }));
}

export async function collectSnapshot(
  pool: Pool,
  instanceId: string
): Promise<TelemetrySnapshot> {
  const [database, activity, blocking, queries, tables, indexes] =
    await Promise.all([
      collectDatabaseHealth(pool),
      collectActivity(pool),
      collectBlocking(pool),
      collectQueries(pool),
      collectTables(pool),
      collectIndexes(pool)
    ]);

  return {
    instanceId,
    collectedAt: new Date().toISOString(),
    database,
    activity,
    blocking,
    queries,
    tables,
    indexes
  };
}
