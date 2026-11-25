import { Router } from "express";
import { authorization } from "../../middleware/authorization.middle.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import apiAuth from "../../middleware/apiAuth.middelware.js";
import productController from "./product.controller.js";
import productValidation from "./product.validation.js";
import { uploadMedia } from "../../services/uploadMedia.js";

const router = Router();
const managerAccess = [
  apiAuth,
  authentication,
  authorization(["admin", "branch_manager"]),
];

// Create Product (Manager only)
router.post(
  "/",
  ...managerAccess,
  uploadMedia().single("food_pic"),
  validationMiddle(productValidation.createProductSchema),
  productController.createProduct,
);

// Get All Products (includes Category and Sizes with prices) - Public with apiAuth
router.get("/", apiAuth, productController.getAllProducts);

// Get Products with Sizes - Public with apiAuth
router.get("/sizes", apiAuth, productController.getProductsWithSizes);

// Get Products By Category - Public with apiAuth
router.get(
  "/category/:categoryId",
  apiAuth,
  validationMiddle(productValidation.categoryIdSchema),
  productController.getProductsByCategory,
);

// Get Product Full Details (Product + Category + Sizes + Additions + Discounts) - Public with apiAuth
router.get(
  "/:id/details",
  apiAuth,
  validationMiddle(productValidation.IdSchema),
  productController.getProductFullDetails,
);

// Get Product Additions Only - Public with apiAuth
router.get(
  "/:id/additions",
  apiAuth,
  validationMiddle(productValidation.IdSchema),
  productController.getProductAdditions,
);

// Get Product By Id - Public with apiAuth
router.get(
  "/:id",
  apiAuth,
  validationMiddle(productValidation.IdSchema),
  productController.getProductById,
);

// Update Product (Manager only)
router.put(
  "/:id",
  ...managerAccess,
  uploadMedia().single("food_pic"),
  validationMiddle(productValidation.updateProductSchema),
  productController.updateProduct,
);

// Toggle Product Availability (Manager only)
router.patch(
  "/:id/toggle-status",
  ...managerAccess,
  validationMiddle(productValidation.IdSchema),
  productController.toggleProductStatus,
);

// Delete Product (Manager only)
router.delete(
  "/:id",
  ...managerAccess,
  validationMiddle(productValidation.IdSchema),
  productController.deleteProduct,
);

export default router;
