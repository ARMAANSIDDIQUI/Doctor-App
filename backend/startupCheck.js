const mongoose = require("mongoose");
const DoctorDB = require("./Model/Doctor");
const Order = require("./Model/Order");
const Unbilled = require("./Model/Unbilled");
const Counter = require("./Model/Counter");
const { getISTDateParts } = require("./utils/istDate");
const {
  OBJECT_ID_HEX_REGEX,
  extractRawDoctorId,
  isNoneSentinel,
  getOrCreateCanonicalNoneDoctor,
} = require("./utils/doctorReference");

const CHUNK_SIZE = 500;

const isObjectIdInstance = (val) =>
  val instanceof mongoose.Types.ObjectId ||
  (val && typeof val === "object" && val._bsontype === "ObjectId");

async function executeChunkedBulkWrite(collection, ops) {
  let modified = 0;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const result = await collection.bulkWrite(chunk, { ordered: false });
    modified += result.modifiedCount || 0;
  }
  return modified;
}

/**
 * Repairs a MongoDB collection's `referredBy` field using native collection operations
 * so legacy string/object/number/null values can be rescued or normalized into true ObjectIds.
 */
async function repairCollection(collection, label, { noneDoctorId, validIdMap, uniqueNameMap }) {
  const stats = {
    rescuedFromObject: 0,
    rescuedFromName: 0,
    normalizedFromString: 0,
    reassignedToNone: 0,
    totalFixed: 0,
  };

  // Fast path: check distinct referredBy values (indexed on orders) and missing-field count
  const [distinctValues, missingCount] = await Promise.all([
    collection.distinct("referredBy"),
    collection.countDocuments({ referredBy: { $exists: false } }),
  ]);

  const allDistinctValid = distinctValues.every(
    (val) => isObjectIdInstance(val) && validIdMap.has(String(val))
  );

  if (allDistinctValid && missingCount === 0) {
    console.log(`✅ All ${label} records have valid ObjectId doctor references.`);
    return stats;
  }

  const validObjectIds = Array.from(validIdMap.values());
  const badDocs = await collection
    .find({
      $or: [
        { referredBy: { $exists: false } },
        { referredBy: { $not: { $type: "objectId" } } },
        { referredBy: { $nin: validObjectIds } },
      ],
    })
    .project({ _id: 1, referredBy: 1 })
    .toArray();

  if (badDocs.length === 0) {
    console.log(`✅ All ${label} records have valid ObjectId doctor references.`);
    return stats;
  }

  const ops = [];

  for (const doc of badDocs) {
    const rawVal = doc.referredBy;
    let targetObjectId = null;

    if (rawVal && typeof rawVal === "object" && !isObjectIdInstance(rawVal)) {
      // Case 1: Embedded object (e.g. { _id: "...", name: "..." })
      const nestedId = extractRawDoctorId(rawVal);
      if (nestedId && OBJECT_ID_HEX_REGEX.test(nestedId) && validIdMap.has(nestedId)) {
        targetObjectId = validIdMap.get(nestedId);
        stats.rescuedFromObject++;
      } else if (typeof rawVal.name === "string") {
        const nameKey = rawVal.name.trim().toLowerCase();
        if (nameKey && uniqueNameMap.has(nameKey)) {
          targetObjectId = uniqueNameMap.get(nameKey);
          stats.rescuedFromName++;
        }
      }
    } else if (typeof rawVal === "string") {
      const trimmed = rawVal.trim();
      if (OBJECT_ID_HEX_REGEX.test(trimmed) && validIdMap.has(trimmed)) {
        // Case 2: Valid doctor ID stored as string
        targetObjectId = validIdMap.get(trimmed);
        stats.normalizedFromString++;
      } else if (!isNoneSentinel(trimmed)) {
        // Case 3: Unique doctor name stored as string
        const nameKey = trimmed.toLowerCase();
        if (uniqueNameMap.has(nameKey)) {
          targetObjectId = uniqueNameMap.get(nameKey);
          stats.rescuedFromName++;
        }
      }
    } else if (isObjectIdInstance(rawVal) && validIdMap.has(String(rawVal))) {
      targetObjectId = validIdMap.get(String(rawVal));
    }

    if (!targetObjectId) {
      // Case 4: Unrecoverable / missing / sentinel -> assign canonical 'None' doctor
      targetObjectId = noneDoctorId;
      stats.reassignedToNone++;
    }

    ops.push({
      updateOne: {
        filter: { _id: doc._id },
        update: { $set: { referredBy: targetObjectId } },
      },
    });
  }

  if (ops.length > 0) {
    stats.totalFixed = await executeChunkedBulkWrite(collection, ops);
    console.log(
      `✅ Repaired ${stats.totalFixed} ${label} records ` +
        `(normalizedString=${stats.normalizedFromString}, rescuedObject=${stats.rescuedFromObject}, ` +
        `rescuedName=${stats.rescuedFromName}, reassignedNone=${stats.reassignedToNone}).`
    );
  }

  return stats;
}

/**
 * Syncs all daily Counter documents with the actual highest serial sequence in Orders
 * so stale/inflated counters can never cause orders to start above 01 or skip numbers.
 */
async function syncDailyCounters() {
  const orderAgg = await Order.collection
    .aggregate([
      { $match: { serialNo: /^\d{9,}$/ } },
      {
        $project: {
          datePrefix: { $substrCP: ["$serialNo", 0, 8] },
          seq: {
            $convert: {
              input: {
                $substrCP: [
                  "$serialNo",
                  8,
                  { $subtract: [{ $strLenCP: "$serialNo" }, 8] },
                ],
              },
              to: "int",
              onError: 0,
              onNull: 0,
            },
          },
        },
      },
      {
        $group: {
          _id: "$datePrefix",
          maxSeq: { $max: "$seq" },
        },
      },
    ])
    .toArray();

  const maxSeqByDate = new Map(orderAgg.map((r) => [r._id, r.maxSeq || 0]));
  const counters = await Counter.find({}).lean();
  const seenDates = new Set();
  const ops = [];

  for (const c of counters) {
    seenDates.add(c.date);
    const expectedMax = maxSeqByDate.get(c.date) || 0;
    if (c.count !== expectedMax) {
      ops.push({
        updateOne: {
          filter: { _id: c._id },
          update: { $set: { count: expectedMax } },
        },
      });
    }
  }

  const todayPrefix = getISTDateParts(new Date()).ddMMyyyy;
  if (!seenDates.has(todayPrefix) && maxSeqByDate.has(todayPrefix)) {
    ops.push({
      updateOne: {
        filter: { date: todayPrefix },
        update: { $set: { count: maxSeqByDate.get(todayPrefix) } },
        upsert: true,
      },
    });
  }

  let staleCountersFixed = 0;
  if (ops.length > 0) {
    const res = await Counter.bulkWrite(ops, { ordered: false });
    staleCountersFixed = (res.modifiedCount || 0) + (res.upsertedCount || 0);
    console.log(`✅ Synced ${staleCountersFixed} stale daily serial Counters with Orders.`);
  } else {
    console.log("✅ All daily serial Counters are in sync with Orders.");
  }

  return {
    totalCountersChecked: counters.length,
    staleCountersFixed,
  };
}

/**
 * Startup & Auto-Run Database Integrity & Rescue Check:
 * 1. Finds or creates the canonical 'None' placeholder doctor and merges any duplicate 'None' docs.
 * 2. Rescues recoverable `referredBy` references (embedded objects, string ObjectIds, unique names).
 * 3. Reassigns unrecoverable/orphan/missing references to the canonical 'None' doctor.
 * 4. Guarantees every Order and Unbilled record has a true BSON ObjectId pointing to an existing Doctor.
 */
async function runStartupIntegrityCheck() {
  try {
    console.log("🔍 Running Database Doctor Reference Integrity & Auto-Repair Check...");

    // 1. Canonical 'None' doctor + duplicate 'None' consolidation
    const noneDoctors = await DoctorDB.find({ name: /^None$/i })
      .sort({ createdAt: 1, _id: 1 })
      .lean();

    let noneDoctor = noneDoctors[0];
    if (!noneDoctor) {
      noneDoctor = await getOrCreateCanonicalNoneDoctor();
      console.log(`✅ Created canonical 'None' placeholder doctor (ID: ${noneDoctor._id})`);
    } else {
      console.log(`✅ Canonical 'None' placeholder doctor verified (ID: ${noneDoctor._id})`);
    }

    const noneDoctorId = new mongoose.Types.ObjectId(String(noneDoctor._id));

    let duplicateNoneMerged = 0;
    if (noneDoctors.length > 1) {
      const duplicateIds = noneDoctors.slice(1).map((d) => d._id);
      const duplicateMatchers = [];
      for (const dupId of duplicateIds) {
        duplicateMatchers.push(new mongoose.Types.ObjectId(String(dupId)), String(dupId));
      }
      await Promise.all([
        Order.collection.updateMany(
          { referredBy: { $in: duplicateMatchers } },
          { $set: { referredBy: noneDoctorId } }
        ),
        Unbilled.collection.updateMany(
          { referredBy: { $in: duplicateMatchers } },
          { $set: { referredBy: noneDoctorId } }
        ),
      ]);
      const delRes = await DoctorDB.deleteMany({ _id: { $in: duplicateIds } });
      duplicateNoneMerged = delRes.deletedCount || 0;
      console.log(`✅ Consolidated ${duplicateNoneMerged} duplicate 'None' doctor records.`);
    }

    // 2. Load all valid doctors & build lookup maps
    const validDoctors = await DoctorDB.find({}).select("_id name").lean();
    const validIdMap = new Map();
    const nameOccurrences = new Map();

    let nonNoneCount = 0;
    for (const doc of validDoctors) {
      const oid = new mongoose.Types.ObjectId(String(doc._id));
      validIdMap.set(String(oid), oid);

      const trimmedName = String(doc.name || "").trim();
      if (trimmedName && !/^none$/i.test(trimmedName)) {
        nonNoneCount++;
        const lower = trimmedName.toLowerCase();
        if (!nameOccurrences.has(lower)) {
          nameOccurrences.set(lower, []);
        }
        nameOccurrences.get(lower).push(oid);
      }
    }

    // Safety guard: avoid wiping orders if Doctor collection looks unexpectedly empty
    if (nonNoneCount === 0) {
      const existingOrderCount = await Order.collection.estimatedDocumentCount();
      if (existingOrderCount > 0) {
        console.warn(
          "⚠️ Safety guard: 0 non-None doctors found while orders exist. Skipping reassignment."
        );
        return {
          skipped: true,
          noneDoctorId,
        };
      }
    }

    const uniqueNameMap = new Map();
    for (const [lowerName, oids] of nameOccurrences.entries()) {
      if (oids.length === 1) {
        uniqueNameMap.set(lowerName, oids[0]);
      }
    }

    // 3. Repair Orders and Unbilled collections
    const orderStats = await repairCollection(Order.collection, "Orders", {
      noneDoctorId,
      validIdMap,
      uniqueNameMap,
    });
    const unbilledStats = await repairCollection(Unbilled.collection, "Unbilled", {
      noneDoctorId,
      validIdMap,
      uniqueNameMap,
    });

    // 4. Sync daily serial Counters with actual Orders
    const counterStats = await syncDailyCounters();

    console.log("✅ Database Integrity & Auto-Repair Check completed successfully.");
    return {
      noneDoctorId,
      duplicateNoneMerged,
      orders: orderStats,
      unbilled: unbilledStats,
      counters: counterStats,
    };
  } catch (error) {
    console.error("❌ Error during Database Integrity Check:", error);
    throw error;
  }
}

/**
 * Ensures the integrity check runs automatically once per process / serverless cold start.
 * Resets cached promise on failure so transient connection errors can retry cleanly.
 */
function ensureStartupIntegrityCheck() {
  if (!global.__startupIntegrityCheckPromise) {
    global.__startupIntegrityCheckPromise = runStartupIntegrityCheck().catch((err) => {
      global.__startupIntegrityCheckPromise = null;
      console.error("Startup integrity check failed (will retry on next connect):", err.message);
    });
  }
  return global.__startupIntegrityCheckPromise;
}

// Standalone CLI execution support: `node startupCheck.js`
if (require.main === module) {
  const path = require("path");
  require("dotenv").config({ path: path.join(__dirname, ".env") });

  const normalizeMongoUri = (rawUri) => {
    let uri = (rawUri || "").trim().replace(/^["']|["']$/g, "");
    if (/\/doctorapp(\?|$)/i.test(uri)) {
      uri = uri.replace(/\/doctorapp(\?|$)/i, "/DoctorApp$1");
    } else if (/\/doctorapplication(\?|$)/i.test(uri)) {
      uri = uri.replace(/\/doctorapplication(\?|$)/i, "/DoctorApplication$1");
    }
    return uri;
  };

  (async () => {
    try {
      const mongoUri = normalizeMongoUri(process.env.MONGODB_URI);
      if (!mongoUri) {
        throw new Error("MONGODB_URI environment variable is not configured.");
      }
      await mongoose.connect(mongoUri, {
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 8000,
        socketTimeoutMS: 30000,
      });
      console.log(`Connected to DB: ${mongoose.connection.name}`);
      const summary = await runStartupIntegrityCheck();
      console.log("Summary:", JSON.stringify(summary, null, 2));
      await mongoose.disconnect();
      process.exit(0);
    } catch (err) {
      console.error("❌ Standalone DB repair failed:", err);
      await mongoose.disconnect().catch(() => {});
      process.exit(1);
    }
  })();
}

module.exports = { runStartupIntegrityCheck, ensureStartupIntegrityCheck, syncDailyCounters };
