const Counter = require('../Model/Counter');
const Order = require('../Model/Order');
const DoctorDB = require('../Model/Doctor');
const Category = require('../Model/Category');
const mongoose = require('mongoose');
const {
    getISTDateParts,
    parseISTDateBoundary,
    getISTMonthRange,
} = require('../utils/istDate');
const {
    resolveDoctorReference,
    getOrCreateCanonicalNoneDoctor,
    isStrictObjectIdString,
} = require('../utils/doctorReference');

const dateOperationQueues = new Map();

/**
 * Serializes operations for the same DDMMYYYY date prefix so serial number
 * generation and post-delete renumbering cannot interleave or collide.
 */
const withDateLock = (dateKey, taskFn) => {
    const previous = dateOperationQueues.get(dateKey) || Promise.resolve();
    const current = previous.then(taskFn, taskFn);
    const tail = current
        .catch(() => {})
        .finally(() => {
            if (dateOperationQueues.get(dateKey) === tail) {
                dateOperationQueues.delete(dateKey);
            }
        });
    dateOperationQueues.set(dateKey, tail);
    return current;
};

const parseDateBoundary = parseISTDateBoundary;

/**
 * Computes the actual highest sequence suffix for existing orders of a given DDMMYYYY date prefix.
 */
const getMaxSerialSeqForDate = async (datePrefix) => {
    if (!datePrefix || !/^\d{8}$/.test(datePrefix)) {
        return 0;
    }

    const docs = await Order.collection
        .find({ serialNo: new RegExp(`^${datePrefix}\\d+$`) })
        .project({ serialNo: 1 })
        .toArray();

    let maxSeq = 0;
    for (const doc of docs) {
        const seq = parseInt(String(doc.serialNo).slice(8), 10);
        if (Number.isInteger(seq) && seq > maxSeq) {
            maxSeq = seq;
        }
    }
    return maxSeq;
};

/**
 * Reassigns sequential daily serial numbers (DDMMYYYY01, 02, ...) for all remaining
 * orders of a given DDMMYYYY date prefix and syncs the daily Counter document.
 * Uses native collection bulkWrite so `updatedAt` (Time of Edit) is not altered on untouched orders.
 */
const reassignDailySerialNumbers = async (datePrefix) => {
    if (!datePrefix || !/^\d{8}$/.test(datePrefix)) {
        return 0;
    }

    const ordersForDay = await Order.find({
        serialNo: new RegExp(`^${datePrefix}\\d+$`),
    })
        .select('_id serialNo createdAt')
        .lean();

    ordersForDay.sort((a, b) => {
        const seqA = parseInt(String(a.serialNo).slice(8), 10);
        const seqB = parseInt(String(b.serialNo).slice(8), 10);
        if (seqA !== seqB) return seqA - seqB;

        const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        if (timeA !== timeB) return timeA - timeB;

        return String(a._id).localeCompare(String(b._id));
    });

    const updates = [];
    for (let i = 0; i < ordersForDay.length; i++) {
        const order = ordersForDay[i];
        const expectedSerialNo = `${datePrefix}${String(i + 1).padStart(2, '0')}`;
        if (order.serialNo !== expectedSerialNo) {
            updates.push({
                _id: order._id,
                expectedSerialNo,
            });
        }
    }

    if (updates.length > 0) {
        // Two-phase native bulkWrite avoids unique index collisions and preserves updatedAt
        const tempOps = updates.map((item) => ({
            updateOne: {
                filter: { _id: item._id },
                update: { $set: { serialNo: `__REASSIGN__${item._id}` } },
            },
        }));
        const finalOps = updates.map((item) => ({
            updateOne: {
                filter: { _id: item._id },
                update: { $set: { serialNo: item.expectedSerialNo } },
            },
        }));

        await Order.collection.bulkWrite(tempOps, { ordered: true });
        await Order.collection.bulkWrite(finalOps, { ordered: true });
    }

    await Counter.findOneAndUpdate(
        { date: datePrefix },
        { $set: { count: ordersForDay.length } },
        { upsert: true }
    );

    return updates.length;
};

const PlaceOrder = async (req, res) => {
    try {
        const {
            name, age, gender, address, phoneNo, category, subcategory,
            fees, discount = 0, finalPayment, paymentMode, referralFee, placedBy,
            online = 0, cash = 0,
        } = req.body;

        // --- STEP 1: RESOLVE & VALIDATE THE REFERRED BY DOCTOR ID ---
        const resolved = await resolveDoctorReference(req.body.referredBy, {
            allowEmptyAsNone: true,
            requireExisting: true,
        });
        if (!resolved.ok) {
            return res.status(resolved.status).json({
                message: resolved.message,
            });
        }
        const referredByDoctorId = resolved.doctorId;

        // --- STEP 2 & STEP 4: GENERATE SELF-HEALING SERIAL NUMBER (IST) & SAVE ORDER ---
        const todayString = getISTDateParts(new Date()).ddMMyyyy;
        const MAX_SERIAL_RETRIES = 5;

        const savedOrder = await withDateLock(todayString, async () => {
            for (let attempt = 0; attempt < MAX_SERIAL_RETRIES; attempt++) {
                const actualMaxSeq = await getMaxSerialSeqForDate(todayString);
                const nextSeq = actualMaxSeq + 1;
                const serialNo = `${todayString}${String(nextSeq).padStart(2, '0')}`;

                const newOrder = new Order({
                    serialNo,
                    name,
                    age,
                    gender,
                    address,
                    phoneNo,
                    referredBy: referredByDoctorId,
                    category,
                    subcategory,
                    fees,
                    discount,
                    finalPayment,
                    paymentMode,
                    referralFee,
                    placedBy,
                    online,
                    cash,
                });

                try {
                    const created = await newOrder.save();
                    await Counter.findOneAndUpdate(
                        { date: todayString },
                        { $set: { count: nextSeq } },
                        { upsert: true, new: true }
                    );
                    return created;
                } catch (saveError) {
                    const isDuplicateSerial =
                        saveError?.code === 11000 &&
                        String(saveError?.message || '').includes('serialNo');

                    if (isDuplicateSerial && attempt < MAX_SERIAL_RETRIES - 1) {
                        continue;
                    }

                    const syncedMax = await getMaxSerialSeqForDate(todayString).catch(() => null);
                    if (syncedMax !== null) {
                        await Counter.findOneAndUpdate(
                            { date: todayString },
                            { $set: { count: syncedMax } },
                            { upsert: true }
                        ).catch((syncError) => {
                            console.error('Error syncing daily counter after failure:', syncError);
                        });
                    }
                    throw saveError;
                }
            }
        });

        // --- STEP 3: UPDATE COMMISSION (Only after order save succeeds & NOT 'None' Doctor) ---
        const commission = (Number(referralFee) || 0) - (Number(discount) || 0);

        if (commission > 0 && !resolved.isNone) {
            const doctor = await DoctorDB.findById(referredByDoctorId);
            if (doctor) {
                doctor.totalCommission = (doctor.totalCommission || 0) + commission;
                await doctor.save();
            } else {
                console.warn(`Doctor ID ${referredByDoctorId} not found. Commission skipped.`);
            }
        }

        await savedOrder.populate('referredBy');

        res.status(201).json({
            message: 'Order placed successfully',
            order: savedOrder,
        });
    } catch (error) {
        console.error('Error placing order:', error);
        res.status(500).json({
            message: 'Error placing order',
            error: error.message,
        });
    }
};

const fetchOrder = async (req, res) => {
    try {
        const { orderId } = req.params;
        const order = await Order.findById(orderId).populate('referredBy');

        if (!order) {
            return res.status(404).json({
                message: 'Order not found',
            });
        }

        res.status(200).json({
            message: 'Order fetched successfully',
            order,
        });
    } catch (error) {
        console.error('Error fetching order:', error);
        res.status(500).json({
            message: 'Error fetching order',
            error: error.message,
        });
    }
};

const fetchAllOrder = async (req, res) => {
    try {
        const orders = await Order.find().populate('referredBy').sort({ createdAt: -1 });

        if (orders.length === 0) {
            return res.status(404).json({
                message: 'No orders found',
            });
        }

        res.status(200).json({
            message: 'Orders fetched successfully',
            orders,
        });
    } catch (error) {
        console.error('Error fetching all orders:', error);
        res.status(500).json({
            message: 'Error fetching all orders',
            error: error.message,
        });
    }
};

const EditOrder = async (req, res) => {
    try {
        const { orderId } = req.params;
        const updateData = { ...req.body };
        delete updateData._id;

        const existingOrder = await Order.findById(orderId);
        if (!existingOrder) {
            return res.status(404).json({
                message: 'Order not found',
            });
        }

        const noneDoctor = await getOrCreateCanonicalNoneDoctor();
        const oldDoctorIdStr = existingOrder.referredBy
            ? String(existingOrder.referredBy)
            : String(noneDoctor._id);
        const oldIsNone = oldDoctorIdStr === String(noneDoctor._id);

        if ('referredBy' in updateData) {
            const resolved = await resolveDoctorReference(updateData.referredBy, {
                allowEmptyAsNone: true,
                requireExisting: true,
            });
            if (!resolved.ok) {
                return res.status(resolved.status).json({
                    message: resolved.message,
                });
            }
            updateData.referredBy = resolved.doctorId;
        }

        const newDoctorIdStr = ('referredBy' in updateData)
            ? String(updateData.referredBy)
            : oldDoctorIdStr;
        const newIsNone = newDoctorIdStr === String(noneDoctor._id);

        // Adjust doctor commissions if referredBy, referralFee, or discount changed
        const oldReferralFee = Number(existingOrder.referralFee) || 0;
        const oldDiscount = Number(existingOrder.discount) || 0;
        const oldCommission = Math.max(0, oldReferralFee - oldDiscount);

        const newReferralFee = 'referralFee' in updateData
            ? (Number(updateData.referralFee) || 0)
            : oldReferralFee;
        const newDiscount = 'discount' in updateData
            ? (Number(updateData.discount) || 0)
            : oldDiscount;
        const newCommission = Math.max(0, newReferralFee - newDiscount);

        if (oldDoctorIdStr === newDoctorIdStr) {
            if (!oldIsNone && newCommission !== oldCommission && isStrictObjectIdString(oldDoctorIdStr)) {
                const doctor = await DoctorDB.findById(oldDoctorIdStr);
                if (doctor) {
                    doctor.totalCommission = Math.max(
                        0,
                        (doctor.totalCommission || 0) + (newCommission - oldCommission)
                    );
                    await doctor.save();
                }
            }
        } else {
            if (!oldIsNone && oldCommission > 0 && isStrictObjectIdString(oldDoctorIdStr)) {
                const oldDoctor = await DoctorDB.findById(oldDoctorIdStr);
                if (oldDoctor) {
                    oldDoctor.totalCommission = Math.max(
                        0,
                        (oldDoctor.totalCommission || 0) - oldCommission
                    );
                    await oldDoctor.save();
                }
            }
            if (!newIsNone && newCommission > 0 && isStrictObjectIdString(newDoctorIdStr)) {
                const newDoctor = await DoctorDB.findById(newDoctorIdStr);
                if (newDoctor) {
                    newDoctor.totalCommission = (newDoctor.totalCommission || 0) + newCommission;
                    await newDoctor.save();
                }
            }
        }

        // Update the order with new data and return populated doctor reference
        const updatedOrder = await Order.findByIdAndUpdate(orderId, updateData, {
            new: true,
            runValidators: true,
        }).populate('referredBy');

        res.status(200).json({
            message: 'Order updated successfully',
            order: updatedOrder,
        });
    } catch (error) {
        console.error('Error updating order:', error);
        res.status(500).json({
            message: 'Error updating order',
            error: error.message,
        });
    }
};

const DeleteOrder = async (req, res) => {
    try {
        const { orderId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(orderId)) {
            return res.status(400).json({
                message: 'Invalid order ID format',
            });
        }

        const orderToDelete = await Order.findById(orderId);
        if (!orderToDelete) {
            return res.status(404).json({
                message: 'Order not found',
            });
        }

        const datePrefixMatch = String(orderToDelete.serialNo || '').match(/^(\d{8})(\d+)$/);
        const datePrefix = datePrefixMatch ? datePrefixMatch[1] : null;

        const performDelete = async () => {
            const existing = await Order.findById(orderId);
            if (!existing) {
                return null;
            }

            // Revert doctor commission upon deleting the order
            if (existing.referredBy) {
                const noneDoctor = await getOrCreateCanonicalNoneDoctor();
                const refIdStr = String(existing.referredBy);
                const isNone = String(noneDoctor._id) === refIdStr;
                if (!isNone && isStrictObjectIdString(refIdStr)) {
                    const commission = (existing.referralFee || 0) - (existing.discount || 0);
                    if (commission > 0) {
                        const doctor = await DoctorDB.findById(refIdStr);
                        if (doctor) {
                            doctor.totalCommission = Math.max(0, (doctor.totalCommission || 0) - commission);
                            await doctor.save();
                        }
                    }
                }
            }

            await Order.findByIdAndDelete(orderId);

            if (datePrefix) {
                const reassignedCount = await reassignDailySerialNumbers(datePrefix);
                return { deleted: true, reassignedCount };
            }

            return { deleted: true, reassignedCount: 0 };
        };

        const result = datePrefix
            ? await withDateLock(datePrefix, performDelete)
            : await performDelete();

        if (!result) {
            return res.status(404).json({
                message: 'Order not found',
            });
        }

        res.status(200).json({
            message: 'Order deleted and serial numbers adjusted successfully',
            reassignedCount: result.reassignedCount,
        });
    } catch (error) {
        console.error('Error deleting order:', error);
        res.status(500).json({
            message: 'Error deleting order',
            error: error.message,
        });
    }
};

const fetchPaginatedOrders = async (req, res) => {
    try {
        const skip = parseInt(req.query.skip) || 0;
        const limit = parseInt(req.query.limit) || 100;

        const totalOrders = await Order.countDocuments();
        const orders = await Order.find()
            .populate('referredBy')
            .skip(skip)
            .limit(limit)
            .sort({ createdAt: -1 });

        res.status(200).json({
            message: 'Orders fetched successfully with pagination.',
            orders,
            totalOrders,
        });
    } catch (error) {
        console.error('Error fetching paginated orders:', error);
        res.status(500).json({
            message: 'Error fetching paginated orders.',
            error: error.message,
        });
    }
};

const fetchAllOrdersFromDB = async () => {
    try {
        const { start: startOfMonth, end: endOfMonth } = getISTMonthRange();

        const orders = await Order.find({
            createdAt: { $gte: startOfMonth, $lte: endOfMonth },
        });

        return orders;
    } catch (error) {
        console.error('Error fetching all orders:', error);
        throw error;
    }
};

const fetchFilteredOrders = async (req, res) => {
    try {
        const { startDate, endDate } = req.query;

        if (!startDate || !endDate) {
            return res.status(400).json({
                message: 'Please provide both startDate and endDate in the query parameters.',
            });
        }

        const start = parseISTDateBoundary(startDate, false);
        const end = parseISTDateBoundary(endDate, true);

        if (!start || !end) {
            return res.status(400).json({
                message: 'Invalid startDate or endDate format.',
            });
        }

        if (start > end) {
            return res.status(400).json({
                message: 'startDate cannot be after endDate.',
            });
        }

        const orders = await Order.find({
            createdAt: {
                $gte: start,
                $lte: end,
            },
        }).populate('referredBy').sort({ createdAt: -1 });

        res.status(200).json({
            message: 'Orders fetched successfully for the specified date range.',
            orders,
        });
    } catch (error) {
        console.error('Error fetching filtered orders:', error);
        res.status(500).json({
            message: 'Error fetching filtered orders.',
            error: error.message,
        });
    }
};

const getTotalOrdersCount = async (req, res) => {
    try {
        const totalOrders = await Order.countDocuments();

        res.status(200).json({
            message: 'Total order count fetched successfully.',
            totalOrders,
        });
    } catch (error) {
        console.error('Error fetching total order count:', error);
        res.status(500).json({
            message: 'Error fetching total order count.',
            error: error.message,
        });
    }
};

const getOrdersWithFilters = async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 10000;
        let skip;
        let page;

        if (req.query.skip !== undefined) {
            skip = parseInt(req.query.skip) || 0;
            page = Math.floor(skip / limit) + 1;
        } else {
            page = parseInt(req.query.page) || 1;
            skip = (page - 1) * limit;
        }

        const { searchQuery, startDate, endDate, referredBy, sortBy, sortOrder } = req.query;

        const ALLOWED_SORT_BY = new Set(['createdAt', 'updatedAt', 'serialNo']);
        const normalizedSortBy = sortBy ? String(sortBy).trim() : 'createdAt';
        if (!ALLOWED_SORT_BY.has(normalizedSortBy)) {
            return res.status(400).json({
                message: 'Invalid sortBy parameter. Allowed: createdAt, updatedAt, serialNo.',
            });
        }

        const normalizedSortOrder = sortOrder ? String(sortOrder).trim().toLowerCase() : 'desc';
        if (normalizedSortOrder !== 'asc' && normalizedSortOrder !== 'desc') {
            return res.status(400).json({
                message: 'Invalid sortOrder parameter. Allowed: asc, desc.',
            });
        }
        const sortDir = normalizedSortOrder === 'asc' ? 1 : -1;

        const conditions = [];

        // 1. Doctor filter (strict ObjectId match for Schema.Types.ObjectId)
        if (referredBy && referredBy !== 'none' && referredBy !== 'all') {
            if (!isStrictObjectIdString(String(referredBy))) {
                return res.status(400).json({ message: 'Invalid referredBy doctor ID.' });
            }
            conditions.push({ referredBy: new mongoose.Types.ObjectId(String(referredBy).trim()) });
        }

        // 2. Search query conditions (patient name, serialNo, doctor name)
        if (searchQuery) {
            const regex = new RegExp(searchQuery, 'i');
            const doctors = await DoctorDB.find({ name: regex }).select('_id');
            const doctorIds = doctors.map((doc) => doc._id);

            const orConditions = [
                { name: regex },
                { serialNo: regex },
            ];

            if (doctorIds.length > 0) {
                orConditions.push({ referredBy: { $in: doctorIds } });
            }

            conditions.push({ $or: orConditions });
        }

        // 3. Date range conditions (strictly IST)
        if (startDate || endDate) {
            const createdAtFilter = {};
            let startOfDay = null;
            let endOfDay = null;

            if (startDate) {
                startOfDay = parseISTDateBoundary(startDate, false);
                if (!startOfDay) {
                    return res.status(400).json({ message: 'Invalid startDate parameter.' });
                }
                createdAtFilter.$gte = startOfDay;
            }
            if (endDate) {
                endOfDay = parseISTDateBoundary(endDate, true);
                if (!endOfDay) {
                    return res.status(400).json({ message: 'Invalid endDate parameter.' });
                }
                createdAtFilter.$lte = endOfDay;
            }
            if (startOfDay && endOfDay && startOfDay > endOfDay) {
                return res.status(400).json({ message: 'startDate cannot be after endDate.' });
            }

            conditions.push({ createdAt: createdAtFilter });
        }

        const finalQuery = conditions.length > 0 ? { $and: conditions } : {};

        const totalOrders = await Order.countDocuments(finalQuery);

        let orders;
        if (normalizedSortBy === 'serialNo') {
            const serialPipeline = [];
            if (Object.keys(finalQuery).length > 0) {
                serialPipeline.push({ $match: finalQuery });
            }
            serialPipeline.push(
                {
                    $addFields: {
                        __isStdSerial: {
                            $regexMatch: {
                                input: { $ifNull: ['$serialNo', ''] },
                                regex: /^\d{9,}$/,
                            },
                        },
                    },
                },
                {
                    $addFields: {
                        __serialDateKey: {
                            $cond: [
                                '$__isStdSerial',
                                {
                                    $concat: [
                                        { $substrCP: ['$serialNo', 4, 4] },
                                        { $substrCP: ['$serialNo', 2, 2] },
                                        { $substrCP: ['$serialNo', 0, 2] },
                                    ],
                                },
                                '',
                            ],
                        },
                        __serialSeqNum: {
                            $cond: [
                                '$__isStdSerial',
                                {
                                    $convert: {
                                        input: {
                                            $substrCP: [
                                                '$serialNo',
                                                8,
                                                { $subtract: [{ $strLenCP: '$serialNo' }, 8] },
                                            ],
                                        },
                                        to: 'int',
                                        onError: 0,
                                        onNull: 0,
                                    },
                                },
                                0,
                            ],
                        },
                    },
                },
                {
                    $sort: {
                        __serialDateKey: sortDir,
                        __serialSeqNum: sortDir,
                        serialNo: sortDir,
                        _id: sortDir,
                    },
                },
                { $skip: skip },
                { $limit: limit },
                { $project: { __isStdSerial: 0, __serialDateKey: 0, __serialSeqNum: 0 } }
            );

            const rawOrders = await Order.aggregate(serialPipeline).allowDiskUse(true);
            orders = await Order.populate(rawOrders, { path: 'referredBy' });
        } else {
            orders = await Order.find(finalQuery)
                .populate('referredBy')
                .sort({ [normalizedSortBy]: sortDir, _id: sortDir })
                .skip(skip)
                .limit(limit)
                .allowDiskUse(true);
        }

        res.status(200).json({
            message: 'Orders fetched successfully.',
            orders,
            totalOrders,
            page,
            totalPages: Math.max(1, Math.ceil(totalOrders / limit)),
            sortBy: normalizedSortBy,
            sortOrder: normalizedSortOrder,
        });
    } catch (error) {
        console.error('Error fetching filtered orders:', error);
        res.status(500).json({
            message: 'Error fetching orders.',
            error: error.message,
        });
    }
};

const getReferCountMatrix = async (req, res) => {
    try {
        if (!req.user || (req.user.role !== 'admin' && !req.user.admin)) {
            return res.status(403).json({
                success: false,
                message: 'Admin access required',
            });
        }

        const { startDate, endDate, categories: categoriesParam } = req.query;
        const matchStage = {};
        let parsedStart = null;
        let parsedEnd = null;

        if (startDate) {
            parsedStart = parseDateBoundary(startDate, false);
            if (!parsedStart) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid startDate parameter.',
                });
            }
            matchStage.createdAt = { ...(matchStage.createdAt || {}), $gte: parsedStart };
        }

        if (endDate) {
            parsedEnd = parseDateBoundary(endDate, true);
            if (!parsedEnd) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid endDate parameter.',
                });
            }
            matchStage.createdAt = { ...(matchStage.createdAt || {}), $lte: parsedEnd };
        }

        if (parsedStart && parsedEnd && parsedStart > parsedEnd) {
            return res.status(400).json({
                success: false,
                message: 'startDate cannot be after endDate.',
            });
        }

        const pipeline = [];
        if (Object.keys(matchStage).length > 0) {
            pipeline.push({ $match: matchStage });
        }
        pipeline.push({
            $group: {
                _id: {
                    doctorId: {
                        $cond: {
                            if: { $in: [{ $type: '$referredBy' }, ['objectId', 'string', 'int', 'long', 'double']] },
                            then: { $toString: '$referredBy' },
                            else: 'NONE',
                        },
                    },
                    category: { $trim: { input: { $ifNull: ['$category', 'Uncategorized'] } } },
                },
                count: { $sum: 1 },
            },
        });

        const [allDoctors, allCategories, aggregatedCounts] = await Promise.all([
            DoctorDB.find({}).select('_id name phoneNo address').sort({ name: 1 }).lean(),
            Category.find({}).select('_id name').sort({ name: 1 }).lean(),
            Order.aggregate(pipeline),
        ]);

        // Build canonical category list (case-insensitive deduplicated)
        const categories = [];
        const canonicalCategoryByLower = new Map();

        const registerCategory = (rawName) => {
            const trimmed = String(rawName || '').trim() || 'Uncategorized';
            const lower = trimmed.toLowerCase();
            if (!canonicalCategoryByLower.has(lower)) {
                canonicalCategoryByLower.set(lower, trimmed);
                categories.push(trimmed);
            }
            return canonicalCategoryByLower.get(lower);
        };

        const activeCategoryLowerSet = new Set();

        for (const cat of allCategories) {
            const trimmed = String(cat?.name || '').trim();
            if (trimmed) {
                activeCategoryLowerSet.add(trimmed.toLowerCase());
                registerCategory(trimmed);
            }
        }

        // Build doctor rows keyed by stringified _id
        const doctorMap = new Map();
        let noneDoctorKey = null;

        for (const doc of allDoctors) {
            const idStr = String(doc._id);
            const isNone = /^none$/i.test(String(doc.name || '').trim());
            if (isNone && !noneDoctorKey) {
                noneDoctorKey = idStr;
            }
            doctorMap.set(idStr, {
                _id: idStr,
                name: doc.name,
                phoneNo: doc.phoneNo ?? 'N/A',
                address: doc.address || 'N/A',
                isNone,
                counts: {},
                totalRefers: 0,
            });
        }

        const ensureNoneRow = () => {
            if (noneDoctorKey && doctorMap.has(noneDoctorKey)) {
                return noneDoctorKey;
            }
            noneDoctorKey = 'NONE';
            if (!doctorMap.has('NONE')) {
                doctorMap.set('NONE', {
                    _id: 'NONE',
                    name: 'None',
                    phoneNo: 'N/A',
                    address: 'N/A',
                    isNone: true,
                    counts: {},
                    totalRefers: 0,
                });
            }
            return 'NONE';
        };

        for (const bucket of aggregatedCounts) {
            const rawDoctorId = String(bucket._id?.doctorId || '').trim();
            const count = Number(bucket.count) || 0;
            if (count <= 0) continue;

            const canonicalCategory = registerCategory(bucket._id?.category);
            const doctorKey = doctorMap.has(rawDoctorId) ? rawDoctorId : ensureNoneRow();
            const row = doctorMap.get(doctorKey);

            row.counts[canonicalCategory] = (row.counts[canonicalCategory] || 0) + count;
            row.totalRefers += count;
        }

        let finalCategories = categories;
        let doctors = Array.from(doctorMap.values());

        const requestedCategoryList = typeof categoriesParam === 'string'
            ? categoriesParam.split(',').map((c) => c.trim()).filter(Boolean)
            : Array.isArray(categoriesParam)
                ? categoriesParam.map((c) => String(c || '').trim()).filter(Boolean)
                : [];

        if (requestedCategoryList.length > 0) {
            const requestedLowerSet = new Set(requestedCategoryList.map((c) => c.toLowerCase()));
            finalCategories = categories.filter((c) => requestedLowerSet.has(c.toLowerCase()));
            doctors = doctors.map((doc) => {
                const filteredCounts = {};
                let filteredTotal = 0;
                for (const cat of finalCategories) {
                    const val = doc.counts[cat] || 0;
                    if (val > 0) {
                        filteredCounts[cat] = val;
                        filteredTotal += val;
                    }
                }
                return {
                    ...doc,
                    counts: filteredCounts,
                    totalRefers: filteredTotal,
                };
            });
        }

        doctors.sort((a, b) => {
            if (b.totalRefers !== a.totalRefers) return b.totalRefers - a.totalRefers;
            return String(a.name || '').localeCompare(String(b.name || ''));
        });

        const deletedCategories = finalCategories.filter(
            (cat) => !activeCategoryLowerSet.has(cat.toLowerCase())
        );

        res.status(200).json({
            success: true,
            categories: finalCategories,
            deletedCategories,
            doctors,
        });
    } catch (error) {
        console.error('Error generating refer count matrix:', error);
        res.status(500).json({
            success: false,
            message: 'Error generating refer count matrix.',
            error: error.message,
        });
    }
};

module.exports = {
    PlaceOrder,
    fetchOrder,
    fetchPaginatedOrders,
    fetchAllOrder,
    EditOrder,
    DeleteOrder,
    fetchAllOrdersFromDB,
    fetchFilteredOrders,
    getTotalOrdersCount,
    getOrdersWithFilters,
    getReferCountMatrix,
    getMaxSerialSeqForDate,
    reassignDailySerialNumbers,
    parseDateBoundary,
};
