export const NONE_SENTINEL = "none";

export const isNoneDoctorName = (name) =>
  /^none$/i.test(String(name || "").trim());

export const extractDoctorId = (referredBy) => {
  if (referredBy === null || referredBy === undefined || referredBy === 0) {
    return "";
  }
  if (typeof referredBy === "object") {
    const nested = referredBy._id !== undefined ? referredBy._id : referredBy.id;
    return nested ? String(nested).trim() : "";
  }
  const str = String(referredBy).trim();
  if (!str || str === "0") return "";
  return str;
};

export const isNoneReference = (referredBy, doctors = []) => {
  if (referredBy === null || referredBy === undefined || referredBy === 0) {
    return true;
  }
  if (typeof referredBy === "object") {
    if (referredBy.isNone) return true;
    if (referredBy.name && isNoneDoctorName(referredBy.name)) return true;
    const nestedId = extractDoctorId(referredBy);
    if (!nestedId || nestedId.toLowerCase() === NONE_SENTINEL) return true;
    const matched = doctors.find((d) => String(d._id) === nestedId);
    return matched ? isNoneDoctorName(matched.name) : false;
  }
  const str = String(referredBy).trim();
  if (!str || str === "0" || str.toLowerCase() === NONE_SENTINEL) {
    return true;
  }
  const matched = doctors.find((d) => String(d._id) === str);
  return matched ? isNoneDoctorName(matched.name) : false;
};

/**
 * Resolves a doctor object from an order's `referredBy` field, falling back to the
 * loaded `doctors` array or `fetchedDoctorDetails` (strictly matched by ID).
 * Returns `{ _id: 'none', name: 'None', isNone: true }` for explicit None references,
 * or `null` if the ID is non-none and still needs to be loaded.
 */
export const resolveDoctorFromOrder = (
  order,
  doctors = [],
  fetchedDoctorDetails = null
) => {
  const ref = order?.referredBy;

  if (ref && typeof ref === "object" && ref.name) {
    if (isNoneDoctorName(ref.name)) {
      return { ...ref, name: "None", isNone: true };
    }
    return ref;
  }

  const id = extractDoctorId(ref);
  if (!id || id === "0" || id.toLowerCase() === NONE_SENTINEL) {
    return { _id: NONE_SENTINEL, name: "None", isNone: true };
  }

  const fromList = doctors.find((d) => String(d._id) === id);
  if (fromList) {
    if (isNoneDoctorName(fromList.name)) {
      return { ...fromList, name: "None", isNone: true };
    }
    return fromList;
  }

  if (
    fetchedDoctorDetails &&
    typeof fetchedDoctorDetails === "object" &&
    fetchedDoctorDetails._id &&
    String(fetchedDoctorDetails._id) === id
  ) {
    if (isNoneDoctorName(fetchedDoctorDetails.name)) {
      return { ...fetchedDoctorDetails, name: "None", isNone: true };
    }
    return fetchedDoctorDetails;
  }

  return null;
};

export const getDoctorDisplayName = (doctor) => {
  if (!doctor || typeof doctor !== "object" || !doctor.name || isNoneDoctorName(doctor.name)) {
    return "None";
  }
  return String(doctor.name).trim();
};

export const formatDoctorForPdf = (doctor) => {
  const name = getDoctorDisplayName(doctor);
  if (name === "None") {
    return "None";
  }
  if (/^dr\.?\s/i.test(name)) {
    return name;
  }
  return `Dr. ${name}`;
};
