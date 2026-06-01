const path = require("node:path");
const express = require("express");
const { Pool } = require("pg");
require("dotenv").config();

const app = express();
const port = Number(process.env.PORT) || 3000;

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("Missing DATABASE_URL in .env file.");
  process.exit(1);
}

const useSsl = process.env.DATABASE_SSL !== "false";
const pool = new Pool({
  connectionString: databaseUrl,
  ssl: useSsl ? { rejectUnauthorized: false } : false
});

app.use(express.json());
app.use(express.static(path.join(__dirname)));

function toApiActivity(row) {
  return {
    id: row.id,
    name: row.name,
    totalSeconds: Number(row.total_seconds),
    runningSince: row.running_since ? new Date(row.running_since).toISOString() : null
  };
}

async function getAllActivities() {
  const result = await pool.query(
    `SELECT id, name, total_seconds, running_since
     FROM activities
     ORDER BY created_at ASC`
  );

  return result.rows.map(toApiActivity);
}

function normalizeName(rawName) {
  if (typeof rawName !== "string") {
    return "";
  }
  return rawName.trim();
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/activities", async (_req, res) => {
  try {
    const activities = await getAllActivities();
    res.json({ activities });
  } catch (error) {
    console.error("GET /api/activities failed:", error);
    res.status(500).json({ error: "Could not load activities." });
  }
});

app.post("/api/activities", async (req, res) => {
  const name = normalizeName(req.body.name);

  if (!name) {
    return res.status(400).json({ error: "Activity name is required." });
  }

  if (name.length > 60) {
    return res.status(400).json({ error: "Activity name must be 60 characters or less." });
  }

  try {
    const result = await pool.query(
      `INSERT INTO activities (name)
       VALUES ($1)
       RETURNING id, name, total_seconds, running_since`,
      [name]
    );

    return res.status(201).json({ activity: toApiActivity(result.rows[0]) });
  } catch (error) {
    console.error("POST /api/activities failed:", error);
    return res.status(500).json({ error: "Could not create activity." });
  }
});

app.patch("/api/activities/:id", async (req, res) => {
  const { id } = req.params;
  const name = normalizeName(req.body.name);

  if (!name) {
    return res.status(400).json({ error: "Activity name is required." });
  }

  if (name.length > 60) {
    return res.status(400).json({ error: "Activity name must be 60 characters or less." });
  }

  try {
    const result = await pool.query(
      `UPDATE activities
       SET name = $2
       WHERE id = $1
       RETURNING id, name, total_seconds, running_since`,
      [id, name]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Activity not found." });
    }

    return res.json({ activity: toApiActivity(result.rows[0]) });
  } catch (error) {
    console.error(`PATCH /api/activities/${id} failed:`, error);
    return res.status(500).json({ error: "Could not rename activity." });
  }
});

app.delete("/api/activities/:id", async (req, res) => {
  const { id } = req.params;

  try {
    const result = await pool.query(
      `DELETE FROM activities
       WHERE id = $1
       RETURNING id`,
      [id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Activity not found." });
    }

    return res.json({ ok: true });
  } catch (error) {
    console.error(`DELETE /api/activities/${id} failed:`, error);
    return res.status(500).json({ error: "Could not delete activity." });
  }
});

app.post("/api/activities/:id/start", async (req, res) => {
  const { id } = req.params;
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const target = await client.query(
      `SELECT id, name, running_since
       FROM activities
       WHERE id = $1
       FOR UPDATE`,
      [id]
    );

    if (target.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Activity not found." });
    }

    if (target.rows[0].running_since) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "This activity is already running." });
    }

    const otherRunning = await client.query(
      `SELECT id, name
       FROM activities
       WHERE running_since IS NOT NULL
         AND id <> $1
       LIMIT 1
       FOR UPDATE`,
      [id]
    );

    if (otherRunning.rowCount > 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: `"${otherRunning.rows[0].name}" is already running. Stop it first.`
      });
    }

    const update = await client.query(
      `UPDATE activities
       SET running_since = NOW()
       WHERE id = $1
       RETURNING id, name, total_seconds, running_since`,
      [id]
    );

    await client.query("COMMIT");
    return res.json({ activity: toApiActivity(update.rows[0]) });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(`POST /api/activities/${id}/start failed:`, error);
    return res.status(500).json({ error: "Could not start activity." });
  } finally {
    client.release();
  }
});

app.post("/api/activities/:id/stop", async (req, res) => {
  const { id } = req.params;
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const target = await client.query(
      `SELECT id, running_since
       FROM activities
       WHERE id = $1
       FOR UPDATE`,
      [id]
    );

    if (target.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Activity not found." });
    }

    if (!target.rows[0].running_since) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "This activity is not running." });
    }

    const update = await client.query(
      `UPDATE activities
       SET total_seconds = total_seconds
           + GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - running_since)))::integer),
           running_since = NULL
       WHERE id = $1
       RETURNING id, name, total_seconds, running_since`,
      [id]
    );

    await client.query("COMMIT");
    return res.json({ activity: toApiActivity(update.rows[0]) });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(`POST /api/activities/${id}/stop failed:`, error);
    return res.status(500).json({ error: "Could not stop activity." });
  } finally {
    client.release();
  }
});

app.post("/api/activities/:id/manual", async (req, res) => {
  const { id } = req.params;
  const minutes = Number(req.body.minutes);

  if (!Number.isFinite(minutes) || minutes <= 0) {
    return res.status(400).json({ error: "Minutes must be a number greater than 0." });
  }

  const secondsToAdd = Math.round(minutes * 60);
  if (secondsToAdd <= 0) {
    return res.status(400).json({ error: "Minutes value is too small." });
  }

  try {
    const result = await pool.query(
      `UPDATE activities
       SET total_seconds = total_seconds + $2
       WHERE id = $1
       RETURNING id, name, total_seconds, running_since`,
      [id, secondsToAdd]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Activity not found." });
    }

    return res.json({ activity: toApiActivity(result.rows[0]) });
  } catch (error) {
    console.error(`POST /api/activities/${id}/manual failed:`, error);
    return res.status(500).json({ error: "Could not add manual time." });
  }
});

app.post("/api/activities/:id/reset", async (req, res) => {
  const { id } = req.params;
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const target = await client.query(
      `SELECT id, running_since
       FROM activities
       WHERE id = $1
       FOR UPDATE`,
      [id]
    );

    if (target.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Activity not found." });
    }

    if (target.rows[0].running_since) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Stop the timer before resetting time." });
    }

    const update = await client.query(
      `UPDATE activities
       SET total_seconds = 0
       WHERE id = $1
       RETURNING id, name, total_seconds, running_since`,
      [id]
    );

    await client.query("COMMIT");
    return res.json({ activity: toApiActivity(update.rows[0]) });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(`POST /api/activities/${id}/reset failed:`, error);
    return res.status(500).json({ error: "Could not reset activity time." });
  } finally {
    client.release();
  }
});

app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});
