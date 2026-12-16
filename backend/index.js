// Force Node runtime to use Indian Standard Time (IST) regardless of host server location
process.env.TZ = "Asia/Kolkata";

const express = require("express");
const mongoose = require("mongoose");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const nodeSchedule = require("node-schedule");
const path = require("path");
require("dotenv").config();
// require("dotenv").config({ path: ".env.production" });
const { generateExcelReport } = require("./controller/generateExcel");
const { runStartupIntegrityCheck, ensureStartupIntegrityCheck } = require("./startupCheck");
const { formatISTDate, formatISTDateTime, getISTDateParts } = require("./utils/istDate");

// Importing Routes
const patientRouter = require("./routes/patient-router");
const doctorRouter = require("./routes/doctor-router");
const categoryRouter = require("./routes/category-router");
const subCategoryRouter = require("./routes/subCategory-router");
const orderRouter = require("./routes/order-router");
const adminRouter = require("./routes/admin-router");
const checkAuthRouter = require("./routes/checkAuth-router");
const reportRouter = require("./routes/report-router");
const authRouter = require("./routes/auth-router");
const unbilledRouter = require("./routes/unbilled-router");
const operatorRouter = require("./routes/operator-router");

const app = express();
const PORT = process.env.PORT || 5000;

// MongoDB Connection with Serverless Caching & Automatic Casing Normalization
const normalizeMongoUri = (rawUri) => {
  let uri = (rawUri || "").trim().replace(/^["']|["']$/g, "");
  if (/\/doctorapp(\?|$)/i.test(uri)) {
    uri = uri.replace(/\/doctorapp(\?|$)/i, "/DoctorApp$1");
  } else if (/\/doctorapplication(\?|$)/i.test(uri)) {
    uri = uri.replace(/\/doctorapplication(\?|$)/i, "/DoctorApplication$1");
  }
  return uri;
};

const dbCache =
  global.__mongooseConnectionCache ||
  (global.__mongooseConnectionCache = { conn: null, promise: null });

const connectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    dbCache.conn = mongoose.connection;
    return dbCache.conn;
  }

  const mongoUri = normalizeMongoUri(process.env.MONGODB_URI);
  if (!mongoUri) {
    throw new Error("MONGODB_URI environment variable is not configured.");
  }

  if (!dbCache.promise) {
    dbCache.promise = mongoose
      .connect(mongoUri, {
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 8000,
        socketTimeoutMS: 20000,
        maxPoolSize: 10,
      })
      .then(async (mongooseInstance) => {
        console.log("MongoDB connected");
        dbCache.conn = mongooseInstance.connection;
        await ensureStartupIntegrityCheck();
        return dbCache.conn;
      })
      .catch((error) => {
        dbCache.promise = null;
        throw error;
      });
  }

  return dbCache.promise;
};

const ensureDBConnected = async (req, res, next) => {
  try {
    await connectDB();
    return next();
  } catch (error) {
    console.error("Database connection error:", error.message);
    return res.status(503).json({
      success: false,
      message: "Database connection unavailable.",
      error: error.message,
    });
  }
};

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
// CORS configuration (Allows Cloudflare Pages, local development, and custom domains)
app.use(
  cors({
    origin: "*",
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

// Serve static files from the "public" folder
app.use(express.static(path.join(__dirname, "public")));
app.use(express.static(path.join(__dirname, "dist")));

// Health check endpoint for monitoring and keep-alive
const DB_STATE_LABELS = ["disconnected", "connected", "connecting", "disconnecting"];
app.get("/api/health", (req, res) => {
  const now = new Date();
  res.status(200).json({
    status: "ok",
    dbState: DB_STATE_LABELS[mongoose.connection.readyState] || "unknown",
    date: formatISTDate(now),
    timestampIST: formatISTDateTime(now),
    timestamp: now.toISOString(),
  });
});

// Ensure MongoDB connection is established before handling API requests (serverless-safe)
app.use("/api", ensureDBConnected);
app.use("/admin/api", ensureDBConnected);

// API Routes
app.use("/api/", patientRouter);
app.use("/api/", doctorRouter);
app.use("/api/", categoryRouter);
app.use("/api/", subCategoryRouter);
app.use("/api/", orderRouter);
app.use("/api/", checkAuthRouter);
app.use("/api/", authRouter);
app.use("/api/", unbilledRouter);
app.use("/admin/api/", adminRouter);
app.use("/api/reports", reportRouter); // Route for generating reports
app.use("/api/", operatorRouter);

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "dist", "index.html"));
});

// Database startup, scheduled maintenance jobs, and server startup (Render / Node)
connectDB().catch((error) => console.error("Error connecting to MongoDB:", error));

// Daily Scheduled Job to Auto-Heal Any Corrupt/Orphan Doctor References at 12:05 AM IST
nodeSchedule.scheduleJob({ rule: "5 0 * * *", tz: "Asia/Kolkata" }, async () => {
  try {
    await connectDB();
    await runStartupIntegrityCheck();
  } catch (error) {
    console.error("Error during scheduled DB integrity check:", error);
  }
});

// Scheduled Job to Generate Excel Report on the Last Day of Each Month at 11:55 PM IST
nodeSchedule.scheduleJob({ rule: "55 23 28-31 * *", tz: "Asia/Kolkata" }, async () => {
  const parts = getISTDateParts(new Date());
  const lastDayOfMonth = new Date(Date.UTC(parts.year, parts.month, 0)).getUTCDate();

  if (parts.day === lastDayOfMonth) {
    try {
      console.log("Generating Excel Report...");
      const filePath = await generateExcelReport();
      console.log("Excel Report Generated:", filePath);
    } catch (error) {
      console.error("Error during Excel Report Generation:", error);
    }
  }
});

// Start the Server
app.listen(PORT, () => {
  console.log(`Backend running on port ${PORT}`);
});

module.exports = app;
