const express = require("express");
const {createUnbilled, fetchUnbilledOrder, fetchAllUnbilledOrder, updateUnbilledOrder, DeleteUnbilledOrder} = require("../controller/unbilled");


const router = express.Router();

router.post("/createUnbilled",createUnbilled)
router.get("/fetchUnbilledOrderById/:orderId" , fetchUnbilledOrder )
router.get("/fetchAllUnbilledOrder" , fetchAllUnbilledOrder )
router.put("/unbilled/:orderId", updateUnbilledOrder)

router.delete("/unbilled/:orderId" , DeleteUnbilledOrder )


module.exports = router;