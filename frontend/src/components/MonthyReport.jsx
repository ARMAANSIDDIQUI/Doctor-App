import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useDispatch, useSelector } from "react-redux";
import { fetchOrdersWithFilters } from "../store/order";
import { fetchCategories } from "../store/categories";
import { DateRangePicker } from "react-date-range";
import "react-date-range/dist/styles.css";
import "react-date-range/dist/theme/default.css";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { RefreshCcw, ChevronUp, ChevronDown, Check, ChevronsUpDown, Search, ArrowUp, ArrowDown } from 'lucide-react';
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import api from "@/common/axios";
import { sortDoctorsAscending } from "@/store/doctor";
import ISTDateInput from "@/components/ui/ISTDateInput";
import {
    formatDateDDMMYYYY,
    formatDateTimeIST,
    formatDateInputIST,
    getISTMonthBounds,
    adjustISTDateInput,
    isoToLocalDate,
} from "@/lib/dateUtils";
import { toast } from "react-toastify";
import { useModal } from "../context/ModalContext";
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import TableScrollContainer from "@/components/ui/TableScrollContainer";
import Loader from "@/components/ui/Loader";
import { resolveDoctorFromOrder, getDoctorDisplayName } from "@/lib/doctorUtils";

const MonthlyReport = () => {
    const { showAlert } = useModal();
    const dispatch = useDispatch();
    const [doctors, setDoctors] = useState([]);
    const [searchQuery, setSearchQuery] = useState("");
    
    // State for Popover control
    const [openDoctorPopover, setOpenDoctorPopover] = useState(false);
    
    // FAST STATE: Controls the input's value for filtering doctors (stable typing)
    const [searchQueryDoc, setSearchQueryDoc] = useState("");
    // SLOW STATE: This state is used for the actual filtering (debounced)
    const [debouncedSearchQueryDoc, setDebouncedSearchQueryDoc] = useState("");
    
    const [selectedDoctor, setSelectedDoctor] = useState("all");
    const [categories, setCategories] = useState([]);
    const [showScrollButton, setShowScrollButton] = useState(false);
    const [message, setMessage] = useState("");
    const [isDownloading, setIsDownloading] = useState(false);
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [downloadAll, setDownloadAll] = useState(false);
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [dateRange, setDateRange] = useState([
        {
            startDate: null,
            endDate: null,
            key: "selection",
        },
    ]);
    const [currentPage, setCurrentPage] = useState(1);
    const [ordersPerPage, setOrdersPerPage] = useState(50);
    const [goToPageInput, setGoToPageInput] = useState("");
    const [sortBy, setSortBy] = useState("createdAt");
    const [sortOrder, setSortOrder] = useState("desc");

    const { paginatedOrders, totalOrders, loading: ordersLoading } = useSelector((state) => state.order);
    const totalPages = Math.max(1, Math.ceil(totalOrders / ordersPerPage));

    // --- DEBOUNCE EFFECT ---
    useEffect(() => {
        const handler = setTimeout(() => {
            setDebouncedSearchQueryDoc(searchQueryDoc);
        }, 300); // 300ms debounce delay

        return () => {
            clearTimeout(handler);
        };
    }, [searchQueryDoc]); 
    // --- END DEBOUNCE EFFECT ---


    const fetchReportData = useCallback(() => {
        const params = {
            skip: (currentPage - 1) * ordersPerPage,
            limit: ordersPerPage,
            sortBy,
            sortOrder,
        };

        if (selectedDoctor !== "all") params.referredBy = selectedDoctor;
        if (searchQuery) params.searchQuery = searchQuery;
        if (startDate) params.startDate = startDate;
        if (endDate) params.endDate = endDate;
        dispatch(fetchOrdersWithFilters(params));
    }, [dispatch, currentPage, ordersPerPage, searchQuery, selectedDoctor, startDate, endDate, sortBy, sortOrder]);

    useEffect(() => {
        fetchReportData();
    }, [fetchReportData]);

    useEffect(() => {
        const fetchInitialData = async () => {
            try {
                const response = await api.get("/doctors");
                setDoctors(sortDoctorsAscending(response.data.doctors || []));
            } catch (error) {
                console.error("Error fetching doctors:", error);
            }
        };
        fetchInitialData();
        dispatch(fetchCategories()).then((res) => setCategories(res.payload || []));
    }, [dispatch]);
    
    const adjustDate = (dateString, direction) => {
        return adjustISTDateInput(dateString, direction);
    };

    const groupedData = useMemo(() => {
        if (!paginatedOrders) return [];

        const NONE_DOCTOR_PLACEHOLDER = { _id: 'NONE_GROUP', name: 'None', phoneNo: 'N/A', address: 'N/A' };

        return Object.values(paginatedOrders.reduce((acc, order) => {
            const resolvedDoc = resolveDoctorFromOrder(order, doctors);
            const doctorId = resolvedDoc?._id && !resolvedDoc?.isNone ? String(resolvedDoc._id) : NONE_DOCTOR_PLACEHOLDER._id;
            const doctorObj = resolvedDoc && !resolvedDoc.isNone ? resolvedDoc : NONE_DOCTOR_PLACEHOLDER;
            if (!acc[doctorId]) {
                acc[doctorId] = { doctor: doctorObj, orders: [] };
            }
            acc[doctorId].orders.push(order);
            return acc;
        }, {}));
    }, [paginatedOrders, doctors]);

    const categoryNameSet = useMemo(
        () => new Set(categories.map((c) => String(c.name || "").trim().toLowerCase())),
        [categories]
    );

    // Filter calculation uses the SLOW debounced state
    const filteredDoctors = useMemo(() => {
        return sortDoctorsAscending(
            doctors.filter((doctor) =>
                doctor.name && typeof doctor.name === 'string' && doctor.name.toLowerCase().includes(debouncedSearchQueryDoc.toLowerCase())
            )
        );
    }, [doctors, debouncedSearchQueryDoc]); 
    
    
    const handleShowDatePicker = () => {
        const sDate = isoToLocalDate(startDate);
        const eDate = isoToLocalDate(endDate);
        
        setDateRange([
            {
                startDate: sDate,
                endDate: eDate,
                key: "selection",
            },
        ]);
        setShowDatePicker(true);
    };

    const applyDateFilter = () => {
        const { startDate: pickerStartDate, endDate: pickerEndDate } = dateRange[0];
        if (pickerStartDate) setStartDate(formatDateInputIST(pickerStartDate));
        if (pickerEndDate) setEndDate(formatDateInputIST(pickerEndDate));
        setShowDatePicker(false);
    };

    const resetDateFilter = () => {
        setStartDate("");
        setEndDate("");
        setDateRange([{ startDate: null, endDate: null, key: 'selection' }]);
        setShowDatePicker(false);
    };

    const resetAllFilters = () => {
        setSearchQuery("");
        setSearchQueryDoc(""); 
        setDebouncedSearchQueryDoc("");
        setSelectedDoctor("all");
        setStartDate("");
        setEndDate("");
        setDownloadAll(false);
        setShowDatePicker(false);
        setSortBy("createdAt");
        setSortOrder("desc");
        setCurrentPage(1);
        setMessage("");
    };

    const getDownloadParams = () => {
        if (downloadAll) {
            return { sortBy, sortOrder };
        }

        const params = {
            searchQuery: searchQuery || undefined,
            referredBy: selectedDoctor !== "all" ? selectedDoctor : undefined,
            sortBy,
            sortOrder,
        };

        if (startDate || endDate) {
            if (startDate) params.startDate = startDate;
            if (endDate) params.endDate = endDate;
        } else {
            const { start, end } = getISTMonthBounds(0);
            params.startDate = start;
            params.endDate = end;
        }

        Object.keys(params).forEach(key => params[key] === undefined && delete params[key]);
        return params;
    };
    
    const handleDownload = async (reportType) => {
        if (isDownloading) return;
        setIsDownloading(true);
        setMessage("Preparing report...");

        // NOTE: You need to ensure that excelWorker.js exists and is set up correctly.
        // For this fix, I assume the worker setup is correct.
        const worker = new Worker(new URL('./excelWorker.js', import.meta.url), { type: 'module' });
        const params = getDownloadParams();
        
        const token = localStorage.getItem("token") || localStorage.getItem("authToken");
        worker.postMessage({ params, reportType, categories, doctors, token });

        worker.onmessage = (event) => {
            const { status, data, fileName, message: workerMessage } = event.data;
            
            if (status === 'success') {
                const blob = data; 
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = fileName;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
                
                toast.success("Report downloaded successfully.");
                setMessage("Report downloaded successfully.");

            } else {
                console.error("Web worker failed:", workerMessage);
                toast.error(`Download failed: ${workerMessage}`);
                setMessage(`An error occurred: ${workerMessage}`);
            }

            setIsDownloading(false);
            worker.terminate();
            setTimeout(() => setMessage(""), 5000);
        };


        worker.onerror = (error) => {
            console.error("Web worker error:", error);
            setMessage("An error occurred with the web worker.");
            setIsDownloading(false);
            worker.terminate();
            setTimeout(() => setMessage(""), 5000);
        };
    };

    const handleOrdersPerPageChange = (e) => {
        setOrdersPerPage(Number(e.target.value));
        setCurrentPage(1);
    };

    const handleSearchChange = (e) => {
        setSearchQuery(e.target.value);
        setCurrentPage(1);
    };

    const handleDoctorChange = (value) => {
        setSelectedDoctor(value);
        setCurrentPage(1);
    };

    const handleSortByChange = (e) => {
        setSortBy(e.target.value);
        setCurrentPage(1);
    };

    const handleSortOrderChange = (order) => {
        setSortOrder(order);
        setCurrentPage(1);
    };
    
    const handleNextPage = () => {
        if (currentPage < totalPages) setCurrentPage(prevPage => prevPage + 1);
    };

    const handlePrevPage = () => {
        if (currentPage > 1) setCurrentPage(prevPage => prevPage - 1);
    };

    const handleGoToPage = (e) => {
        e.preventDefault();
        const pageNumber = Number(goToPageInput);
        if (pageNumber > 0 && pageNumber <= totalPages) {
            setCurrentPage(pageNumber);
            setGoToPageInput("");
        } else {
            showAlert({
                title: 'Invalid Page',
                message: `Please enter a valid page number between 1 and ${totalPages}`,
                type: 'warning'
            });
        }
    };

    const handleScroll = () => {
        setShowScrollButton(window.scrollY > 300);
    };

    const scrollToTop = () => {
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    useEffect(() => {
        window.addEventListener('scroll', handleScroll);
        return () => window.removeEventListener('scroll', handleScroll);
    }, []);

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-900 mt-16 py-8 px-4 sm:px-8 w-full max-w-full transition-colors">
            <div className="w-full max-w-full space-y-6">
                {/* Header Banner */}
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs transition-colors">
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-bold uppercase tracking-wider text-indigo-600 bg-indigo-50 px-3 py-1 rounded-full border border-indigo-200/60">
                                Doctor Settlements
                            </span>
                        </div>
                        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight mt-2">Monthly Doctor Reports</h1>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Filter commission breakdown by doctor, custom month, or download Excel</p>
                    </div>
                </div>

                <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 p-6 shadow-sm space-y-6 transition-colors">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-start">
                        <div className="flex flex-col space-y-2">
                            <Label htmlFor="doctor" className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider">Select Doctor</Label>
                    
                    {/* Popover Structure for stable input */}
                    <Popover open={openDoctorPopover} onOpenChange={setOpenDoctorPopover}>
                        <PopoverTrigger asChild>
                            <Button
                                variant="outline"
                                role="combobox"
                                aria-expanded={openDoctorPopover}
                                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 text-slate-900 dark:text-slate-100 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 flex justify-between items-center"
                            >
                                <span className="text-left font-medium">
                                {selectedDoctor === "all"
                                    ? "All Doctors"
                                    : doctors.find((doctor) => doctor._id === selectedDoctor)?.name
                                    ? doctors.find((doctor) => doctor._id === selectedDoctor)?.name
                                    : "Select Doctor..."}
                                </span>
                                <ChevronsUpDown className="opacity-50 text-slate-400" />
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700"> 
                            <Command className="bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100">
                                <CommandInput 
                                    placeholder="Search doctor..." 
                                    value={searchQueryDoc} 
                                    onValueChange={setSearchQueryDoc} 
                                    className="border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                                />
                                <CommandList>
                                    <CommandItem
                                        value="all-doctors-option"
                                        onSelect={() => {
                                            handleDoctorChange("all");
                                            setOpenDoctorPopover(false);
                                            setSearchQueryDoc("");
                                        }}
                                        className="cursor-pointer dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100"
                                    >
                                        All Doctors
                                    </CommandItem>
                                    
                                    {filteredDoctors.length === 0 ? (
                                        <CommandEmpty className="py-2 text-xs text-slate-500 dark:text-slate-400">No doctor found.</CommandEmpty>
                                    ) : (
                                        <CommandGroup>
                                            {filteredDoctors.map((doctor) => (
                                                <CommandItem
                                                    key={doctor._id}
                                                    value={`${doctor.name} ${doctor._id}`}
                                                    onSelect={() => {
                                                        handleDoctorChange(doctor._id);
                                                        setOpenDoctorPopover(false);
                                                        setSearchQueryDoc("");
                                                    }}
                                                    className="cursor-pointer dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100"
                                                >
                                                    {doctor.name}
                                                    <Check
                                                        className={`ml-auto ${
                                                            selectedDoctor === doctor._id ? "opacity-100" : "opacity-0"
                                                        }`}
                                                    />
                                                </CommandItem>
                                            ))}
                                        </CommandGroup>
                                    )}
                                </CommandList>
                            </Command>
                        </PopoverContent>
                    </Popover>
                </div>

                {/* --- Date Input Section with combined UI --- */}
                <div className="flex flex-col space-y-2 relative">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                            <Label htmlFor="from-date" className="text-sm font-medium text-slate-700 dark:text-slate-300">From Date (DD/MM/YYYY)</Label>
                            <div className="flex items-center gap-1">
                                <ISTDateInput
                                    id="from-date"
                                    value={startDate}
                                    onChange={setStartDate}
                                    className="p-2 w-full bg-slate-50 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                                />
                                <div className="flex flex-col justify-center shrink-0">
                                    <button type="button" onClick={() => setStartDate(d => adjustDate(d, 'increment'))} className="cursor-pointer p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-tr-md">
                                        <ChevronUp className="h-4 w-4 text-slate-600 dark:text-slate-300" />
                                    </button>
                                    <button type="button" onClick={() => setStartDate(d => adjustDate(d, 'decrement'))} className="cursor-pointer p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-br-md">
                                        <ChevronDown className="h-4 w-4 text-slate-600 dark:text-slate-300" />
                                    </button>
                                </div>
                            </div>
                        </div>
                        <div>
                            <Label htmlFor="to-date" className="text-sm font-medium text-slate-700 dark:text-slate-300">To Date (DD/MM/YYYY)</Label>
                            <div className="flex items-center gap-1">
                                <ISTDateInput
                                    id="to-date"
                                    value={endDate}
                                    onChange={setEndDate}
                                    className="p-2 w-full bg-slate-50 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                                />
                                <div className="flex flex-col justify-center shrink-0">
                                    <button type="button" onClick={() => setEndDate(d => adjustDate(d, 'increment'))} className="cursor-pointer p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-tr-md">
                                        <ChevronUp className="h-4 w-4 text-slate-600 dark:text-slate-300" />
                                    </button>
                                    <button type="button" onClick={() => setEndDate(d => adjustDate(d, 'decrement'))} className="cursor-pointer p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-br-md">
                                        <ChevronDown className="h-4 w-4 text-slate-600 dark:text-slate-300" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                    <Button onClick={handleShowDatePicker} variant="outline" className="w-full mt-2 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200">
                        Select from Calendar
                    </Button>
                    {showDatePicker && (
                        <div className="absolute top-full mt-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 shadow-lg rounded-lg p-2 z-30">
                            <DateRangePicker
                                editableDateInputs={true}
                                onChange={(item) => setDateRange([item.selection])}
                                moveRangeOnFirstSelection={false}
                                ranges={dateRange}
                                dateDisplayFormat="dd/MM/yyyy"
                                className="text-sm"
                            />
                            <div className="mt-2 flex gap-2 justify-end">
                                <Button onClick={applyDateFilter} className="bg-emerald-600 hover:bg-emerald-700 text-white">Apply</Button>
                                <Button onClick={resetDateFilter} className="bg-rose-600 hover:bg-rose-700 text-white">Remove</Button>
                                <Button variant="ghost" onClick={() => setShowDatePicker(false)} className="text-slate-600 dark:text-slate-300">Close</Button>
                            </div>
                        </div>
                    )}
                </div>
                <div></div>
            </div>
            
            <div className="flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-4 pt-4 border-t border-slate-100 dark:border-slate-700">
                <div className="flex flex-wrap items-center gap-3">
                    <button
                        onClick={resetAllFilters}
                        className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition-all active:scale-95"
                    >
                        <RefreshCcw className="w-3.5 h-3.5 text-indigo-600 dark:text-amber-400" />
                        <span>Reset Filters</span>
                    </button>
                    <div className="flex items-center gap-2">
                        <Label htmlFor="orders-per-page" className="font-semibold text-xs text-slate-600 dark:text-slate-300 uppercase tracking-wider">Show:</Label>
                        <select
                            id="orders-per-page"
                            value={ordersPerPage}
                            onChange={handleOrdersPerPageChange}
                            className="px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
                        >
                            <option value={10}>10</option>
                            <option value={20}>20</option>
                            <option value={50}>50</option>
                            <option value={100}>100</option>
                        </select>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <Label htmlFor="report-sort-by" className="font-semibold text-xs text-slate-600 dark:text-slate-300 uppercase tracking-wider">Sort:</Label>
                        <select
                            id="report-sort-by"
                            value={sortBy}
                            onChange={handleSortByChange}
                            className="px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
                        >
                            <option value="createdAt">Time of Creation</option>
                            <option value="updatedAt">Time of Edit</option>
                            <option value="serialNo">Serial Number</option>
                        </select>
                        <div className="inline-flex rounded-xl border border-slate-300 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-slate-900">
                            <button
                                type="button"
                                onClick={() => handleSortOrderChange("asc")}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                                    sortOrder === "asc"
                                        ? "bg-indigo-600 dark:bg-amber-600 text-white"
                                        : "text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700"
                                }`}
                                title="Ascending order"
                            >
                                <ArrowUp className="h-3.5 w-3.5" />
                                <span>Asc</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => handleSortOrderChange("desc")}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold transition-colors border-l border-slate-300 dark:border-slate-700 ${
                                    sortOrder === "desc"
                                        ? "bg-indigo-600 dark:bg-amber-600 text-white"
                                        : "text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700"
                                }`}
                                title="Descending order"
                            >
                                <ArrowDown className="h-3.5 w-3.5" />
                                <span>Desc</span>
                            </button>
                        </div>
                    </div>
                </div>

                <div className="w-full sm:w-64">
                    <Input
                        type="text"
                        placeholder="Search Patient Name..."
                        value={searchQuery}
                        onChange={handleSearchChange}
                        className="bg-slate-50 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    <label htmlFor="downloadAll" className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                            type="checkbox"
                            id="downloadAll"
                            checked={downloadAll}
                            onChange={(e) => setDownloadAll(e.target.checked)}
                            className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                        />
                        <span>Download All</span>
                    </label>
                    <Button
                        onClick={() => handleDownload('grouped')}
                        disabled={isDownloading}
                        variant="default"
                        className="text-xs font-semibold shadow-xs"
                    >
                        {isDownloading ? <Loader variant="inline" size="sm" light message="Preparing CSV..." /> : 'Download Report'}
                    </Button>
                    <Button
                        onClick={() => handleDownload('detailed')}
                        disabled={isDownloading}
                        variant="success"
                        className="text-xs font-semibold shadow-xs"
                    >
                        {isDownloading ? <Loader variant="inline" size="sm" light message="Preparing CSV..." /> : 'Download Detailed'}
                    </Button>
                </div>
            </div>

            {message && (
                <p className={`mt-4 text-center font-semibold text-xs ${message.includes('error') ? 'text-rose-600 dark:text-rose-400' : 'text-indigo-600 dark:text-amber-400'}`}>
                    {message}
                </p>
            )}

            {/* Table Container */}
            <TableScrollContainer>
                <table className="w-full text-left border-collapse min-w-max">
                    <thead>
                        <tr className="bg-slate-50/80 dark:bg-slate-900/60 border-b border-slate-200/80 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 text-xs font-bold uppercase tracking-wider">
                            <th className="py-3.5 px-4">Serial No</th>
                            <th className="py-3.5 px-4">Date</th>
                            <th className="py-3.5 px-4">Patient</th>
                            <th className="py-3.5 px-4">Doctor Name</th>
                            <th className="py-3.5 px-4">Doctor Mobile</th>
                            <th className="py-3.5 px-4">Doctor Address</th>
                            <th className="py-3.5 px-4">Placed By</th>
                            {categories.map((category) => (
                                <th key={category._id} className="py-3.5 px-4">
                                    {category.name}
                                </th>
                            ))}
                            <th className="py-3.5 px-4">Unknown</th>
                            <th className="py-3.5 px-4">Discount</th>
                            <th className="py-3.5 px-4">Final Payment</th>
                            <th className="py-3.5 px-4">Referral Fee</th>
                            <th className="py-3.5 px-4 text-right">Commission</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60 text-sm text-slate-700 dark:text-slate-200">
                        {ordersLoading ? (
                            <tr>
                                <td colSpan={12 + categories.length}>
                                    <Loader message="Loading monthly reports..." />
                                </td>
                            </tr>
                        ) : paginatedOrders && paginatedOrders.length > 0 ? (
                            paginatedOrders.map((order) => {
                                const orderCatNormalized = String(order.category || "").trim().toLowerCase();
                                const isUnknownCategory = !orderCatNormalized || !categoryNameSet.has(orderCatNormalized);
                                const resolvedDoc = resolveDoctorFromOrder(order, doctors);
                                return (
                                <tr key={order._id} className="hover:bg-slate-50/80 dark:hover:bg-slate-700/40 transition-colors">
                                    <td className="py-3.5 px-4 font-mono font-bold text-slate-900 dark:text-white">{order.serialNo}</td>
                                    <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                        <div>{formatDateTimeIST(order.createdAt)}</div>
                                        {sortBy === "updatedAt" && order.updatedAt && (
                                            <div className="text-[11px] font-medium text-indigo-600 dark:text-amber-400 mt-0.5">
                                                Edited: {formatDateTimeIST(order.updatedAt)}
                                            </div>
                                        )}
                                    </td>
                                        <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-white">{order.name || "Unknown"}</td>
                                        <td className="py-3.5 px-4 font-semibold text-indigo-700 dark:text-amber-400">{getDoctorDisplayName(resolvedDoc)}</td>
                                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 text-xs">{resolvedDoc?.phoneNo || "N/A"}</td>
                                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 text-xs">{resolvedDoc?.address || "N/A"}</td>
                                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 text-xs">{order.placedBy || "N/A"}</td>
                                        {categories.map((category) => (
                                            <td key={category._id} className="py-3.5 px-4">
                                                {orderCatNormalized && orderCatNormalized === String(category.name || "").trim().toLowerCase() ? (
                                                    <span className="bg-indigo-50 dark:bg-amber-950/60 text-indigo-700 dark:text-amber-400 font-semibold text-xs px-2.5 py-1 rounded-full border border-indigo-200/60 dark:border-amber-800/60">
                                                        {order.subcategory || "N/A"}
                                                    </span>
                                                ) : ""}
                                            </td>
                                        ))}
                                        <td className="py-3.5 px-4">
                                            {isUnknownCategory ? (
                                                <span className="bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-semibold text-xs px-2.5 py-1 rounded-full border border-amber-200/70 dark:border-amber-800/60 whitespace-nowrap">
                                                    {order.category ? `${order.category}: ${order.subcategory || "N/A"}` : (order.subcategory || "N/A")}
                                                </span>
                                            ) : ""}
                                        </td>
                                         <td className="py-3.5 px-4 whitespace-nowrap">
                                             {order.discount ? (
                                                 <span className="inline-block px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 font-bold border border-rose-200/60 dark:border-rose-800/80 text-xs shadow-xs">
                                                     ₹{order.discount}
                                                 </span>
                                             ) : (
                                                 <span className="text-slate-400 dark:text-slate-500 text-xs">—</span>
                                             )}
                                         </td>
                                         <td className="py-3.5 px-4 whitespace-nowrap">
                                             <span className="inline-block px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-amber-950/60 text-indigo-700 dark:text-amber-400 font-extrabold border border-indigo-200/60 dark:border-amber-800/80 text-xs shadow-xs">
                                                 ₹{order.finalPayment || 0}
                                             </span>
                                         </td>
                                         <td className="py-3.5 px-4 whitespace-nowrap">
                                             <span className="inline-block px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold border border-slate-200 dark:border-slate-600 text-xs shadow-xs">
                                                 ₹{order.referralFee || 0}
                                             </span>
                                         </td>
                                         <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                             <span className="inline-block px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 font-extrabold border border-emerald-200/60 dark:border-emerald-800/80 text-xs shadow-xs">
                                                 ₹{(order.referralFee || 0) - (order.discount || 0)}
                                             </span>
                                         </td>
                                    </tr>
                                );
                            })
                        ) : (
                            <tr>
                                <td colSpan={12 + categories.length} className="text-center py-10 text-slate-400 dark:text-slate-500 text-sm font-medium">No orders found for selected criteria</td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </TableScrollContainer>

            {/* Pagination Controls */}
            <div className="flex flex-col sm:flex-row justify-between items-center gap-4 pt-4 border-t border-slate-100 dark:border-slate-700">
                <div className="flex items-center gap-3">
                    <Button variant="outline" size="sm" onClick={handlePrevPage} disabled={currentPage === 1 || ordersLoading || isDownloading} className="dark:border-slate-700 dark:text-slate-200">
                        Previous
                    </Button>
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Page <span className="text-slate-900 dark:text-white font-bold">{currentPage}</span> of <span className="text-slate-900 dark:text-white font-bold">{totalPages}</span>
                    </span>
                    <Button variant="outline" size="sm" onClick={handleNextPage} disabled={currentPage >= totalPages || ordersLoading || isDownloading} className="dark:border-slate-700 dark:text-slate-200">
                        Next
                    </Button>
                </div>
                <form onSubmit={handleGoToPage} className="flex items-center gap-2">
                    <Input
                        type="number"
                        value={goToPageInput}
                        onChange={(e) => setGoToPageInput(e.target.value)}
                        placeholder="Go to page..."
                        min="1"
                        max={totalPages}
                        className="w-28 text-xs bg-slate-50 dark:bg-slate-900/60 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    />
                    <Button type="submit" variant="secondary" size="sm" className="dark:bg-slate-700 dark:text-slate-100">Go</Button>
                </form>
            </div>
            {showScrollButton && (
                <button
                    onClick={scrollToTop}
                    className="fixed bottom-6 right-6 w-11 h-11 bg-indigo-600 hover:bg-indigo-700 dark:bg-amber-600 dark:hover:bg-amber-700 text-white rounded-full flex items-center justify-center shadow-lg transition-transform hover:scale-105 active:scale-95 z-50 text-base font-bold"
                >
                    ↑
                </button>
            )}
        </div>
    </div>
</div>
  );
};

export default MonthlyReport;