import { Pool } from "pg";
import { collectSnapshot } from "./collect.js";

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
};

const instanceId = required("PGCOPILOT_INSTANCE_ID");
const apiKey = required("PGCOPILOT_API_KEY");
const apiUrl = required("PGCOPILOT_API_URL").replace(/\/$/, "");
const targetDatabaseUrl = required("TARGET_DATABASE_URL");
const intervalMs = Number(process.env.PGCOPILOT_INTERVAL_MS ?? 60000);

const pool = new Pool({
  connectionString: targetDatabaseUrl,
  max: 2,
  application_name: "pgcopilot-collector",
  statement_timeout: 10000,
  query_timeout: 12000
});

async function tick() {
  const started = Date.now();
  try {
    const snapshot = await collectSnapshot(pool, instanceId);

    const response = await fetch(`${apiUrl}/v1/telemetry`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey
      },
      body: JSON.stringify(snapshot)
    });

    if (!response.ok) {
      throw new Error(`Ingest failed: ${response.status} ${await response.text()}`);
    }

    console.log(
      JSON.stringify({
        level: "info",
        message: "snapshot_sent",
        durationMs: Date.now() - started,
        queries: snapshot.queries.length,
        active: snapshot.activity.length,
        blocked: snapshot.blocking.length
      })
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        level: "error",
        message: "collection_failed",
        error: error instanceof Error ? error.message : String(error)
      })
    );
  }
}

await tick();
setInterval(tick, intervalMs);

process.on("SIGTERM", async () => {
  await pool.end();
  process.exit(0);
});
