import { createHash } from "node:crypto";
import type { Finding, TelemetrySnapshot } from "@pgcopilot/shared";

const fingerprint = (...parts: string[]): string =>
  createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);

export function analyze(snapshot: TelemetrySnapshot): Finding[] {
  const findings: Finding[] = [];

  const connectionUsage =
    snapshot.database.maxConnections > 0
      ? snapshot.database.activeConnections / snapshot.database.maxConnections
      : 0;

  if (connectionUsage >= 0.8) {
    findings.push({
      fingerprint: fingerprint("connections", snapshot.instanceId),
      category: "connections",
      severity: connectionUsage >= 0.95 ? "critical" : "warning",
      confidence: 0.98,
      title: "Connection capacity is running low",
      summary: `${Math.round(connectionUsage * 100)}% of max_connections is currently in use.`,
      evidence: {
        activeConnections: snapshot.database.activeConnections,
        maxConnections: snapshot.database.maxConnections
      },
      recommendation: {
        action: "Investigate connection growth before raising max_connections",
        explanation:
          "Check application pooling, idle sessions and connection leaks. Increasing max_connections can increase memory pressure and is not the first fix."
      }
    });
  }

  for (const block of snapshot.blocking) {
    if (block.blockedSeconds >= 5) {
      findings.push({
        fingerprint: fingerprint("blocking", snapshot.instanceId, block.blockedQuery),
        category: "locking",
        severity: block.blockedSeconds >= 30 ? "critical" : "warning",
        confidence: 1,
        title: "Query is blocked by another PostgreSQL session",
        summary: `PID ${block.blockedPid} has been blocked for ${Math.round(block.blockedSeconds)} seconds.`,
        evidence: block,
        recommendation: {
          action: "Inspect the blocking transaction and its owner",
          explanation:
            "Resolve the blocker rather than terminating the blocked query. Long transactions and application transactions left open are frequent causes."
        }
      });
    }
  }

  for (const activity of snapshot.activity) {
    if (
      activity.transactionAgeSeconds != null &&
      activity.transactionAgeSeconds >= 300
    ) {
      findings.push({
        fingerprint: fingerprint(
          "long-transaction",
          snapshot.instanceId,
          activity.user ?? "unknown"
        ),
        category: "transactions",
        severity: activity.transactionAgeSeconds >= 1800 ? "critical" : "warning",
        confidence: 0.95,
        title: "Long-running transaction detected",
        summary: `PID ${activity.pid} has had a transaction open for ${Math.round(activity.transactionAgeSeconds)} seconds.`,
        evidence: activity,
        recommendation: {
          action: "Find why the application keeps the transaction open",
          explanation:
            "Long transactions can retain dead tuples, delay vacuum cleanup and increase lock contention."
        }
      });
    }
  }

  for (const table of snapshot.tables) {
    const total = table.liveTuples + table.deadTuples;
    const deadRatio = total > 0 ? table.deadTuples / total : 0;

    if (table.deadTuples >= 100_000 && deadRatio >= 0.2) {
      findings.push({
        fingerprint: fingerprint(
          "dead-tuples",
          snapshot.instanceId,
          table.schema,
          table.table
        ),
        category: "vacuum",
        severity: deadRatio >= 0.4 ? "critical" : "warning",
        confidence: 0.9,
        title: `High dead-tuple ratio on ${table.schema}.${table.table}`,
        summary: `${Math.round(deadRatio * 100)}% of estimated tuples are dead.`,
        evidence: {
          ...table,
          deadTupleRatio: deadRatio
        },
        recommendation: {
          action: "Inspect autovacuum behavior and table-specific vacuum settings",
          explanation:
            "Confirm write churn, autovacuum thresholds and whether long transactions are preventing cleanup before manually vacuuming."
        }
      });
    }
  }

  for (const q of snapshot.queries.slice(0, 20)) {
    if (q.calls >= 10 && q.meanExecMs >= 500) {
      findings.push({
        fingerprint: fingerprint(
          "slow-query",
          snapshot.instanceId,
          q.queryId ?? q.query
        ),
        category: "query",
        severity: q.meanExecMs >= 2000 ? "critical" : "warning",
        confidence: 0.85,
        title: "Frequently executed query has high mean latency",
        summary: `${Math.round(q.meanExecMs)} ms mean execution time across ${Math.round(q.calls)} cumulative calls.`,
        evidence: q,
        recommendation: {
          action: "Capture a safe EXPLAIN plan and inspect scan/join estimates",
          explanation:
            "Do not recommend an index from query latency alone. The next step is plan analysis plus table/index statistics."
        }
      });
    }
  }

  return findings;
}
