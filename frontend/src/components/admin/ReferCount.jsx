import { useState, useEffect, useMemo, useCallback } from "react";
import api from "@/common/axios";
import {
  formatDateDDMMYYYY,
  formatFileDateIST,
  getISTTodayInput,
  getISTMonthBounds,
} from "@/lib/dateUtils";
import { toast } from "react-toastify";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import ISTDateInput from "@/components/ui/ISTDateInput";
import TableScrollContainer from "@/components/ui/TableScrollContainer";
import Loader from "@/components/ui/Loader";
import {
  Download,
  Search,
  RefreshCcw,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Users,
  Tag,
  Activity,
  CheckSquare,
  Calendar,
  Phone,
  MapPin,
  UserCheck,
  X,
} from "lucide-react";

const csvSafe = (field) => {
  const str = String(field === null || typeof field === "undefined" ? "" : field);
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const ReferCount = () => {
  const [categories, setCategories] = useState([]);
  const [deletedCategories, setDeletedCategories] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [excludedCategories, setExcludedCategories] = useState([]);
  const [categorySearch, setCategorySearch] = useState("");
  const [doctorSearch, setDoctorSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [showZeroDoctors, setShowZeroDoctors] = useState(false);
  const [includeNone, setIncludeNone] = useState(false);
  const [sortConfig, setSortConfig] = useState({ key: "name", direction: "asc" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [hoveredDoctor, setHoveredDoctor] = useState(null);
  const [pinnedDoctor, setPinnedDoctor] = useState(null);

  const isInvalidDateRange = Boolean(startDate && endDate && startDate > endDate);

  const fetchMatrixData = useCallback(async () => {
    if (startDate && endDate && startDate > endDate) {
      setError("From Date cannot be later than To Date.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");
    try {
      const params = {};
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;

      const response = await api.get("/orders/refer-count-matrix", { params });
      const fetchedCategories = Array.isArray(response.data?.categories)
        ? response.data.categories
        : [];
      const fetchedDeletedCategories = Array.isArray(response.data?.deletedCategories)
        ? response.data.deletedCategories
        : [];
      const fetchedDoctors = Array.isArray(response.data?.doctors)
        ? response.data.doctors
        : [];

      setCategories(fetchedCategories);
      setDeletedCategories(fetchedDeletedCategories);
      setDoctors(fetchedDoctors);
    } catch (err) {
      console.error("Error fetching refer count matrix:", err);
      const message =
        err.response?.data?.message || "Failed to load referral matrix data.";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    fetchMatrixData();
  }, [fetchMatrixData]);

  const deletedCategoriesSet = useMemo(
    () => new Set(deletedCategories),
    [deletedCategories]
  );

  const excludedCategoriesSet = useMemo(
    () => new Set(excludedCategories),
    [excludedCategories]
  );

  const visibleCategories = useMemo(
    () => categories.filter((cat) => !excludedCategoriesSet.has(cat)),
    [categories, excludedCategoriesSet]
  );

  const filteredCategoryPills = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((cat) => cat.toLowerCase().includes(q));
  }, [categories, categorySearch]);

  // Overall count per category across doctors matching includeNone + doctorSearch (used for filter pill badges)
  const categoryBadgeCounts = useMemo(() => {
    const q = doctorSearch.trim().toLowerCase();
    const totals = {};
    for (const cat of categories) {
      totals[cat] = 0;
    }
    for (const doc of doctors) {
      if (!includeNone && doc.isNone) continue;
      if (q && !String(doc.name || "").toLowerCase().includes(q)) continue;
      for (const cat of categories) {
        totals[cat] += doc.counts?.[cat] || 0;
      }
    }
    return totals;
  }, [doctors, categories, includeNone, doctorSearch]);

  const totalEligibleDoctors = useMemo(() => {
    return doctors.filter((doc) => includeNone || !doc.isNone).length;
  }, [doctors, includeNone]);

  const { filteredRows, hiddenZeroCount } = useMemo(() => {
    const q = doctorSearch.trim().toLowerCase();
    let zeroHidden = 0;

    const computed = [];
    for (const doc of doctors) {
      if (!includeNone && doc.isNone) continue;
      if (q && !String(doc.name || "").toLowerCase().includes(q)) continue;

      const rowTotal = visibleCategories.reduce(
        (sum, cat) => sum + (doc.counts?.[cat] || 0),
        0
      );

      if (!showZeroDoctors && rowTotal === 0) {
        zeroHidden++;
        continue;
      }

      computed.push({
        ...doc,
        rowTotal,
      });
    }

    const compareDoctorNames = (a, b) =>
      String(a.name || "").trim().localeCompare(String(b.name || "").trim(), undefined, {
        sensitivity: "base",
        numeric: true,
      });

    computed.sort((a, b) => {
      const dir = sortConfig.direction === "asc" ? 1 : -1;

      if (sortConfig.key === "name") {
        return compareDoctorNames(a, b) * dir;
      }

      if (sortConfig.key === "total") {
        if (a.rowTotal !== b.rowTotal) {
          return (a.rowTotal - b.rowTotal) * dir;
        }
        return compareDoctorNames(a, b);
      }

      const countA = a.counts?.[sortConfig.key] || 0;
      const countB = b.counts?.[sortConfig.key] || 0;
      if (countA !== countB) {
        return (countA - countB) * dir;
      }
      if (a.rowTotal !== b.rowTotal) {
        return b.rowTotal - a.rowTotal;
      }
      return compareDoctorNames(a, b);
    });

    return { filteredRows: computed, hiddenZeroCount: zeroHidden };
  }, [
    doctors,
    visibleCategories,
    doctorSearch,
    includeNone,
    showZeroDoctors,
    sortConfig,
  ]);

  const { columnTotals, grandTotal } = useMemo(() => {
    const colTotals = {};
    for (const cat of visibleCategories) {
      colTotals[cat] = 0;
    }
    let overall = 0;

    for (const row of filteredRows) {
      overall += row.rowTotal;
      for (const cat of visibleCategories) {
        colTotals[cat] += row.counts?.[cat] || 0;
      }
    }

    return { columnTotals: colTotals, grandTotal: overall };
  }, [filteredRows, visibleCategories]);

  const handleToggleCategory = (categoryName) => {
    setExcludedCategories((prev) => {
      if (prev.includes(categoryName)) {
        return prev.filter((item) => item !== categoryName);
      }
      return [...prev, categoryName];
    });
  };

  const handleSelectAllCategories = () => {
    setExcludedCategories([]);
  };

  const handleClearAllCategories = () => {
    setExcludedCategories(categories);
  };

  const handleSort = (key) => {
    setSortConfig((prev) => {
      if (prev.key === key) {
        return {
          key,
          direction: prev.direction === "desc" ? "asc" : "desc",
        };
      }
      return {
        key,
        direction: key === "name" ? "asc" : "desc",
      };
    });
  };

  const renderSortIcon = (key) => {
    if (sortConfig.key !== key) {
      return <ArrowUpDown className="h-3.5 w-3.5 opacity-40 shrink-0" />;
    }
    return sortConfig.direction === "asc" ? (
      <ArrowUp className="h-3.5 w-3.5 text-indigo-600 dark:text-amber-400 shrink-0" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-indigo-600 dark:text-amber-400 shrink-0" />
    );
  };

  const handleDoctorMouseEnter = (doctor, event) => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia &&
      !window.matchMedia("(hover: hover)").matches
    ) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const cardWidth = 300;
    const cardHeight = 175;
    const left = Math.min(
      Math.max(12, rect.right + 12),
      Math.max(12, window.innerWidth - cardWidth - 12)
    );
    const top =
      rect.top + cardHeight > window.innerHeight - 16
        ? Math.max(12, rect.bottom - cardHeight)
        : Math.max(12, rect.top - 8);
    setHoveredDoctor({ doctor, top, left });
  };

  const handleDoctorMouseLeave = () => {
    setHoveredDoctor(null);
  };

  useEffect(() => {
    if (!hoveredDoctor) return;
    const clearHover = () => setHoveredDoctor(null);
    window.addEventListener("scroll", clearHover, true);
    return () => window.removeEventListener("scroll", clearHover, true);
  }, [hoveredDoctor]);

  const applyPreset = (preset) => {
    if (preset === "all") {
      setStartDate("");
      setEndDate("");
    } else if (preset === "today") {
      const todayStr = getISTTodayInput();
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (preset === "thisMonth") {
      const { start, end } = getISTMonthBounds(0);
      setStartDate(start);
      setEndDate(end);
    } else if (preset === "lastMonth") {
      const { start, end } = getISTMonthBounds(-1);
      setStartDate(start);
      setEndDate(end);
    }
  };

  const resetAllFilters = () => {
    setStartDate("");
    setEndDate("");
    setDoctorSearch("");
    setCategorySearch("");
    setExcludedCategories([]);
    setShowZeroDoctors(false);
    setIncludeNone(false);
    setSortConfig({ key: "name", direction: "asc" });
  };

  const handleDownloadCSV = () => {
    if (visibleCategories.length === 0) {
      toast.warning("Please select at least one test category before downloading CSV.");
      return;
    }
    if (filteredRows.length === 0) {
      toast.warning("No matching doctor rows to export.");
      return;
    }

    const csvCategoryHeaders = visibleCategories.map((cat) =>
      deletedCategoriesSet.has(cat) ? `${cat} (Deleted)` : cat
    );
    const headerRow = ["Sr No", "Doctor Name", ...csvCategoryHeaders, "Total Refers"].map(
      csvSafe
    );

    const dataRows = filteredRows.map((row, idx) => {
      const counts = visibleCategories.map((cat) => row.counts?.[cat] || 0);
      return [idx + 1, row.name || "Unknown", ...counts, row.rowTotal].map(csvSafe);
    });

    const footerRow = [
      "",
      "Total",
      ...visibleCategories.map((cat) => columnTotals[cat] || 0),
      grandTotal,
    ].map(csvSafe);

    const csvLines = [
      headerRow.join(","),
      ...dataRows.map((r) => r.join(",")),
      footerRow.join(","),
    ];

    // UTF-8 BOM ensures Excel opens names & headers cleanly
    const csvContent = "\uFEFF" + csvLines.join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    let fileName;
    if (startDate && endDate) {
      fileName = `Refer_Count_Matrix_${formatFileDateIST(startDate)}_to_${formatFileDateIST(endDate)}.csv`;
    } else if (startDate) {
      fileName = `Refer_Count_Matrix_From_${formatFileDateIST(startDate)}.csv`;
    } else if (endDate) {
      fileName = `Refer_Count_Matrix_Until_${formatFileDateIST(endDate)}.csv`;
    } else {
      fileName = `Refer_Count_Matrix_All_Time_${formatFileDateIST()}.csv`;
    }

    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast.success("CSV downloaded successfully!");
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 mt-16 py-6 sm:py-8 px-2 sm:px-8 w-full max-w-full transition-colors">
      <div className="w-full max-w-full space-y-6">
        {/* Header Banner */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs transition-colors">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-amber-400 bg-indigo-50 dark:bg-amber-950/60 px-3 py-1 rounded-full border border-indigo-200/60 dark:border-amber-800/60">
                Referral Analytics
              </span>
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight mt-2">
              Doctor Refer Count Matrix
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Referral counts by doctor across test categories (counts only) ·{" "}
              <span className="font-semibold text-indigo-600 dark:text-amber-400">
                {startDate || endDate
                  ? `${startDate ? formatDateDDMMYYYY(startDate) : "Start"} – ${endDate ? formatDateDDMMYYYY(endDate) : "Today"} (IST)`
                  : "All Time (IST)"}
              </span>
            </p>
          </div>
          <Button
            onClick={handleDownloadCSV}
            disabled={loading || isInvalidDateRange || visibleCategories.length === 0 || filteredRows.length === 0}
            className="bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-700 text-white font-semibold rounded-xl text-xs px-5 py-2.5 shadow-md shadow-emerald-500/20 active:scale-95 flex items-center gap-2 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Download CSV
          </Button>
        </div>

        {/* KPI Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Doctors Shown
              </p>
              <h3 className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 mt-1">
                {loading ? <Loader variant="inline" size="sm" message="Loading..." className="text-xs" /> : (
                  <>
                    {filteredRows.length}
                    <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 ml-1.5">
                      / {totalEligibleDoctors}
                    </span>
                  </>
                )}
              </h3>
            </div>
            <div className="h-12 w-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-amber-400 flex items-center justify-center border border-indigo-200/50 dark:border-indigo-800/50">
              <Users className="h-6 w-6" />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Selected Categories
              </p>
              <h3 className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 mt-1">
                {loading ? <Loader variant="inline" size="sm" message="Loading..." className="text-xs" /> : (
                  <>
                    {visibleCategories.length}
                    <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 ml-1.5">
                      / {categories.length}
                    </span>
                  </>
                )}
              </h3>
            </div>
            <div className="h-12 w-12 rounded-2xl bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center border border-purple-200/50 dark:border-purple-800/50">
              <Tag className="h-6 w-6" />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Total Referrals
              </p>
              <h3 className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1">
                {loading ? <Loader variant="inline" size="sm" message="Loading..." className="text-xs" /> : grandTotal.toLocaleString("en-IN")}
              </h3>
            </div>
            <div className="h-12 w-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-200/50 dark:border-emerald-800/50">
              <Activity className="h-6 w-6" />
            </div>
          </div>
        </div>

        {/* Filter Controls Card */}
        <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 p-6 shadow-sm space-y-6 transition-colors">
          {/* Test Category Checkbox Filter */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CheckSquare className="h-4 w-4 text-indigo-600 dark:text-amber-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  Filter by Test Categories ({visibleCategories.length} of {categories.length} selected)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-56">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    type="text"
                    placeholder="Filter category names..."
                    value={categorySearch}
                    onChange={(e) => setCategorySearch(e.target.value)}
                    className="pl-8 h-8 text-xs bg-slate-50 dark:bg-slate-900/60 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSelectAllCategories}
                  disabled={categories.length === 0 || visibleCategories.length === categories.length}
                  className="h-8 text-xs rounded-xl border-slate-300 dark:border-slate-700 dark:text-slate-200"
                >
                  Select All
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleClearAllCategories}
                  disabled={visibleCategories.length === 0}
                  className="h-8 text-xs rounded-xl border-slate-300 dark:border-slate-700 dark:text-slate-200"
                >
                  Clear All
                </Button>
              </div>
            </div>

            {categories.length === 0 && !loading ? (
              <p className="text-xs text-slate-400 dark:text-slate-500 italic">
                No test categories found.
              </p>
            ) : filteredCategoryPills.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500 italic">
                No test categories match &ldquo;{categorySearch}&rdquo;.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {filteredCategoryPills.map((cat) => {
                  const isChecked = !excludedCategoriesSet.has(cat);
                  const isDeleted = deletedCategoriesSet.has(cat);
                  const catCount = categoryBadgeCounts[cat] || 0;
                  return (
                    <label
                      key={cat}
                      title={isDeleted ? "Category deleted (showing historical referrals)" : undefined}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer select-none transition-all ${
                        isChecked
                          ? "bg-indigo-50 dark:bg-amber-950/50 text-indigo-700 dark:text-amber-300 border-indigo-300 dark:border-amber-700 shadow-xs"
                          : "bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700/60"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => handleToggleCategory(cat)}
                        className="rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 h-3.5 w-3.5 cursor-pointer"
                      />
                      <span>{cat}</span>
                      {isDeleted && (
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/70">
                          Deleted
                        </span>
                      )}
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                          isChecked
                            ? "bg-indigo-100 dark:bg-amber-900/70 text-indigo-800 dark:text-amber-200"
                            : "bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                        }`}
                      >
                        {catCount}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Date Range, Doctor Search & Options */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-700/80 grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
            <div className="lg:col-span-2 space-y-1.5">
              <Label
                htmlFor="refer-from-date"
                className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1"
              >
                <Calendar className="h-3.5 w-3.5" />
                From Date (DD/MM/YYYY)
              </Label>
              <ISTDateInput
                id="refer-from-date"
                value={startDate}
                onChange={setStartDate}
                invalid={isInvalidDateRange}
                className="bg-slate-50 dark:bg-slate-900/60 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-xs rounded-xl"
              />
            </div>

            <div className="lg:col-span-2 space-y-1.5">
              <Label
                htmlFor="refer-to-date"
                className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1"
              >
                <Calendar className="h-3.5 w-3.5" />
                To Date (DD/MM/YYYY)
              </Label>
              <ISTDateInput
                id="refer-to-date"
                value={endDate}
                onChange={setEndDate}
                invalid={isInvalidDateRange}
                className="bg-slate-50 dark:bg-slate-900/60 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-xs rounded-xl"
              />
            </div>

            <div className="lg:col-span-4 flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant={!startDate && !endDate ? "default" : "outline"}
                size="sm"
                onClick={() => applyPreset("all")}
                className="text-xs rounded-xl h-9"
              >
                All Time
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => applyPreset("today")}
                className="text-xs rounded-xl h-9 dark:border-slate-700 dark:text-slate-200"
              >
                Today
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => applyPreset("thisMonth")}
                className="text-xs rounded-xl h-9 dark:border-slate-700 dark:text-slate-200"
              >
                This Month
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => applyPreset("lastMonth")}
                className="text-xs rounded-xl h-9 dark:border-slate-700 dark:text-slate-200"
              >
                Last Month
              </Button>
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1.5 px-3 h-9 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition-all active:scale-95"
              >
                <RefreshCcw className="w-3.5 h-3.5 text-indigo-600 dark:text-amber-400" />
                Reset
              </button>
            </div>

            <div className="lg:col-span-4 space-y-1.5">
              <Label
                htmlFor="refer-doctor-search"
                className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider"
              >
                Search Doctor
              </Label>
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  id="refer-doctor-search"
                  type="text"
                  placeholder="Search doctor name..."
                  value={doctorSearch}
                  onChange={(e) => setDoctorSearch(e.target.value)}
                  className="pl-9 bg-slate-50 dark:bg-slate-900/60 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-xs rounded-xl"
                />
              </div>
            </div>
          </div>

          {/* Display Toggles */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <div className="flex flex-wrap items-center gap-5">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showZeroDoctors}
                  onChange={(e) => setShowZeroDoctors(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 h-4 w-4 cursor-pointer"
                />
                <span>Show doctors with 0 referrals</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeNone}
                  onChange={(e) => setIncludeNone(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 h-4 w-4 cursor-pointer"
                />
                <span>Include &ldquo;None&rdquo; (Direct Cases)</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSort("name")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all active:scale-95 ${
                    sortConfig.key === "name"
                      ? "bg-indigo-50 dark:bg-amber-950/60 text-indigo-700 dark:text-amber-300 border-indigo-300 dark:border-amber-700 shadow-xs"
                      : "bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
                  }`}
                >
                  {sortConfig.key === "name" && sortConfig.direction === "desc" ? (
                    <ArrowDown className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowUp className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {sortConfig.key === "name" && sortConfig.direction === "desc"
                      ? "Name: Z → A"
                      : "Name: A → Z"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSort("total")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all active:scale-95 ${
                    sortConfig.key === "total"
                      ? "bg-indigo-50 dark:bg-amber-950/60 text-indigo-700 dark:text-amber-300 border-indigo-300 dark:border-amber-700 shadow-xs"
                      : "bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
                  }`}
                >
                  {sortConfig.key === "total" && sortConfig.direction === "asc" ? (
                    <ArrowUp className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowDown className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {sortConfig.key === "total" && sortConfig.direction === "asc"
                      ? "Total: Low → High"
                      : "Total: High → Low"}
                  </span>
                </button>
              </div>

              {!showZeroDoctors && hiddenZeroCount > 0 && (
                <span className="text-xs text-slate-400 dark:text-slate-500 font-medium">
                  {hiddenZeroCount} doctor{hiddenZeroCount === 1 ? "" : "s"} with 0 referrals hidden
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Matrix Table Card */}
        <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 p-3 sm:p-6 shadow-sm space-y-3 sm:space-y-4 transition-colors">
          {error ? (
            <div className="text-center py-12 space-y-3">
              <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">
                {error}
              </p>
              <Button variant="outline" size="sm" onClick={fetchMatrixData}>
                Retry
              </Button>
            </div>
          ) : loading ? (
            <Loader message="Loading referral count matrix..." className="py-12" />
          ) : visibleCategories.length === 0 ? (
            <div className="text-center py-12 space-y-3">
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                No test categories selected. Select one or more categories above to display the matrix.
              </p>
              <Button
                type="button"
                size="sm"
                onClick={handleSelectAllCategories}
                className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs"
              >
                Select All Categories
              </Button>
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="text-center py-12 space-y-2">
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                No doctor referrals found for the selected filters.
              </p>
              {!showZeroDoctors && hiddenZeroCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowZeroDoctors(true)}
                  className="text-xs font-semibold text-indigo-600 dark:text-amber-400 hover:underline"
                >
                  Show {hiddenZeroCount} doctor{hiddenZeroCount === 1 ? "" : "s"} with 0 referrals
                </button>
              )}
            </div>
          ) : (
            <>
              <p className="sm:hidden text-[11px] font-medium text-slate-400 dark:text-slate-500 text-right">
                Swipe left/right to view all tests →
              </p>
              <TableScrollContainer>
              <table className="w-full text-left border-collapse min-w-max">
                <thead>
                  <tr className="bg-slate-50/90 dark:bg-slate-900/80 border-b border-slate-200/80 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 text-xs font-bold uppercase tracking-wider">
                    <th className="hidden sm:table-cell py-3.5 px-4 w-14 text-center">#</th>
                    <th
                      onClick={() => handleSort("name")}
                      className="py-3 px-2.5 sm:py-3.5 sm:px-4 sticky left-0 z-20 bg-slate-50 dark:bg-slate-900 border-r border-slate-200/70 dark:border-slate-700/70 cursor-pointer hover:text-indigo-600 dark:hover:text-amber-400 select-none w-[130px] max-w-[130px] sm:w-auto sm:min-w-[200px] sm:max-w-none"
                    >
                      <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                        <span className="truncate">Doctor Name</span>
                        {renderSortIcon("name")}
                      </div>
                    </th>
                    {visibleCategories.map((cat) => {
                      const isDeleted = deletedCategoriesSet.has(cat);
                      return (
                        <th
                          key={cat}
                          onClick={() => handleSort(cat)}
                          title={isDeleted ? "Category deleted (showing historical referrals)" : undefined}
                          className="py-3.5 px-4 text-center cursor-pointer hover:text-indigo-600 dark:hover:text-amber-400 select-none whitespace-nowrap"
                        >
                          <div className="inline-flex items-center justify-center gap-1.5">
                            <span>{cat}</span>
                            {isDeleted && (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/70">
                                Deleted
                              </span>
                            )}
                            {renderSortIcon(cat)}
                          </div>
                        </th>
                      );
                    })}
                    <th
                      onClick={() => handleSort("total")}
                      className="py-3.5 px-4 text-right cursor-pointer bg-indigo-50/70 dark:bg-amber-950/40 text-indigo-700 dark:text-amber-300 border-l border-indigo-200/60 dark:border-amber-800/50 select-none whitespace-nowrap"
                    >
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <span>Total Refers</span>
                        {renderSortIcon("total")}
                      </div>
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60 text-sm text-slate-700 dark:text-slate-200">
                  {filteredRows.map((row, idx) => (
                    <tr
                      key={row._id}
                      className="group hover:bg-slate-50/80 dark:hover:bg-slate-700/40 transition-colors"
                    >
                      <td className="hidden sm:table-cell py-3 px-4 text-center text-xs font-mono text-slate-400 dark:text-slate-500">
                        {idx + 1}
                      </td>
                      <td
                        onMouseEnter={(e) => handleDoctorMouseEnter(row, e)}
                        onMouseLeave={handleDoctorMouseLeave}
                        onClick={() => {
                          setHoveredDoctor(null);
                          setPinnedDoctor(row);
                        }}
                        className="py-3 px-2.5 sm:px-4 sticky left-0 z-10 bg-white dark:bg-slate-800 group-hover:bg-slate-50 dark:group-hover:bg-slate-700/80 border-r border-slate-200/70 dark:border-slate-700/70 font-semibold text-slate-900 dark:text-white transition-colors cursor-pointer w-[130px] max-w-[130px] sm:w-auto sm:max-w-none"
                      >
                        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                          <span className="truncate hover:text-indigo-600 dark:hover:text-amber-400 hover:underline decoration-dotted underline-offset-4 transition-colors">
                            {row.name}
                          </span>
                          {row.isNone && (
                            <span className="shrink-0 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300">
                              Direct
                            </span>
                          )}
                        </div>
                      </td>

                      {visibleCategories.map((cat) => {
                        const count = row.counts?.[cat] || 0;
                        return (
                          <td key={cat} className="py-3 px-4 text-center whitespace-nowrap">
                            {count > 0 ? (
                              <span className="inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold text-xs border border-indigo-200/60 dark:border-indigo-800/60">
                                {count}
                              </span>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600 text-xs font-medium">
                                0
                              </span>
                            )}
                          </td>
                        );
                      })}

                      <td className="py-3 px-4 text-right whitespace-nowrap bg-indigo-50/30 dark:bg-amber-950/20 border-l border-indigo-100 dark:border-amber-900/40">
                        <span className="inline-flex items-center justify-center min-w-[2.5rem] px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 font-extrabold border border-emerald-200/70 dark:border-emerald-800/70 text-xs">
                          {row.rowTotal}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>

                <tfoot>
                  <tr className="bg-slate-100/90 dark:bg-slate-900/90 border-t-2 border-slate-200 dark:border-slate-700 font-extrabold text-slate-900 dark:text-white">
                    <td className="hidden sm:table-cell py-3.5 px-4 bg-slate-100 dark:bg-slate-900" />
                    <td
                      className="py-3 px-2.5 sm:py-3.5 sm:px-4 sticky left-0 z-10 bg-slate-100 dark:bg-slate-900 border-r border-slate-200/70 dark:border-slate-700/70 text-xs uppercase tracking-wider text-slate-700 dark:text-slate-200 w-[130px] max-w-[130px] sm:w-auto sm:max-w-none truncate"
                    >
                      <span className="sm:hidden">Total ({filteredRows.length})</span>
                      <span className="hidden sm:inline">Total Referrals ({filteredRows.length} Doctors)</span>
                    </td>
                    {visibleCategories.map((cat) => (
                      <td
                        key={cat}
                        className="py-3.5 px-4 text-center text-sm font-extrabold text-indigo-700 dark:text-amber-400 whitespace-nowrap"
                      >
                        {(columnTotals[cat] || 0).toLocaleString("en-IN")}
                      </td>
                    ))}
                    <td className="py-3.5 px-4 text-right text-base font-black text-emerald-700 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/40 border-l border-emerald-200/70 dark:border-emerald-800/50 whitespace-nowrap">
                      {grandTotal.toLocaleString("en-IN")}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </TableScrollContainer>
            </>
          )}
        </div>
      </div>

      {/* Floating Hover Doctor Details Modal */}
      {hoveredDoctor && !pinnedDoctor && (
        <div
          role="dialog"
          aria-label="Doctor details"
          style={{ top: `${hoveredDoctor.top}px`, left: `${hoveredDoctor.left}px` }}
          className="fixed z-50 w-[300px] pointer-events-none rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xl p-4 space-y-3 animate-in fade-in duration-100"
        >
          <div className="flex items-start gap-2.5 border-b border-slate-100 dark:border-slate-700/80 pb-2.5">
            <div className="h-8 w-8 rounded-xl bg-indigo-50 dark:bg-amber-950/60 text-indigo-600 dark:text-amber-400 flex items-center justify-center shrink-0 border border-indigo-200/60 dark:border-amber-800/60">
              <UserCheck className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-amber-400">
                Doctor Details
              </p>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {hoveredDoctor.doctor.name}
              </h4>
            </div>
          </div>

          <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex items-center gap-2">
              <Phone className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="font-semibold text-slate-500 dark:text-slate-400">Phone:</span>
              <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                {hoveredDoctor.doctor.phoneNo && hoveredDoctor.doctor.phoneNo !== 0
                  ? hoveredDoctor.doctor.phoneNo
                  : "N/A"}
              </span>
            </div>
            <div className="flex items-start gap-2">
              <MapPin className="h-3.5 w-3.5 text-rose-500 dark:text-rose-400 shrink-0 mt-0.5" />
              <span className="font-semibold text-slate-500 dark:text-slate-400 shrink-0">Address:</span>
              <span className="font-medium text-slate-800 dark:text-slate-200 break-words">
                {hoveredDoctor.doctor.address || "N/A"}
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-700/80 flex items-center justify-between text-[11px]">
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              Total Refers: {hoveredDoctor.doctor.rowTotal}
            </span>
            <span className="text-slate-400 dark:text-slate-500">Click name to pin</span>
          </div>
        </div>
      )}

      {/* Pinned Doctor Details Modal (on Click) */}
      {pinnedDoctor && (
        <div
          onClick={() => setPinnedDoctor(null)}
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xl p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-700 pb-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 rounded-2xl bg-indigo-50 dark:bg-amber-950/60 text-indigo-600 dark:text-amber-400 flex items-center justify-center shrink-0 border border-indigo-200/60 dark:border-amber-800/60">
                  <UserCheck className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-amber-400">
                    Doctor Details
                  </span>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                    {pinnedDoctor.name}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPinnedDoctor(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
              <div className="flex items-center gap-2.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/70">
                <Phone className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Phone Number
                  </p>
                  <p className="font-mono font-bold text-slate-900 dark:text-white">
                    {pinnedDoctor.phoneNo && pinnedDoctor.phoneNo !== 0
                      ? pinnedDoctor.phoneNo
                      : "N/A"}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/70">
                <MapPin className="h-4 w-4 text-rose-500 dark:text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Address
                  </p>
                  <p className="font-medium text-slate-800 dark:text-slate-200 break-words">
                    {pinnedDoctor.address || "N/A"}
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-between">
              <span className="inline-flex items-center px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 font-bold text-xs border border-emerald-200/60 dark:border-emerald-800/60">
                Total Refers: {pinnedDoctor.rowTotal}
              </span>
              <Button
                type="button"
                size="sm"
                onClick={() => setPinnedDoctor(null)}
                className="rounded-xl text-xs"
              >
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ReferCount;
