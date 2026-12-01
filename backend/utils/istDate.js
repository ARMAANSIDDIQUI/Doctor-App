const IST_TIMEZONE = "Asia/Kolkata";
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Extracts IST (UTC+05:30) calendar & clock parts regardless of host OS timezone.
 */
const getISTDateParts = (dateInput = new Date()) => {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();

  const dd = String(day).padStart(2, "0");
  const mm = String(month).padStart(2, "0");
  const yyyy = String(year);
  const hh = String(shifted.getUTCHours()).padStart(2, "0");
  const min = String(shifted.getUTCMinutes()).padStart(2, "0");
  const sec = String(shifted.getUTCSeconds()).padStart(2, "0");

  return {
    year,
    month,
    day,
    dd,
    mm,
    yyyy,
    hh,
    min,
    sec,
    ddMMyyyy: `${dd}${mm}${yyyy}`,
    displayDate: `${dd}/${mm}/${yyyy}`,
    isoDate: `${yyyy}-${mm}-${dd}`,
  };
};

/**
 * Formats any date input as DD/MM/YYYY in IST.
 */
const formatISTDate = (dateInput) => {
  const parts = getISTDateParts(dateInput);
  return parts ? parts.displayDate : "N/A";
};

/**
 * Formats any date input as "DD/MM/YYYY, HH:MM:SS IST".
 */
const formatISTDateTime = (dateInput = new Date()) => {
  const parts = getISTDateParts(dateInput);
  if (!parts) return "N/A";
  return `${parts.displayDate}, ${parts.hh}:${parts.min}:${parts.sec} IST`;
};

/**
 * Builds an exact UTC Date representing 00:00:00.000 or 23:59:59.999 in IST
 * after validating that (year, month, day) is a real calendar date.
 */
const buildISTBoundary = (year, month, day, isEnd = false) => {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }

  const utcMs =
    Date.UTC(
      year,
      month - 1,
      day,
      isEnd ? 23 : 0,
      isEnd ? 59 : 0,
      isEnd ? 59 : 0,
      isEnd ? 999 : 0
    ) - IST_OFFSET_MS;

  return new Date(utcMs);
};

/**
 * Parses DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, or ISO timestamps into an IST day boundary.
 */
const parseISTDateBoundary = (dateStr, isEnd = false) => {
  if (!dateStr) return null;
  const trimmed = String(dateStr).trim();
  if (!trimmed) return null;

  const dmyMatch = trimmed.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10);
    const year = parseInt(dmyMatch[3], 10);
    return buildISTBoundary(year, month, day, isEnd);
  }

  const ymdMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymdMatch) {
    const year = parseInt(ymdMatch[1], 10);
    const month = parseInt(ymdMatch[2], 10);
    const day = parseInt(ymdMatch[3], 10);
    return buildISTBoundary(year, month, day, isEnd);
  }

  const parsed = new Date(trimmed);
  const parts = getISTDateParts(parsed);
  if (!parts) return null;
  return buildISTBoundary(parts.year, parts.month, parts.day, isEnd);
};

/**
 * Returns { start, end } UTC Date boundaries for the IST calendar month of dateInput.
 */
const getISTMonthRange = (dateInput = new Date()) => {
  const parts = getISTDateParts(dateInput);
  if (!parts) return null;
  const lastDay = new Date(Date.UTC(parts.year, parts.month, 0)).getUTCDate();
  return {
    start: buildISTBoundary(parts.year, parts.month, 1, false),
    end: buildISTBoundary(parts.year, parts.month, lastDay, true),
  };
};

module.exports = {
  IST_TIMEZONE,
  IST_OFFSET_MS,
  getISTDateParts,
  formatISTDate,
  formatISTDateTime,
  buildISTBoundary,
  parseISTDateBoundary,
  getISTMonthRange,
};
