# PostgreSQL Performance Copilot — MVP Starter

A small, security-first starter for an actionable PostgreSQL performance SaaS.

## MVP architecture

Customer environment:

PostgreSQL/RDS -> Collector -> HTTPS -> SaaS API -> Analyzer -> Findings

The collector runs inside the customer's network and only makes outbound HTTPS calls.

## What this starter includes

- TypeScript / Node.js 22 monorepo
- PostgreSQL collector using `pg`
- Collection of:
  - server/database health
  - active sessions and waits
  - blocking sessions
  - `pg_stat_statements`
  - table health / dead tuples
  - index usage
- Basic query-text redaction
- SaaS ingest API using Fastify
- PostgreSQL control-plane schema
- Deterministic analyzer producing findings
- Docker Compose for the SaaS metadata database

## First-run

1. Start the SaaS metadata database:

```bash
docker compose up -d
```

2. Install dependencies:

```bash
npm install
```

3. Apply the SaaS schema:

```bash
psql postgresql://copilot:copilot@localhost:55432/copilot -f sql/control-plane.sql
```

4. Create a monitoring user on the target PostgreSQL server using `sql/monitoring-role.sql`.

5. Enable `pg_stat_statements` on the monitored database.

6. Run the API:

```bash
export CONTROL_PLANE_DATABASE_URL=postgresql://copilot:copilot@localhost:55432/copilot
npm run dev:api
```

7. Run the collector in another terminal:

```bash
export PGCOPILOT_INSTANCE_ID=11111111-1111-1111-1111-111111111111
export PGCOPILOT_API_KEY=dev-secret
export PGCOPILOT_API_URL=http://localhost:8080
export TARGET_DATABASE_URL='postgresql://pgcopilot_monitor:password@db-host:5432/appdb?sslmode=require'

npm run dev:collector
```

## Product principle

The LLM should **not** decide whether the database has a problem.

Deterministic rules calculate:
- symptom
- severity
- evidence
- confidence
- suggested action

An LLM can later convert those facts into a concise explanation and answer follow-up questions.

## Suggested MVP support

Prioritize PostgreSQL 16–18, while keeping collectors compatible with PostgreSQL 14–18 where practical.

## Next implementation milestones

1. Convert cumulative counters to deltas.
2. Add `stats_reset` detection.
3. Add CloudWatch/RDS metrics.
4. Add time-series baselines.
5. Add plan collection with safe `EXPLAIN (FORMAT JSON)` for SELECT queries.
6. Add incident correlation and root-cause ranking.
7. Add web UI.
