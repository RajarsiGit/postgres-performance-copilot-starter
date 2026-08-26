export type Severity = "info" | "warning" | "critical";

export interface QueryStat {
  queryId: string | null;
  query: string;
  calls: number;
  totalExecMs: number;
  meanExecMs: number;
  rows: number;
  sharedBlksHit: number;
  sharedBlksRead: number;
  tempBlksWritten: number;
}

export interface ActivityStat {
  pid: number;
  user: string | null;
  database: string | null;
  state: string | null;
  waitEventType: string | null;
  waitEvent: string | null;
  queryAgeSeconds: number;
  transactionAgeSeconds: number | null;
  query: string;
}

export interface BlockingStat {
  blockedPid: number;
  blockingPids: number[];
  blockedSeconds: number;
  blockedQuery: string;
}

export interface TableStat {
  schema: string;
  table: string;
  liveTuples: number;
  deadTuples: number;
  seqScan: number;
  seqTupleRead: number;
  idxScan: number | null;
  lastAutoVacuum: string | null;
  lastAutoAnalyze: string | null;
}

export interface IndexStat {
  schema: string;
  table: string;
  index: string;
  scans: number;
  sizeBytes: number;
}

export interface DatabaseHealth {
  version: string;
  currentDatabase: string;
  activeConnections: number;
  maxConnections: number;
  cacheHitRatio: number | null;
  tempBytes: number;
  deadlocks: number;
}

export interface TelemetrySnapshot {
  instanceId: string;
  collectedAt: string;
  database: DatabaseHealth;
  activity: ActivityStat[];
  blocking: BlockingStat[];
  queries: QueryStat[];
  tables: TableStat[];
  indexes: IndexStat[];
}

export interface Finding {
  fingerprint: string;
  category: string;
  severity: Severity;
  confidence: number;
  title: string;
  summary: string;
  evidence: Record<string, unknown>;
  recommendation: {
    action: string;
    sql?: string;
    explanation: string;
  };
}
