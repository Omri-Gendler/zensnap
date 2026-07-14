// Resolve which Arbitrip CS team is on shift right now, given an operator
// region and the current local time.
//
// Rules (intentionally simple for v0.1):
//
//   - Region "il" (Israel ops):
//       * Weekday (Sun–Thu): day 08:00–18:00, night 18:00–08:00 next morning.
//       * Weekend (Fri 00:00 → Sun 00:00): "night shift" the entire window.
//
//   - Region "kyiv" (Kyiv ops):
//       * Weekday (Mon–Fri): day 09:00–18:00, off-hours otherwise.
//       * Weekend (Sat–Sun): off-hours.
//
//   - Region "other" / "unknown":
//       * No team claim. Returns shift "unknown".
//
// Hours and rules will evolve once the team confirms. Touch this file only
// when those facts change.

const SHIFT_HOURS = {
  il: {
    dayStart: 8,
    dayEnd: 18
  },
  kyiv: {
    dayStart: 9,
    dayEnd: 18
  }
};

const ISRAEL_TZ = "Asia/Jerusalem";
const KYIV_TZ = "Europe/Kyiv";

export function resolveTeamShift({ operatorRegion, now = new Date() } = {}) {
  const region = operatorRegion?.region || "unknown";

  if (region === "il") {
    return resolveIsraelShift(now);
  }

  if (region === "kyiv") {
    return resolveKyivShift(now);
  }

  return {
    team: "unknown",
    shift: "unknown",
    isWeekend: false,
    localTime: null,
    timezone: null,
    label: "Unknown region"
  };
}

function resolveIsraelShift(now) {
  const local = getLocalParts(now, ISRAEL_TZ);
  const isWeekend = local.weekday === 5 || local.weekday === 6; // Fri or Sat
  const { dayStart, dayEnd } = SHIFT_HOURS.il;

  if (isWeekend) {
    return {
      team: "il",
      shift: "night",
      isWeekend: true,
      localTime: local.formatted,
      timezone: ISRAEL_TZ,
      label: "Israel ops · weekend night shift"
    };
  }

  const isDay = local.hour >= dayStart && local.hour < dayEnd;
  return {
    team: "il",
    shift: isDay ? "day" : "night",
    isWeekend: false,
    localTime: local.formatted,
    timezone: ISRAEL_TZ,
    label: isDay ? "Israel ops · day shift" : "Israel ops · night shift"
  };
}

function resolveKyivShift(now) {
  const local = getLocalParts(now, KYIV_TZ);
  const isWeekend = local.weekday === 6 || local.weekday === 0; // Sat or Sun
  const { dayStart, dayEnd } = SHIFT_HOURS.kyiv;

  if (isWeekend) {
    return {
      team: "kyiv",
      shift: "off",
      isWeekend: true,
      localTime: local.formatted,
      timezone: KYIV_TZ,
      label: "Kyiv ops · weekend (off-hours)"
    };
  }

  const isDay = local.hour >= dayStart && local.hour < dayEnd;
  return {
    team: "kyiv",
    shift: isDay ? "day" : "off",
    isWeekend: false,
    localTime: local.formatted,
    timezone: KYIV_TZ,
    label: isDay ? "Kyiv ops · day shift" : "Kyiv ops · off-hours"
  };
}

function getLocalParts(now, timezone) {
  // Use Intl to extract the local hour and weekday for the given timezone.
  // Fallback to host clock if Intl fails for any reason.
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hour12: false
    }).formatToParts(now);

    const hourPart = parts.find((p) => p.type === "hour")?.value || "00";
    const minutePart = parts.find((p) => p.type === "minute")?.value || "00";
    const weekdayPart = parts.find((p) => p.type === "weekday")?.value || "Sun";

    // Intl's en-US "hour: 2-digit" with hour12:false may emit "24" for midnight
    // depending on the platform. Normalize.
    let hour = parseInt(hourPart, 10);
    if (Number.isNaN(hour)) hour = 0;
    if (hour === 24) hour = 0;

    const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const weekday = weekdayMap[weekdayPart] ?? now.getUTCDay();

    return {
      hour,
      weekday,
      formatted: `${String(hour).padStart(2, "0")}:${minutePart}`
    };
  } catch {
    return {
      hour: now.getUTCHours(),
      weekday: now.getUTCDay(),
      formatted: `${String(now.getUTCHours()).padStart(2, "0")}:${String(now.getUTCMinutes()).padStart(2, "0")}`
    };
  }
}

export const __testing__ = {
  SHIFT_HOURS,
  ISRAEL_TZ,
  KYIV_TZ,
  getLocalParts
};
