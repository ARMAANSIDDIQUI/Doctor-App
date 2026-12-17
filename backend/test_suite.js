require('dotenv').config();
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const axios = require('axios');

// Import app
const app = require('./index');
const { runStartupIntegrityCheck, ensureStartupIntegrityCheck, syncDailyCounters } = require('./startupCheck');
const { reassignDailySerialNumbers, getMaxSerialSeqForDate } = require('./controller/order');
const { getISTDateParts } = require('./utils/istDate');

// Models
const Admin = require('./Model/Admin');
const Operator = require('./Model/Operator');
const DoctorDB = require('./Model/Doctor');
const Category = require('./Model/Category');
const SubCategory = require('./Model/SubCategory');
const Patient = require('./Model/patient');
const Order = require('./Model/Order');
const Unbilled = require('./Model/Unbilled');
const Counter = require('./Model/Counter');

const PORT = process.env.PORT || 5000;
const BASE_URL = `http://127.0.0.1:${PORT}`;

let adminToken = '';
let operatorToken = '';

// Test summary
const testResults = {
  passed: 0,
  failed: 0,
  tests: []
};

function recordTest(name, passed, details = '') {
  if (passed) {
    testResults.passed++;
    console.log(`[PASS] ${name}`);
  } else {
    testResults.failed++;
    console.error(`[FAIL] ${name} - ${details}`);
  }
  testResults.tests.push({ name, passed, details });
}

async function runTests() {
  console.log('--- STARTING COMPREHENSIVE ENDPOINTS & LOGIC TEST SUITE ---');

  // Wait for DB connection and startup integrity check to be ready
  while (mongoose.connection.readyState !== 1) {
    await new Promise(r => setTimeout(r, 200));
  }
  await ensureStartupIntegrityCheck();

  const client = axios.create({
    baseURL: BASE_URL,
    proxy: false,
    validateStatus: () => true, // Don't throw on error status codes
  });

  try {
    // ==========================================
    // 1. AUTH & OPERATOR / ADMIN TESTS
    // ==========================================
    console.log('\n--- Testing Auth & Admin / Operator ---');

    // Create temporary test admin
    const testAdminUser = 'test_admin_' + Date.now();
    const testAdminPass = 'pass12345';
    const hashedAdminPass = await bcrypt.hash(testAdminPass, 10);
    const adminDoc = await Admin.create({ username: testAdminUser, password: hashedAdminPass });

    // Test Admin Login
    let res = await client.post('/admin/api/login', { username: testAdminUser, password: testAdminPass });
    recordTest('Admin Login: Valid credentials', res.status === 200 && !!res.data.token, `Status: ${res.status}`);
    if (res.data?.token) adminToken = res.data.token;

    res = await client.post('/admin/api/login', { username: testAdminUser, password: 'wrongpassword' });
    recordTest('Admin Login: Invalid password -> 400', res.status === 400, `Status: ${res.status}`);

    // Test Operator Creation
    const testOpUser = 'test_op_' + Date.now();
    const testOpPass = 'op123456';
    res = await client.post('/api/operators', { username: testOpUser, password: testOpPass });
    recordTest('Operator Create: Valid', res.status === 201, `Status: ${res.status}`);

    res = await client.post('/api/operators', { username: testOpUser, password: testOpPass });
    recordTest('Operator Create: Duplicate username -> 400', res.status === 400, `Status: ${res.status}`);

    // Test Operator Login
    res = await client.post('/api/login', { username: testOpUser, password: testOpPass });
    recordTest('Operator Login: Valid credentials', res.status === 200 && !!res.data.token, `Status: ${res.status}`);
    if (res.data?.token) operatorToken = res.data.token;

    // Test Operator List
    res = await client.get('/api/operators');
    const createdOp = res.data.find(o => o.username === testOpUser);
    recordTest('Operator List: Returns operators without password', res.status === 200 && createdOp && !createdOp.password, `Status: ${res.status}`);

    // Test Operator Change Password
    res = await client.put(`/api/operators/${createdOp?._id}/password`, { newPassword: 'new_op_pass' });
    recordTest('Operator Change Password: Valid', res.status === 200, `Status: ${res.status}`);

    // Test CheckAuth middleware with NO auth header (verifying no server crash / double send error)
    res = await client.get('/api/checkauth');
    recordTest('CheckAuth: Missing header returns 401 without crashing', res.status === 401, `Status: ${res.status}`);

    // Test CheckAuth with Admin Token
    res = await client.get('/api/checkauth', { headers: { Authorization: `Bearer ${adminToken}` } });
    recordTest('CheckAuth: Valid Admin Token returns role=admin', res.status === 200 && res.data.user?.role === 'admin', `Status: ${res.status}`);

    // Test CheckAuth with Operator Token
    res = await client.get('/api/checkauth', { headers: { Authorization: `Bearer ${operatorToken}` } });
    recordTest('CheckAuth: Valid Operator Token returns role=operator', res.status === 200 && res.data.user?.role === 'operator', `Status: ${res.status}`);

    // ==========================================
    // 2. CATEGORY & SUBCATEGORY TESTS
    // ==========================================
    console.log('\n--- Testing Categories & Subcategories ---');

    const catName = 'TestCat_' + Date.now();
    res = await client.post('/api/addCategory', { name: catName });
    recordTest('Category Add: Valid', res.status === 201 && res.data.category?.name === catName, `Status: ${res.status}`);
    const catId = res.data.category?._id;

    res = await client.post('/api/addCategory', { name: catName });
    recordTest('Category Add: Duplicate -> 400', res.status === 400, `Status: ${res.status}`);

    res = await client.get(`/api/category/${catId}`);
    recordTest('Category Get By ID: Valid', res.status === 200 && res.data.category?.name === catName, `Status: ${res.status}`);

    res = await client.get('/api/categories');
    recordTest('Category Get All: Valid list', res.status === 200 && Array.isArray(res.data.categories), `Status: ${res.status}`);

    const updatedCatName = catName + '_Updated';
    res = await client.put(`/api/category/${catId}`, { name: updatedCatName });
    recordTest('Category Update: Valid', res.status === 200 && res.data.category?.name === updatedCatName, `Status: ${res.status}`);

    // Subcategory Add
    const subCatName = 'TestSubCat_' + Date.now();
    res = await client.post('/api/addSubCategory', {
      name: subCatName,
      category: updatedCatName,
      price: 1500,
      referralFee: 300
    });
    recordTest('SubCategory Add: Valid', res.status === 201 && res.data.category?.name === subCatName, `Status: ${res.status}`);
    const subCatId = res.data.category?._id;

    res = await client.get(`/api/subcategory/${subCatId}`);
    recordTest('SubCategory Get By ID: Valid', res.status === 200 && res.data.category?.price === 1500, `Status: ${res.status}`);

    res = await client.get(`/api/subcategory?category=${encodeURIComponent(updatedCatName)}`);
    recordTest('SubCategory Get By Category: Valid', res.status === 200 && res.data.subcategories?.length > 0, `Status: ${res.status}`);

    res = await client.get('/api/subcategories');
    recordTest('SubCategory Get All: Valid list', res.status === 200 && Array.isArray(res.data.Subcategories), `Status: ${res.status}`);

    res = await client.put(`/api/subcategory/${subCatId}`, {
      name: subCatName + '_Updated',
      category: updatedCatName,
      price: 1800,
      referralFee: 400
    });
    recordTest('SubCategory Update: Valid', res.status === 200 && res.data.category?.price === 1800, `Status: ${res.status}`);

    // ==========================================
    // 3. DOCTOR CRUD & LOGICS
    // ==========================================
    console.log('\n--- Testing Doctor CRUD & Logics ---');

    const docPhone = Math.floor(1000000000 + Math.random() * 9000000000);
    const docName = 'Dr. Test_' + Date.now();
    res = await client.post('/api/doctor/add', {
      name: docName,
      phoneNo: docPhone,
      address: 'Test Clinic Road',
      totalCommission: 0
    });
    recordTest('Doctor Add: Valid', res.status === 200 && res.data.success === true, `Status: ${res.status}`);

    // Fetch doctors to get created doctor ID
    res = await client.get('/api/doctors');
    const createdDoctor = res.data.doctors?.find(d => d.name === docName);
    const doctorId = createdDoctor?._id;
    recordTest('Doctor List: Contains created doctor', !!createdDoctor, `DoctorId: ${doctorId}`);

    // Test 'None' Doctor Add protection
    res = await client.post('/api/doctor/add', {
      name: 'None',
      phoneNo: 1111111111,
      address: 'N/A'
    });
    // If None already exists, should return 409
    recordTest("Doctor Add 'None': Protected against duplicates -> 409", res.status === 409, `Status: ${res.status}`);

    // Test Doctor Get By ID
    res = await client.get(`/api/doctor/${doctorId}`);
    recordTest('Doctor Get By ID: Valid', res.status === 200 && res.data.doctor?.name === docName, `Status: ${res.status}`);

    // Test Doctor Get By ID = 0 (placeholder handler)
    res = await client.get('/api/doctor/0');
    recordTest('Doctor Get By ID: "0" returns placeholder info', res.status === 200 && res.data.doctor === 'none', `Status: ${res.status}`);

    // Test Doctor Total Count
    res = await client.get('/api/doctors/count');
    recordTest('Doctor Count: Returns count number', res.status === 200 && typeof res.data.totalDoctors === 'number', `Total: ${res.data?.totalDoctors}`);

    // Test Doctor Update
    res = await client.put(`/api/doctor/${doctorId}`, {
      name: docName + '_Updated',
      phoneNo: docPhone,
      address: 'Updated Street 123'
    });
    recordTest('Doctor Update: Valid', res.status === 200 && res.data.updatedDoctor?.address === 'Updated Street 123', `Status: ${res.status}`);

    // ==========================================
    // 4. PATIENT CRUD & LOGICS
    // ==========================================
    console.log('\n--- Testing Patient CRUD & Logics ---');

    const patientPhone = Math.floor(1000000000 + Math.random() * 9000000000);
    const patientName = 'Patient_' + Date.now();
    res = await client.post('/api/patient/add', {
      name: patientName,
      age: '30',
      gender: 'Male',
      address: 'Civil Lines',
      phoneNo: patientPhone
    });
    recordTest('Patient Add: Valid', res.status === 200 && res.data.success === true, `Status: ${res.status}`);

    // Check patient is new by phone
    res = await client.get(`/api/checkPatient?phoneNo=${patientPhone}`);
    recordTest('Patient Check By Phone: Existing returns isNew=false', res.status === 200 && res.data.isNew === false, `isNew: ${res.data?.isNew}`);

    res = await client.get(`/api/checkPatient?phoneNo=999999999999`);
    recordTest('Patient Check By Phone: Non-existent returns isNew=true', res.status === 200 && res.data.isNew === true, `isNew: ${res.data?.isNew}`);

    // Get patients by phone
    res = await client.get(`/api/patients?phoneNo=${patientPhone}`);
    const foundPatient = res.data.patients?.[0];
    const patientId = foundPatient?._id;
    recordTest('Patient Get By Phone: Found', res.status === 200 && !!foundPatient, `PatientId: ${patientId}`);

    // Get patient by ID
    res = await client.get(`/api/patient/${patientId}`);
    recordTest('Patient Get By ID: Valid', res.status === 200 && res.data.patient?.name === patientName, `Status: ${res.status}`);

    // Update patient
    res = await client.put(`/api/patient/${patientId}`, {
      name: patientName + '_Updated',
      age: '31',
      gender: 'Male',
      address: 'New Civil Lines',
      phoneNo: patientPhone
    });
    recordTest('Patient Update: Valid', res.status === 200 && res.data.updatedPatient?.age === '31', `Status: ${res.status}`);

    // Get patient count
    res = await client.get('/api/patients/count');
    recordTest('Patient Count: Valid number', res.status === 200 && typeof res.data.totalPatients === 'number', `Count: ${res.data?.totalPatients}`);

    // Get all patients
    res = await client.get('/api/allPatients');
    recordTest('All Patients: Returns list', res.status === 200 && Array.isArray(res.data.patients), `Status: ${res.status}`);

    // ==========================================
    // 5. ORDER CRUD & BUSINESS LOGICS
    // ==========================================
    console.log('\n--- Testing Order Placement, Commissions & CRUD ---');

    // Get initial doctor commission
    const docBefore = await DoctorDB.findById(doctorId);
    const initialCommission = docBefore?.totalCommission || 0;

    const orderData = {
      name: patientName,
      age: '30',
      gender: 'Male',
      address: 'Civil Lines',
      phoneNo: patientPhone,
      category: updatedCatName,
      subcategory: subCatName,
      fees: 2000,
      discount: 200,
      finalPayment: 1800,
      paymentMode: 'Cash',
      referralFee: 500, // Commission should be 500 - 200 = 300
      placedBy: 'OperatorTest',
      referredBy: doctorId.toString(),
      online: 0,
      cash: 1800
    };

    res = await client.post('/api/placeOrder', orderData);
    recordTest('Order Place: Valid order created', res.status === 201 && !!res.data.order, `Status: ${res.status}`);
    const createdOrder = res.data.order;
    const orderId = createdOrder?._id;

    recordTest(
      'Order Place: Returns populated referredBy doctor object',
      typeof createdOrder?.referredBy === 'object' && createdOrder?.referredBy?.name === docName + '_Updated',
      `ReferredBy: ${JSON.stringify(createdOrder?.referredBy)}`
    );

    // Place Order with populated object { _id, name } in referredBy (must unwrap instead of falling back to None)
    res = await client.post('/api/placeOrder', {
      ...orderData,
      referredBy: { _id: doctorId.toString(), name: docName + '_Updated' },
      referralFee: 0,
      discount: 0
    });
    const orderFromObj = res.data.order;
    recordTest(
      'Order Place: Unwraps populated object referredBy without losing doctor',
      res.status === 201 && String(orderFromObj?.referredBy?._id) === String(doctorId) && orderFromObj?.referredBy?.name === docName + '_Updated',
      `Status: ${res.status}, ReferredBy: ${JSON.stringify(orderFromObj?.referredBy)}`
    );
    if (orderFromObj?._id) {
      await client.delete(`/api/orders/${orderFromObj._id}`);
    }

    // Place Order with nonexistent 24-hex ObjectId must return 400 (never silently assign None)
    res = await client.post('/api/placeOrder', {
      ...orderData,
      referredBy: '507f1f77bcf86cd799439011'
    });
    recordTest('Order Place: Nonexistent doctor ObjectId rejected -> 400', res.status === 400, `Status: ${res.status}`);

    // Check serialNo format DDMMYYYYxx (IST)
    const expectedPrefix = getISTDateParts(new Date()).ddMMyyyy;
    recordTest('Order Place: Serial number format check', createdOrder?.serialNo?.startsWith(expectedPrefix), `SerialNo: ${createdOrder?.serialNo}`);

    // Check Doctor Commission was updated: initial + (500 - 200) = initial + 300
    const docAfter = await DoctorDB.findById(doctorId);
    const expectedCommission = initialCommission + (500 - 200);
    recordTest('Order Place: Doctor commission updated correctly', docAfter?.totalCommission === expectedCommission, `Expected: ${expectedCommission}, Got: ${docAfter?.totalCommission}`);

    // Place Order with referredBy = 'none'
    const orderDataNone = {
      ...orderData,
      referredBy: 'none'
    };
    res = await client.post('/api/placeOrder', orderDataNone);
    const orderNone = res.data.order;
    recordTest('Order Place: "none" doctor handled and placeholder assigned', res.status === 201 && !!orderNone?.referredBy, `ReferredBy: ${orderNone?.referredBy}`);

    // Check Fetch Order by ID
    res = await client.get(`/api/fetchOrder/${orderId}`);
    recordTest('Order Fetch By ID: Valid', res.status === 200 && res.data.order?._id === orderId, `Status: ${res.status}`);

    // Check Orders Count
    res = await client.get('/api/orders/count');
    recordTest('Order Count: Returns number', res.status === 200 && typeof res.data.totalOrders === 'number', `Total: ${res.data?.totalOrders}`);

    // Check Filtered / Paginated Orders
    res = await client.get(`/api/orders/filter?page=1&limit=10`);
    recordTest('Order Filter: Paginated with page & limit', res.status === 200 && Array.isArray(res.data.orders) && res.data.totalPages >= 1, `TotalPages: ${res.data?.totalPages}`);

    // Check Filtered with skip & limit (for MonthlyReport UI)
    res = await client.get(`/api/orders/filter?skip=0&limit=5`);
    recordTest('Order Filter: Works with skip & limit', res.status === 200 && Array.isArray(res.data.orders), `Length: ${res.data?.orders?.length}`);

    // Check Search Query filter
    res = await client.get(`/api/orders/filter?searchQuery=${encodeURIComponent(patientName)}`);
    const foundBySearch = res.data.orders?.some(o => o.name === patientName);
    recordTest('Order Filter: Search by patient name', res.status === 200 && foundBySearch, `Found: ${foundBySearch}`);

    // Test Edit Order: Change discount from 200 to 100
    // Expected new commission: referralFee (500) - newDiscount (100) = 400
    // Commission diff: +100 to doctor
    res = await client.put(`/api/orders/${orderId}`, {
      discount: 100,
      finalPayment: 1900
    });
    recordTest('Order Edit: Update discount', res.status === 200 && res.data.order?.discount === 100, `Status: ${res.status}`);

    const docAfterEdit = await DoctorDB.findById(doctorId);
    const expectedCommissionAfterEdit = initialCommission + (500 - 100);
    recordTest('Order Edit: Doctor commission adjusted after discount update', docAfterEdit?.totalCommission === expectedCommissionAfterEdit, `Expected: ${expectedCommissionAfterEdit}, Got: ${docAfterEdit?.totalCommission}`);

    // Test Edit Order: Change referredBy from doctorId to Doctor B and back
    const docBName = 'Dr. TestB_' + Date.now();
    const docBRes = await client.post('/api/doctor/add', {
      name: docBName,
      phoneNo: Math.floor(1000000000 + Math.random() * 9000000000),
      address: 'Clinic B',
      totalCommission: 0
    });
    const docB = docBRes.data?.doctor;
    const docBId = docB?._id;
    recordTest('Doctor B Add: Returns created doctor object', docBRes.status === 200 && !!docBId, `Status: ${docBRes.status}`);

    res = await client.put(`/api/orders/${orderId}`, {
      referredBy: docBId
    });
    const editedOrderDocB = res.data.order;
    const rawOrderDocB = await Order.collection.findOne({ _id: new mongoose.Types.ObjectId(orderId) });
    const docAAfterSwitch = await DoctorDB.findById(doctorId);
    const docBAfterSwitch = await DoctorDB.findById(docBId);
    recordTest(
      'Order Edit: Changing referredBy returns populated doctor & stores true BSON ObjectId',
      res.status === 200 &&
        String(editedOrderDocB?.referredBy?._id) === String(docBId) &&
        editedOrderDocB?.referredBy?.name === docBName &&
        rawOrderDocB?.referredBy?._bsontype === 'ObjectId' &&
        String(rawOrderDocB?.referredBy) === String(docBId),
      `ReferredBy: ${JSON.stringify(editedOrderDocB?.referredBy)}, RawBSON: ${rawOrderDocB?.referredBy?._bsontype}`
    );
    recordTest(
      'Order Edit: Changing referredBy transfers commission from Doctor A to Doctor B',
      docAAfterSwitch?.totalCommission === initialCommission && docBAfterSwitch?.totalCommission === 400,
      `DocA: ${docAAfterSwitch?.totalCommission}, DocB: ${docBAfterSwitch?.totalCommission}`
    );

    // Switch back to doctorId for downstream delete cascade test, then remove Doctor B
    await client.put(`/api/orders/${orderId}`, { referredBy: doctorId.toString() });
    if (docBId) {
      await DoctorDB.findByIdAndDelete(docBId);
    }

    // Test getPatientsByDoctorAndDate (Patients Report for Doctor)
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - 1);
    const endDate = new Date();
    endDate.setDate(endDate.getDate() + 1);

    res = await client.get(`/api/patientsReport?doctorId=${doctorId}&startDate=${startDate.toISOString()}&endDate=${endDate.toISOString()}`);
    recordTest('Patients Report: Fetches doctor report by ObjectId and Date', res.status === 200 && res.data.patients?.length > 0, `Status: ${res.status}, Patients: ${res.data?.patients?.length}`);

    // ==========================================
    // 5A. ORDER SORTING TESTS (createdAt, updatedAt, serialNo)
    // ==========================================
    console.log('\n--- Testing Order Filter Sorting (createdAt, updatedAt, serialNo) ---');

    const sortTag = 'SORTTAG_' + Date.now();
    await Order.deleteMany({ serialNo: { $in: ['0101202699', '01012026100'] }, name: /^SORTTAG_/ });
    const s1 = await Order.create({
      ...orderData,
      name: `${sortTag}_1`,
      serialNo: '0101209999',
      referralFee: 0,
      discount: 0,
      referredBy: doctorId,
    });
    await new Promise(r => setTimeout(r, 30));
    const s2 = await Order.create({
      ...orderData,
      name: `${sortTag}_2`,
      serialNo: '01012099100',
      referralFee: 0,
      discount: 0,
      referredBy: doctorId,
    });
    await new Promise(r => setTimeout(r, 30));
    const s3 = await Order.create({
      ...orderData,
      name: `${sortTag}_3`,
      serialNo: '0201209901',
      referralFee: 0,
      discount: 0,
      referredBy: doctorId,
    });

    // Edit s1 last so s1.updatedAt is newest while s1.createdAt remains oldest
    await new Promise(r => setTimeout(r, 30));
    await client.put(`/api/orders/${s1._id}`, { address: 'Edited Latest Address' });

    res = await client.get(`/api/orders/filter?searchQuery=${encodeURIComponent(sortTag)}&sortBy=createdAt&sortOrder=asc`);
    const createdAscIds = (res.data.orders || []).map(o => String(o._id));
    recordTest(
      'Order Filter Sort: createdAt asc',
      res.status === 200 &&
        createdAscIds[0] === String(s1._id) &&
        createdAscIds[1] === String(s2._id) &&
        createdAscIds[2] === String(s3._id),
      `Order: ${createdAscIds.join(', ')}`
    );

    res = await client.get(`/api/orders/filter?searchQuery=${encodeURIComponent(sortTag)}&sortBy=createdAt&sortOrder=desc`);
    const createdDescIds = (res.data.orders || []).map(o => String(o._id));
    recordTest(
      'Order Filter Sort: createdAt desc',
      res.status === 200 &&
        createdDescIds[0] === String(s3._id) &&
        createdDescIds[1] === String(s2._id) &&
        createdDescIds[2] === String(s1._id),
      `Order: ${createdDescIds.join(', ')}`
    );

    res = await client.get(`/api/orders/filter?searchQuery=${encodeURIComponent(sortTag)}&sortBy=updatedAt&sortOrder=desc`);
    const updatedDescIds = (res.data.orders || []).map(o => String(o._id));
    recordTest(
      'Order Filter Sort: updatedAt desc puts recently edited order first',
      res.status === 200 &&
        updatedDescIds[0] === String(s1._id) &&
        updatedDescIds[1] === String(s3._id) &&
        updatedDescIds[2] === String(s2._id),
      `Order: ${updatedDescIds.join(', ')}`
    );

    res = await client.get(`/api/orders/filter?searchQuery=${encodeURIComponent(sortTag)}&sortBy=updatedAt&sortOrder=asc`);
    const updatedAscIds = (res.data.orders || []).map(o => String(o._id));
    recordTest(
      'Order Filter Sort: updatedAt asc puts recently edited order last',
      res.status === 200 &&
        updatedAscIds[0] === String(s2._id) &&
        updatedAscIds[1] === String(s3._id) &&
        updatedAscIds[2] === String(s1._id),
      `Order: ${updatedAscIds.join(', ')}`
    );

    res = await client.get(`/api/orders/filter?searchQuery=${encodeURIComponent(sortTag)}&sortBy=serialNo&sortOrder=asc`);
    const serialAscList = (res.data.orders || []).map(o => o.serialNo);
    recordTest(
      'Order Filter Sort: serialNo asc orders chronologically & numerically (99 < 100 < next day 01)',
      res.status === 200 &&
        serialAscList[0] === '0101209999' &&
        serialAscList[1] === '01012099100' &&
        serialAscList[2] === '0201209901',
      `Serials: ${serialAscList.join(', ')}`
    );

    res = await client.get(`/api/orders/filter?searchQuery=${encodeURIComponent(sortTag)}&sortBy=serialNo&sortOrder=desc`);
    const serialDescList = (res.data.orders || []).map(o => o.serialNo);
    recordTest(
      'Order Filter Sort: serialNo desc orders reverse chronologically & numerically',
      res.status === 200 &&
        serialDescList[0] === '0201209901' &&
        serialDescList[1] === '01012099100' &&
        serialDescList[2] === '0101209999',
      `Serials: ${serialDescList.join(', ')}`
    );

    res = await client.get('/api/orders/filter?sortBy=invalidField');
    recordTest('Order Filter Sort: Invalid sortBy -> 400', res.status === 400, `Status: ${res.status}`);

    res = await client.get('/api/orders/filter?sortBy=createdAt&sortOrder=sideways');
    recordTest('Order Filter Sort: Invalid sortOrder -> 400', res.status === 400, `Status: ${res.status}`);

    await Order.deleteMany({ _id: { $in: [s1._id, s2._id, s3._id] } });

    // ==========================================
    // 5C. SERIAL NUMBER SELF-HEALING & COUNTER SYNC TESTS
    // ==========================================
    console.log('\n--- Testing Serial Number Self-Healing & Counter Sync ---');

    // 1. Stale inflated Counter must NOT cause PlaceOrder to skip serial numbers
    const beforeMaxSeq = await getMaxSerialSeqForDate(expectedPrefix);
    await Counter.findOneAndUpdate(
      { date: expectedPrefix },
      { $inc: { count: 5 } },
      { upsert: true }
    );
    const staleRes = await client.post('/api/placeOrder', {
      ...orderData,
      referredBy: 'none',
      referralFee: 0,
      discount: 0,
    });
    const staleOrder = staleRes.data?.order;
    const expectedStaleSerial = `${expectedPrefix}${String(beforeMaxSeq + 1).padStart(2, '0')}`;
    recordTest(
      'Serial Self-Heal: Stale inflated Counter ignored; PlaceOrder uses actual maxSeq + 1',
      staleRes.status === 201 && staleOrder?.serialNo === expectedStaleSerial,
      `Expected: ${expectedStaleSerial}, Got: ${staleOrder?.serialNo}`
    );
    if (staleOrder?._id) {
      await client.delete(`/api/orders/${staleOrder._id}`);
    }

    // 2. syncDailyCounters() resets stale counters for synthetic date with 0 orders
    await Counter.findOneAndUpdate(
      { date: '31122099' },
      { $set: { count: 7 } },
      { upsert: true }
    );
    await syncDailyCounters();
    const healedSyntheticCounter = await Counter.findOne({ date: '31122099' }).lean();
    recordTest(
      'Counter Sync: Resets stale Counter with 0 orders back to 0',
      healedSyntheticCounter?.count === 0,
      `Count: ${healedSyntheticCounter?.count}`
    );
    await Counter.deleteOne({ date: '31122099' });

    // 3. reassignDailySerialNumbers() fixes gaps starting from 01 without altering updatedAt
    const fixedUpdatedAt = new Date('2026-12-01T10:15:00.000Z');
    const r1 = await Order.collection.insertOne({
      ...orderData,
      referredBy: doctorId,
      referralFee: 0,
      discount: 0,
      serialNo: '3012209903',
      createdAt: new Date('2026-12-01T09:00:00.000Z'),
      updatedAt: fixedUpdatedAt,
    });
    const r2 = await Order.collection.insertOne({
      ...orderData,
      referredBy: doctorId,
      referralFee: 0,
      discount: 0,
      serialNo: '3012209905',
      createdAt: new Date('2026-12-01T09:30:00.000Z'),
      updatedAt: fixedUpdatedAt,
    });
    await reassignDailySerialNumbers('30122099');
    const r1After = await Order.collection.findOne({ _id: r1.insertedId });
    const r2After = await Order.collection.findOne({ _id: r2.insertedId });
    const rCounterAfter = await Counter.findOne({ date: '30122099' }).lean();
    recordTest(
      'Serial Heal: Renumbers gaps to 01..02, syncs Counter to 2, and preserves updatedAt',
      r1After?.serialNo === '3012209901' &&
        r2After?.serialNo === '3012209902' &&
        rCounterAfter?.count === 2 &&
        new Date(r1After?.updatedAt).getTime() === fixedUpdatedAt.getTime() &&
        new Date(r2After?.updatedAt).getTime() === fixedUpdatedAt.getTime(),
      `r1=${r1After?.serialNo}, r2=${r2After?.serialNo}, counter=${rCounterAfter?.count}`
    );
    await Order.collection.deleteMany({ _id: { $in: [r1.insertedId, r2.insertedId] } });
    await Counter.deleteOne({ date: '30122099' });

    // ==========================================
    // 5B. REFER COUNT MATRIX API TESTS
    // ==========================================
    console.log('\n--- Testing Refer Count Matrix API ---');

    res = await client.get('/api/orders/refer-count-matrix');
    recordTest('Refer Matrix: Missing token -> 401', res.status === 401, `Status: ${res.status}`);

    res = await client.get('/api/orders/refer-count-matrix', {
      headers: { Authorization: `Bearer ${operatorToken}` }
    });
    recordTest('Refer Matrix: Operator token -> 403', res.status === 403, `Status: ${res.status}`);

    res = await client.get('/api/orders/refer-count-matrix?startDate=2026-02-31', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    recordTest('Refer Matrix: Invalid startDate -> 400', res.status === 400, `Status: ${res.status}`);

    res = await client.get('/api/orders/refer-count-matrix?startDate=2026-12-10&endDate=2026-12-01', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    recordTest('Refer Matrix: startDate > endDate -> 400', res.status === 400, `Status: ${res.status}`);

    res = await client.get(`/api/orders/refer-count-matrix?categories=${encodeURIComponent(updatedCatName)}`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const matrixDocRow = res.data.doctors?.find(d => String(d._id) === String(doctorId));
    recordTest(
      'Refer Matrix: Valid admin query returns counts per category',
      res.status === 200 && res.data.success === true && matrixDocRow?.counts?.[updatedCatName] >= 1 && matrixDocRow?.totalRefers >= 1,
      `Status: ${res.status}, Row: ${JSON.stringify(matrixDocRow)}`
    );

    // ==========================================
    // 6. UNBILLED ORDERS TESTS
    // ==========================================
    console.log('\n--- Testing Unbilled Orders ---');

    const unbilledData = {
      name: 'Unbilled_' + patientName,
      age: '28',
      gender: 'Female',
      address: 'Test Colony',
      phoneNo: patientPhone,
      category: updatedCatName,
      subcategory: subCatName,
      fees: 1500,
      discount: 100,
      finalPayment: 1400,
      paymentMode: 'Online',
      referralFee: 300,
      placedBy: 'OperatorTest',
      referredBy: doctorId.toString()
    };

    res = await client.post('/api/createUnbilled', unbilledData);
    recordTest(
      'Unbilled Create: Valid & returns populated referredBy',
      res.status === 201 &&
        res.data.unbilled?.serialNo?.startsWith('UB') &&
        res.data.unbilled?.referredBy?.name === docName + '_Updated',
      `Serial: ${res.data.unbilled?.serialNo}, ReferredBy: ${JSON.stringify(res.data.unbilled?.referredBy)}`
    );
    const unbilledId = res.data.unbilled?._id;

    res = await client.get(`/api/fetchUnbilledOrderById/${unbilledId}`);
    recordTest(
      'Unbilled Fetch By ID: Valid & populated referredBy',
      res.status === 200 &&
        res.data.order?._id === unbilledId &&
        res.data.order?.referredBy?.name === docName + '_Updated',
      `Status: ${res.status}`
    );

    res = await client.get('/api/fetchAllUnbilledOrder');
    const fetchedUnbilledRow = res.data.orders?.find(u => u._id === unbilledId);
    recordTest(
      'Unbilled Fetch All: Valid list with populated referredBy',
      res.status === 200 &&
        Array.isArray(res.data.orders) &&
        fetchedUnbilledRow?.referredBy?.name === docName + '_Updated',
      `Count: ${res.data?.orders?.length}`
    );

    res = await client.put(`/api/unbilled/${unbilledId}`, { referredBy: 'none' });
    recordTest(
      'Unbilled Update: Updates referredBy to None doctor cleanly',
      res.status === 200 && /^none$/i.test(res.data.order?.referredBy?.name || ''),
      `Status: ${res.status}, ReferredBy: ${JSON.stringify(res.data.order?.referredBy)}`
    );

    res = await client.delete(`/api/unbilled/${unbilledId}`);
    recordTest('Unbilled Delete: Valid', res.status === 200, `Status: ${res.status}`);

    // ==========================================
    // 6B. STARTUP INTEGRITY RESCUE TESTS
    // ==========================================
    console.log('\n--- Testing Startup Integrity Rescue Check ---');

    const synthBase = {
      name: 'Synth_Rescue',
      age: '25',
      gender: 'Male',
      address: 'Test',
      phoneNo: 9999999999,
      category: updatedCatName,
      subcategory: subCatName,
      fees: 1000,
      discount: 0,
      finalPayment: 1000,
      paymentMode: 'Cash',
      referralFee: 0,
      placedBy: 'TestRunner',
      createdAt: new Date(),
      updatedAt: new Date()
    };
    const synthStrInsert = await Order.collection.insertOne({
      ...synthBase,
      serialNo: 'SYNTHSTR_' + Date.now(),
      referredBy: doctorId.toString()
    });
    const synthObjInsert = await Order.collection.insertOne({
      ...synthBase,
      serialNo: 'SYNTHOBJ_' + Date.now(),
      referredBy: { _id: doctorId.toString(), name: 'StaleEmbeddedName' }
    });

    await runStartupIntegrityCheck();

    const rescuedStr = await Order.collection.findOne({ _id: synthStrInsert.insertedId });
    const rescuedObj = await Order.collection.findOne({ _id: synthObjInsert.insertedId });
    recordTest(
      'Startup Check: Rescues string & embedded-object referredBy to true ObjectId without overwriting with None',
      rescuedStr?.referredBy?._bsontype === 'ObjectId' &&
        String(rescuedStr.referredBy) === String(doctorId) &&
        rescuedObj?.referredBy?._bsontype === 'ObjectId' &&
        String(rescuedObj.referredBy) === String(doctorId),
      `Str: ${rescuedStr?.referredBy}, Obj: ${rescuedObj?.referredBy}`
    );

    await Order.collection.deleteMany({
      _id: { $in: [synthStrInsert.insertedId, synthObjInsert.insertedId] }
    });

    // ==========================================
    // 7. CLEANUP & DELETE CASCADE LOGICS
    // ==========================================
    console.log('\n--- Testing Delete Cascades & Reassignment ---');

    // Test Delete Doctor: Orders should be reassigned to 'None' doctor
    res = await client.delete(`/api/doctor/${doctorId}`);
    recordTest('Doctor Delete: Successfully deleted', res.status === 200, `Status: ${res.status}`);

    // Check that createdOrder has referredBy reassigned to 'None' doctor
    const orderAfterDoctorDelete = await Order.findById(orderId);
    const noneDoc = await DoctorDB.findOne({ name: /^None$/i });
    recordTest('Doctor Delete: Order reassigned to None doctor', String(orderAfterDoctorDelete?.referredBy) === String(noneDoc?._id), `ReferredBy: ${orderAfterDoctorDelete?.referredBy}, NoneId: ${noneDoc?._id}`);

    // Test Delete Order & Serial No Reassignment
    const secondSeqRes = await client.post('/api/placeOrder', {
      ...orderData,
      referredBy: 'none'
    });
    const secondSeqOrder = secondSeqRes.data.order;
    const seqNumBefore = parseInt(String(secondSeqOrder?.serialNo || '').slice(8), 10);

    res = await client.delete(`/api/orders/${orderId}`);
    recordTest('Order Delete: Successfully deleted', res.status === 200, `Status: ${res.status}`);

    const secondAfterDelete = await Order.findById(secondSeqOrder?._id);
    const seqNumAfter = parseInt(String(secondAfterDelete?.serialNo || '').slice(8), 10);
    recordTest(
      'Order Delete: Shifts subsequent daily serial numbers downward',
      !!secondAfterDelete && seqNumAfter === seqNumBefore - 1,
      `Before: ${secondSeqOrder?.serialNo}, After: ${secondAfterDelete?.serialNo}`
    );

    if (secondSeqOrder?._id) {
      await client.delete(`/api/orders/${secondSeqOrder._id}`);
    }
    if (orderNone?._id) {
      await client.delete(`/api/orders/${orderNone._id}`);
    }

    // Test Delete SubCategory
    res = await client.delete(`/api/subcategory/${subCatId}`);
    recordTest('SubCategory Delete: Valid', res.status === 200, `Status: ${res.status}`);

    // Test Delete Category
    res = await client.delete(`/api/category/${catId}`);
    recordTest('Category Delete: Valid', res.status === 200, `Status: ${res.status}`);

    // Test Delete Operator
    res = await client.delete(`/api/operators/${createdOp?._id}`);
    recordTest('Operator Delete: Valid', res.status === 200, `Status: ${res.status}`);

    // Clean up test admin and test patient
    await Admin.findByIdAndDelete(adminDoc._id);
    await Patient.findByIdAndDelete(patientId);

  } catch (error) {
    console.error('CRITICAL UNHANDLED ERROR IN TEST SUITE:', error);
  } finally {
    await syncDailyCounters().catch((err) => {
      console.error('Error syncing daily counters during test cleanup:', err);
    });
    console.log('\n==========================================');
    console.log(`TEST RESULTS: ${testResults.passed} PASSED, ${testResults.failed} FAILED`);
    console.log('==========================================');

    await mongoose.connection.close();
    process.exit(testResults.failed > 0 ? 1 : 0);
  }
}

runTests();
