import { Router } from "express";
import { authorization } from "../../middleware/authorization.middle.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import apiAuth from "../../middleware/apiAuth.middelware.js";
import productSizeValidation from "./productSize.validation.js";
import productSizeController from "./productSize.controller.js";

const managerAccess = [
  apiAuth,
  authentication,
  authorization(["admin", "branch_manager"]),
];

const router = Router();

// Create Product Size (Manager only)
router.post(
  "/",
  ...managerAccess,
  validationMiddle(productSizeValidation.createProductSizeSchema),
  productSizeController.createProductSize,
);

// Get All Product Sizes (with product & size details) - Public with apiAuth
router.get("/", apiAuth, productSizeController.getAllProductSizes);

// Get Sizes By Product Id - Public with apiAuth
router.get(
  "/product/:productId",
  apiAuth,
  validationMiddle(productSizeValidation.productIdSchema),
  productSizeController.getSizesByProductId,
);

// Get By Id - Public with apiAuth
router.get(
  "/:id",
  apiAuth,
  validationMiddle(productSizeValidation.IdSchema),
  productSizeController.getProductSizeById,
);

// Update (Manager only)
router.put(
  "/:id",
  ...managerAccess,
  validationMiddle(productSizeValidation.updateProductSizeSchema),
  productSizeController.updateProductSize,
);

// Delete (Manager only)
router.delete(
  "/:id",
  ...managerAccess,
  validationMiddle(productSizeValidation.IdSchema),
  productSizeController.deleteProductSize,
);

export default router;
