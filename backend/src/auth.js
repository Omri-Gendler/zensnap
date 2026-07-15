export function requireApiKey(req, res, next) {
  const expected = process.env.TEAM_API_KEY;
  if (!expected) {
    res.status(500).json({ error: "TEAM_API_KEY is not configured on the server." });
    return;
  }

  const header = req.get("authorization") || "";
  const token = header.startsWith("Bearer ")
    ? header.slice("Bearer ".length).trim()
    : (req.get("x-api-key") || "").trim();

  if (!token || token !== expected) {
    res.status(401).json({ error: "Unauthorized." });
    return;
  }

  next();
}
