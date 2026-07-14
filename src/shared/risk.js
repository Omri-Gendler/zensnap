export function findRiskFlags(text, riskMarkers) {
  const normalized = text.toLowerCase();

  return riskMarkers.filter((marker) => {
    const escaped = escapeRegExp(marker.toLowerCase()).replace(/\\ /g, "\\s+");
    const pattern = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "iu");
    return pattern.test(normalized);
  });
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

