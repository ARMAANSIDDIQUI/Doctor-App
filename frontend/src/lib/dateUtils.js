export const IST_TIMEZONE = "Asia/Kolkata";
export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns IST (UTC+05:30) date parts regardless of the browser/OS local timezone.
 */
export const getISTDateParts = (dateInput = new Date()) => {
  if (!dateInput) return null;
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

  return {
    year,
    month,
    day,
    dd,
    mm,
    yyyy,
    displayDate: `${dd}/${mm}/${yyyy}`,
    isoDate: `${yyyy}-${mm}-${dd}`,
    fileDate: `${dd}-${mm}-${yyyy}`,
  };
};

const isValidCalendarDate = (year, month, day) => {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
};

/**
 * Parses a "DD/MM/YYYY" string into a validated "YYYY-MM-DD" string, or null if invalid.
 */
export const parseDDMMYYYYToISO = (text) => {
  if (!text) return null;
  const match = String(text).trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;

  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const year = parseInt(match[3], 10);

  if (!isValidCalendarDate(year, month, day)) {
    return null;
  }

  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

/**
 * Formats any date input (ISO timestamp, Date, YYYY-MM-DD, or DD/MM/YYYY) as DD/MM/YYYY in IST.
 */
export const formatDateDDMMYYYY = (dateInput) => {
  if (!dateInput) return "N/A";

  if (typeof dateInput === "string") {
    const trimmed = dateInput.trim();
    const ymdMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (ymdMatch) {
      const year = parseInt(ymdMatch[1], 10);
      const month = parseInt(ymdMatch[2], 10);
      const day = parseInt(ymdMatch[3], 10);
      if (!isValidCalendarDate(year, month, day)) return "N/A";
      return `${ymdMatch[3]}/${ymdMatch[2]}/${ymdMatch[1]}`;
    }

    const dmyMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (dmyMatch) {
      const day = parseInt(dmyMatch[1], 10);
      const month = parseInt(dmyMatch[2], 10);
      const year = parseInt(dmyMatch[3], 10);
      if (!isValidCalendarDate(year, month, day)) return "N/A";
      return trimmed;
    }
  }

  const parts = getISTDateParts(dateInput);
  return parts ? parts.displayDate : "N/A";
};

/**
 * Formats a timestamp as "DD/MM/YYYY, hh:mm AM/PM" in IST.
 */
export const formatDateTimeIST = (dateInput) => {
  if (!dateInput) return "N/A";
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    return "N/A";
  }

  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = String(shifted.getUTCFullYear());

  const hours24 = shifted.getUTCHours();
  const ampm = hours24 >= 12 ? "PM" : "AM";
  const hours12 = String(hours24 % 12 || 12).padStart(2, "0");
  const minutes = String(shifted.getUTCMinutes()).padStart(2, "0");

  return `${dd}/${mm}/${yyyy}, ${hours12}:${minutes} ${ampm}`;
};

/**
 * Formats a Date or string into "YYYY-MM-DD" in IST.
 */
export const formatDateInputIST = (dateInput) => {
  if (!dateInput) return "";

  if (typeof dateInput === "string") {
    const trimmed = dateInput.trim();
    const ymdMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (ymdMatch) {
      const year = parseInt(ymdMatch[1], 10);
      const month = parseInt(ymdMatch[2], 10);
      const day = parseInt(ymdMatch[3], 10);
      return isValidCalendarDate(year, month, day) ? trimmed : "";
    }
    const parsedDmy = parseDDMMYYYYToISO(trimmed);
    if (parsedDmy) return parsedDmy;
  }

  const parts = getISTDateParts(dateInput);
  return parts ? parts.isoDate : "";
};

/**
 * Formats a Date or string into "DD-MM-YYYY" in IST for filenames.
 */
export const formatFileDateIST = (dateInput = new Date()) => {
  if (typeof dateInput === "string") {
    const ymdMatch = dateInput.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (ymdMatch) {
      return `${ymdMatch[3]}-${ymdMatch[2]}-${ymdMatch[1]}`;
    }
  }
  const parts = getISTDateParts(dateInput);
  return parts ? parts.fileDate : "";
};

/**
 * Returns today's date as "YYYY-MM-DD" in IST.
 */
export const getISTTodayInput = () => {
  return getISTDateParts(new Date()).isoDate;
};

/**
 * Returns today's date as "DD/MM/YYYY" in IST.
 */
export const getISTTodayDisplay = () => {
  return getISTDateParts(new Date()).displayDate;
};

/**
 * Returns { start, end } in "YYYY-MM-DD" for the IST month offset (0 = current month, -1 = last month).
 */
export const getISTMonthBounds = (monthOffset = 0) => {
  const nowParts = getISTDateParts(new Date());
  const target = new Date(Date.UTC(nowParts.year, nowParts.month - 1 + monthOffset, 1));
  const year = target.getUTCFullYear();
  const month = target.getUTCMonth() + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const mm = String(month).padStart(2, "0");
  return {
    start: `${year}-${mm}-01`,
    end: `${year}-${mm}-${String(lastDay).padStart(2, "0")}`,
  };
};

/**
 * Increments or decrements a YYYY-MM-DD string by 1 day in IST.
 */
export const adjustISTDateInput = (isoDateStr, direction) => {
  const baseIso = isoDateStr && /^\d{4}-\d{2}-\d{2}$/.test(isoDateStr)
    ? isoDateStr
    : getISTTodayInput();
  const [year, month, day] = baseIso.split("-").map((n) => parseInt(n, 10));
  if (!isValidCalendarDate(year, month, day)) {
    return isoDateStr;
  }
  const delta = direction === "increment" ? 1 : -1;
  const shifted = new Date(Date.UTC(year, month - 1, day + delta));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-${String(shifted.getUTCDate()).padStart(2, "0")}`;
};

/**
 * Converts a YYYY-MM-DD string into a local Date object (for react-date-range).
 */
export const isoToLocalDate = (isoDateStr) => {
  if (!isoDateStr) return null;
  const match = String(isoDateStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (!isValidCalendarDate(year, month, day)) return null;
  return new Date(year, month - 1, day);
};
