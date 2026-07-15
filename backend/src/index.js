import cors from "cors";
import express from "express";
import { requireApiKey } from "./auth.js";
import correctionsRouter from "./corrections.js";
import { initDb } from "./db.js";

const app = express();
const port = Number(process.env.PORT) || 10000;

app.use(cors({
  origin: true,
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Api-Key"]
}));
app.use(express.json({ limit: "256kb" }));

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "arbitrip-corrections-api" });
});

app.use("/corrections", requireApiKey, correctionsRouter);

app.use((_req, res) => {
  res.status(404).json({ error: "Not found." });
});

async function start() {
  await initDb();
  app.listen(port, () => {
    console.log(`Corrections API listening on port ${port}`);
  });
}

start().catch((error) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
