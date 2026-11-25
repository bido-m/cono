import { Router } from "express";
import { authorization } from "../../middleware/authorization.middle.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import apiAuth from "../../middleware/apiAuth.middelware.js";
import discountValidation from "./discount.validation.js";
import discountController from "./discount.controller.js";

const router = Router();
const managerAccess = [
  apiAuth,
  authentication,
  authorization(["admin", "branch_manager"]),
];

// Create Discount (Manager only)
router.post(
  "/",
  ...managerAccess,
  validationMiddle(discountValidation.createDiscountSchema),
  discountController.createDiscount,
);

// Get All Discounts (with category and product details) - Manager only
router.get("/", ...managerAccess, discountController.getAllDiscounts);

// Get Active Discounts - Public with apiAuth
router.get("/active", apiAuth, discountController.getActiveDiscounts);

// Get By ID Discount - Manager only
router.get(
  "/:id",
  ...managerAccess,
  validationMiddle(discountValidation.IdSchema),
  discountController.getDiscountById,
);

// Update Discount (Manager only)
router.put(
  "/:id",
  ...managerAccess,
  validationMiddle(discountValidation.updateDiscountSchema),
  discountController.updateDiscount,
);

// Toggle Discount Status (Manager only)
router.patch(
  "/:id/toggle-status",
  ...managerAccess,
  validationMiddle(discountValidation.IdSchema),
  discountController.toggleDiscountStatus,
);

// Delete Discount (Manager only)
router.delete(
  "/:id",
  ...managerAccess,
  validationMiddle(discountValidation.IdSchema),
  discountController.deleteDiscount,
);

export default router;
