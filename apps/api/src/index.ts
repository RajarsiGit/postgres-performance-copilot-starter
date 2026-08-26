import Fastify from "fastify";
import { Pool } from "pg";
import type { TelemetrySnapshot } from "@pgcopilot/shared";
import { analyze } from "./analyzer.js";

const dbUrl = process.env.CONTROL_PLANE_DATABASE_URL;
if (!dbUrl) throw new Error("Missing CONTROL_PLANE_DATABASE_URL");

const expectedApiKey = process.env.PGCOPILOT_INGEST_API_KEY ?? "dev-secret";

const db = new Pool({ connectionString: dbUrl, max: 10 });
const app = Fastify({ logger: true });

app.get("/health", async () => ({ ok: true }));

app.post<{ Body: TelemetrySnapshot }>("/v1/telemetry", async (request, reply) => {
  if (request.headers["x-api-key"] !== expectedApiKey) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const snapshot = request.body;
  if (!snapshot?.instanceId || !snapshot?.collectedAt) {
    return reply.code(400).send({ error: "invalid_snapshot" });
  }

  await db.query(
    `INSERT INTO database_instances (id, engine_version, last_seen_at)
     VALUES ($1, $2, now())
     ON CONFLICT (id)
     DO UPDATE SET engine_version = EXCLUDED.engine_version, last_seen_at = now()`,
    [snapshot.instanceId, snapshot.database.version]
  );

  await db.query(
    `INSERT INTO telemetry_snapshots(instance_id, collected_at, payload)
     VALUES ($1, $2, $3::jsonb)`,
    [snapshot.instanceId, snapshot.collectedAt, JSON.stringify(snapshot)]
  );

  const findings = analyze(snapshot);

  for (const f of findings) {
    await db.query(
      `INSERT INTO findings(
        instance_id, fingerprint, category, severity, confidence,
        title, summary, evidence, recommendation
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb)
       ON CONFLICT (instance_id, fingerprint)
       WHERE status = 'open'
       DO UPDATE SET
         detected_at = now(),
         severity = EXCLUDED.severity,
         confidence = EXCLUDED.confidence,
         title = EXCLUDED.title,
         summary = EXCLUDED.summary,
         evidence = EXCLUDED.evidence,
         recommendation = EXCLUDED.recommendation`,
      [
        snapshot.instanceId,
        f.fingerprint,
        f.category,
        f.severity,
        f.confidence,
        f.title,
        f.summary,
        JSON.stringify(f.evidence),
        JSON.stringify(f.recommendation)
      ]
    );
  }

  return reply.code(202).send({ accepted: true, findings: findings.length });
});

app.get<{ Params: { instanceId: string } }>(
  "/v1/instances/:instanceId/findings",
  async request => {
    const { rows } = await db.query(
      `SELECT
         id, detected_at, category, severity, confidence,
         title, summary, evidence, recommendation, status
       FROM findings
       WHERE instance_id = $1
       ORDER BY
         CASE severity WHEN 'critical' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END,
         detected_at DESC
       LIMIT 100`,
      [request.params.instanceId]
    );

    return { findings: rows };
  }
);

const port = Number(process.env.PORT ?? 8080);
await app.listen({ host: "0.0.0.0", port });
