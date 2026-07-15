import { Router } from "express";
import { getPool } from "./db.js";

const router = Router();

const MAX_TEXT = 8000;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

function normalizeText(value) {
  return String(value || "").trim();
}

function clampText(value) {
  const text = normalizeText(value);
  return text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) : text;
}

router.get("/", async (req, res) => {
  try {
    const limit = Math.min(
      MAX_LIMIT,
      Math.max(1, Number.parseInt(String(req.query.limit || DEFAULT_LIMIT), 10) || DEFAULT_LIMIT)
    );

    const result = await getPool().query(
      `
        SELECT
          id,
          original_draft AS "originalDraft",
          ai_suggestion AS "aiSuggestion",
          human_correction AS "humanCorrection",
          language,
          operator_label AS "operatorLabel",
          created_at AS "createdAt"
        FROM corrections
        ORDER BY created_at DESC
        LIMIT $1
      `,
      [limit]
    );

    res.json({ corrections: result.rows });
  } catch (error) {
    console.error("Failed to list corrections:", error);
    res.status(500).json({ error: "Failed to list corrections." });
  }
});

router.post("/", async (req, res) => {
  try {
    const originalDraft = clampText(req.body?.originalDraft);
    const aiSuggestion = clampText(req.body?.aiSuggestion);
    const humanCorrection = clampText(req.body?.humanCorrection);
    const language = normalizeText(req.body?.language).slice(0, 32) || null;
    const operatorLabel = normalizeText(req.body?.operatorLabel).slice(0, 64) || null;

    if (!originalDraft || !aiSuggestion || !humanCorrection) {
      res.status(400).json({
        error: "originalDraft, aiSuggestion, and humanCorrection are required."
      });
      return;
    }

    if (aiSuggestion === humanCorrection) {
      res.status(400).json({
        error: "humanCorrection must differ from aiSuggestion."
      });
      return;
    }

    const result = await getPool().query(
      `
        INSERT INTO corrections (
          original_draft,
          ai_suggestion,
          human_correction,
          language,
          operator_label
        )
        VALUES ($1, $2, $3, $4, $5)
        RETURNING
          id,
          original_draft AS "originalDraft",
          ai_suggestion AS "aiSuggestion",
          human_correction AS "humanCorrection",
          language,
          operator_label AS "operatorLabel",
          created_at AS "createdAt"
      `,
      [originalDraft, aiSuggestion, humanCorrection, language, operatorLabel]
    );

    res.status(201).json({ correction: result.rows[0] });
  } catch (error) {
    console.error("Failed to save correction:", error);
    res.status(500).json({ error: "Failed to save correction." });
  }
});

export default router;
