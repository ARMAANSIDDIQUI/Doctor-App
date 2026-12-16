const Unbilled = require('../Model/Unbilled');
const { getISTDateParts } = require('../utils/istDate');
const { resolveDoctorReference } = require('../utils/doctorReference');

const createUnbilled = async (req, res) => {
  try {
    const {
      name,
      age,
      gender,
      address,
      phoneNo,
      referredBy,
      category,
      subcategory,
      fees,
      discount = 0,
      finalPayment,
      paymentMode,
      referralFee,
      placedBy,
    } = req.body;

    // Generate a unique serial number using IST date and random number
    const { ddMMyyyy } = getISTDateParts(new Date());
    const random = Math.floor(Math.random() * 1000).toString().padStart(3, '0');
    const serialNo = `UB${ddMMyyyy}${random}`;

    // Resolve and validate referring doctor into a true Doctor ObjectId
    const resolved = await resolveDoctorReference(referredBy, {
      allowEmptyAsNone: true,
      requireExisting: true,
    });
    if (!resolved.ok) {
      return res.status(resolved.status).json({
        message: resolved.message,
      });
    }

    // Create a new unbilled record
    const newUnbilled = new Unbilled({
      serialNo,
      name,
      age,
      gender,
      address,
      phoneNo,
      referredBy: resolved.doctorId,
      category,
      subcategory,
      fees,
      discount,
      finalPayment,
      paymentMode,
      referralFee,
      placedBy,
    });

    // Save and populate the unbilled record
    const savedUnbilled = await newUnbilled.save();
    await savedUnbilled.populate('referredBy');

    // Send success response
    res.status(201).json({
      message: 'Unbilled record created successfully',
      unbilled: savedUnbilled,
    });

  } catch (error) {
    console.error('Error creating unbilled record:', error);
    res.status(500).json({
      message: 'Error creating unbilled record',
      error: error.message,
    });
  }
};

const fetchUnbilledOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    const order = await Unbilled.findById(orderId).populate('referredBy');

    if (!order) {
      return res.status(404).json({
        message: 'Unbilled record not found',
      });
    }

    res.status(200).json({
      message: 'Unbilled record fetched successfully',
      order,
    });
  } catch (error) {
    console.error('Error fetching unbilled record:', error);
    res.status(500).json({
      message: 'Error fetching unbilled record',
      error: error.message,
    });
  }
};

const fetchAllUnbilledOrder = async (req, res) => {
  try {
    const orders = await Unbilled.find().populate('referredBy').sort({ createdAt: -1 });
    res.status(200).json({
      message: 'All unbilled records fetched successfully',
      orders,
    });
  } catch (error) {
    console.error('Error fetching all unbilled records:', error);
    res.status(500).json({
      message: 'Error fetching all unbilled records',
      error: error.message,
    });
  }
};

const updateUnbilledOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    const updateData = { ...req.body };
    delete updateData._id;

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

    const updatedOrder = await Unbilled.findByIdAndUpdate(orderId, updateData, {
      new: true,
      runValidators: true,
    }).populate('referredBy');

    if (!updatedOrder) {
      return res.status(404).json({
        message: 'Unbilled record not found',
      });
    }

    res.status(200).json({
      message: 'Unbilled record updated successfully',
      order: updatedOrder,
    });
  } catch (error) {
    console.error('Error updating unbilled record:', error);
    res.status(500).json({
      message: 'Error updating unbilled record',
      error: error.message,
    });
  }
};

const DeleteUnbilledOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    const deletedOrder = await Unbilled.findByIdAndDelete(orderId);

    if (!deletedOrder) {
      return res.status(404).json({
        message: 'Unbilled record not found',
      });
    }

    res.status(200).json({
      message: 'Unbilled record deleted successfully',
    });
  } catch (error) {
    console.error('Error deleting unbilled record:', error);
    res.status(500).json({
      message: 'Error deleting unbilled record',
      error: error.message,
    });
  }
};

module.exports = {
  createUnbilled,
  fetchUnbilledOrder,
  fetchAllUnbilledOrder,
  updateUnbilledOrder,
  DeleteUnbilledOrder
};
