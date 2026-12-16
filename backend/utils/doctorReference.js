const mongoose = require("mongoose");
const DoctorDB = require("../Model/Doctor");

const OBJECT_ID_HEX_REGEX = /^[a-fA-F0-9]{24}$/;

/**
 * Checks whether a value is a strict 24-hex-character ObjectId string.
 */
const isStrictObjectIdString = (val) => {
  return typeof val === "string" && OBJECT_ID_HEX_REGEX.test(val.trim());
};

/**
 * Extracts a raw doctor identifier string from strings, ObjectIds, numbers,
 * or populated/embedded doctor objects.
 */
const extractRawDoctorId = (input) => {
  if (input === null || input === undefined) return null;
  if (input instanceof mongoose.Types.ObjectId) return String(input);

  if (typeof input === "object") {
    if (input._bsontype === "ObjectId" || typeof input.toHexString === "function") {
      return String(input);
    }
    const nested = input._id !== undefined ? input._id : input.id;
    if (nested !== undefined && nested !== input) {
      return extractRawDoctorId(nested);
    }
    return null;
  }

  if (typeof input === "number") return String(input);
  if (typeof input === "string") return input.trim();
  return null;
};

/**
 * Returns true when a raw identifier represents an explicit or empty "None" sentinel.
 */
const isNoneSentinel = (raw) => {
  if (raw === null || raw === undefined || raw === 0) return true;
  const str = String(raw).trim();
  if (str === "") return true;
  return /^(none|0|null|undefined)$/i.test(str);
};

/**
 * Finds the canonical 'None' placeholder doctor (oldest by createdAt/_id) or creates it.
 */
const getOrCreateCanonicalNoneDoctor = async () => {
  const noneDoctors = await DoctorDB.find({ name: /^None$/i }).sort({
    createdAt: 1,
    _id: 1,
  });

  if (noneDoctors.length > 0) {
    return noneDoctors[0];
  }

  const created = await DoctorDB.create({
    name: "None",
    phoneNo: 0,
    address: "N/A",
    totalCommission: 0,
  });
  return created;
};

/**
 * Resolves and validates a referring doctor input into a canonical Doctor ObjectId.
 * Prevents silently falling back to 'None' when an invalid or missing doctor ID is submitted.
 */
const resolveDoctorReference = async (
  rawInput,
  { allowEmptyAsNone = true, requireExisting = true } = {}
) => {
  const raw = extractRawDoctorId(rawInput);
  const noneDoctor = await getOrCreateCanonicalNoneDoctor();

  if (isNoneSentinel(raw)) {
    const rawStr = raw === null || raw === undefined ? "" : String(raw).trim().toLowerCase();
    if (!allowEmptyAsNone && rawStr !== "none" && rawStr !== "0") {
      return {
        ok: false,
        status: 400,
        message: "Please select a valid referring doctor or None.",
      };
    }
    return {
      ok: true,
      doctorId: noneDoctor._id,
      doctor: noneDoctor,
      isNone: true,
    };
  }

  if (!isStrictObjectIdString(raw)) {
    return {
      ok: false,
      status: 400,
      message: "Invalid referring doctor ID format.",
    };
  }

  const oid = new mongoose.Types.ObjectId(raw);

  if (String(oid) === String(noneDoctor._id)) {
    return {
      ok: true,
      doctorId: noneDoctor._id,
      doctor: noneDoctor,
      isNone: true,
    };
  }

  const doctor = await DoctorDB.findById(oid);
  if (!doctor) {
    if (requireExisting) {
      return {
        ok: false,
        status: 400,
        message: "Selected referring doctor does not exist.",
      };
    }
    return {
      ok: true,
      doctorId: noneDoctor._id,
      doctor: noneDoctor,
      isNone: true,
    };
  }

  if (/^none$/i.test(String(doctor.name || "").trim())) {
    return {
      ok: true,
      doctorId: noneDoctor._id,
      doctor: noneDoctor,
      isNone: true,
    };
  }

  return {
    ok: true,
    doctorId: doctor._id,
    doctor,
    isNone: false,
  };
};

module.exports = {
  OBJECT_ID_HEX_REGEX,
  isStrictObjectIdString,
  extractRawDoctorId,
  isNoneSentinel,
  getOrCreateCanonicalNoneDoctor,
  resolveDoctorReference,
};
