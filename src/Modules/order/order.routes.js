import { Router } from "express";
import {
  createOrder,
  getAllOrders,
  getOneOrder,
  updateStatus,
} from "./order.controller.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { authorization } from "../../middleware/authorization.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import { uuidParamSchema } from "../../utils/validationHelpers.js";
import apiAuth from "../../middleware/apiAuth.middelware.js";
import {
  createOrderSchema,
  getOrdersQuerySchema,
  updateOrderStatusSchema,
} from "./order.validation.js";

const router = Router();
const validateOrderId = validationMiddle(uuidParamSchema("id", "Order ID"));
const managerAccess = [
  apiAuth,
  authentication,
  authorization(["admin", "branch_manager"]),
];

// Create Order (Public/Customer or In-branch with apiAuth)
router.post("/", apiAuth, validationMiddle(createOrderSchema), createOrder);

// Get All Orders (Admin or Branch Manager)
router.get(
  "/",
  ...managerAccess,
  validationMiddle(getOrdersQuerySchema),
  getAllOrders,
);

// Get One Order by ID (Admin or Branch Manager)
router.get("/:id", ...managerAccess, validateOrderId, getOneOrder);

// Update Order Status (Admin or Branch Manager)
router.patch(
  "/:id/status",
  ...managerAccess,
  validationMiddle(updateOrderStatusSchema),
  updateStatus,
);
router.patch(
  "/:id",
  ...managerAccess,
  validationMiddle(updateOrderStatusSchema),
  updateStatus,
);

export default router;
