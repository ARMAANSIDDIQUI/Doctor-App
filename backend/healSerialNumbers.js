const path = require("path");
const mongoose = require("mongoose");
const Order = require("./Model/Order");
const Counter = require("./Model/Counter");
const { reassignDailySerialNumbers } = require("./controller/order");
const { syncDailyCounters } = require("./startupCheck");
const { getISTDateParts } = require("./utils/istDate");

const normalizeMongoUri = (rawUri) => {
  let uri = (rawUri || "").trim().replace(/^["']|["']$/g, "");
  if (/\/doctorapp(\?|$)/i.test(uri)) {
    uri = uri.replace(/\/doctorapp(\?|$)/i, "/DoctorApp$1");
  } else if (/\/doctorapplication(\?|$)/i.test(uri)) {
    uri = uri.replace(/\/doctorapplication(\?|$)/i, "/DoctorApplication$1");
  }
  return uri;
};

async function inspectDateSerials(datePrefix) {
  const docs = await Order.find({
    serialNo: new RegExp(`^${datePrefix}\\d+$`),
  })
    .select("_id serialNo createdAt")
    .lean();

  docs.sort((a, b) => {
    const seqA = parseInt(String(a.serialNo).slice(8), 10);
    const seqB = parseInt(String(b.serialNo).slice(8), 10);
    if (seqA !== seqB) return seqA - seqB;
    const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (tA !== tB) return tA - tB;
    return String(a._id).localeCompare(String(b._id));
  });

  let wouldChange = 0;
  let minSeq = docs.length > 0 ? Infinity : 0;
  let maxSeq = 0;
  for (let i = 0; i < docs.length; i++) {
    const seq = parseInt(String(docs[i].serialNo).slice(8), 10);
    if (seq < minSeq) minSeq = seq;
    if (seq > maxSeq) maxSeq = seq;
    const expected = `${datePrefix}${String(i + 1).padStart(2, "0")}`;
    if (docs[i].serialNo !== expected) {
      wouldChange++;
    }
  }

  const counterDoc = await Counter.findOne({ date: datePrefix }).lean();
  return {
    datePrefix,
    orderCount: docs.length,
    minSeq,
    maxSeq,
    wouldChange,
    counterCount: counterDoc ? counterDoc.count : null,
  };
}

async function getStaleCountersPreview() {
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
          count: { $sum: 1 },
          minSeq: { $min: "$seq" },
          maxSeq: { $max: "$seq" },
        },
      },
    ])
    .toArray();

  const maxSeqByDate = new Map(orderAgg.map((r) => [r._id, r.maxSeq || 0]));
  const counters = await Counter.find({}).lean();
  const staleCounters = [];

  for (const c of counters) {
    const expectedMax = maxSeqByDate.get(c.date) || 0;
    if (c.count !== expectedMax) {
      staleCounters.push({
        date: c.date,
        counterCount: c.count,
        expectedMax,
      });
    }
  }

  const gapDates = orderAgg
    .filter((r) => r.minSeq !== 1 || r.maxSeq !== r.count)
    .map((r) => r._id);

  return { staleCounters, gapDates, totalCounters: counters.length };
}

async function healSerialNumbers({
  today = false,
  date = null,
  allGaps = false,
  dryRun = false,
} = {}) {
  const targetDates = new Set();

  if (today) {
    targetDates.add(getISTDateParts(new Date()).ddMMyyyy);
  }
  if (date) {
    if (!/^\d{8}$/.test(String(date).trim())) {
      throw new Error(`Invalid --date value "${date}". Expected DDMMYYYY (8 digits).`);
    }
    targetDates.add(String(date).trim());
  }

  const { staleCounters, gapDates, totalCounters } = await getStaleCountersPreview();

  if (allGaps) {
    for (const d of gapDates) {
      targetDates.add(d);
    }
  }

  const dateReports = [];
  for (const datePrefix of targetDates) {
    const before = await inspectDateSerials(datePrefix);
    if (dryRun) {
      dateReports.push({ mode: "dry-run", before, renumbered: 0, after: before });
    } else {
      const renumbered = await reassignDailySerialNumbers(datePrefix);
      const after = await inspectDateSerials(datePrefix);
      dateReports.push({ mode: "applied", before, renumbered, after });
    }
  }

  let counterResult;
  if (dryRun) {
    counterResult = {
      mode: "dry-run",
      totalCountersChecked: totalCounters,
      staleCountersCount: staleCounters.length,
      staleCountersPreview: staleCounters.slice(0, 20),
    };
  } else {
    counterResult = await syncDailyCounters();
  }

  return {
    dryRun,
    datesProcessed: dateReports,
    counters: counterResult,
  };
}

function parseCliArgs(argv) {
  const opts = { today: false, date: null, allGaps: false, dryRun: false };
  for (const arg of argv) {
    if (arg === "--today") opts.today = true;
    else if (arg === "--all-gaps") opts.allGaps = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg.startsWith("--date=")) opts.date = arg.slice("--date=".length);
  }
  return opts;
}

if (require.main === module) {
  require("dotenv").config({ path: path.join(__dirname, ".env") });
  const opts = parseCliArgs(process.argv.slice(2));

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

      const result = await healSerialNumbers(opts);
      console.log("Serial Number Heal Summary:", JSON.stringify(result, null, 2));

      await mongoose.disconnect();
      process.exit(0);
    } catch (err) {
      console.error("❌ Serial number healing failed:", err);
      await mongoose.disconnect().catch(() => {});
      process.exit(1);
    }
  })();
}

module.exports = { healSerialNumbers, inspectDateSerials };
