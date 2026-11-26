import { Router } from "express";
import categoryController from "./category.controller.js";
import { authorization } from "../../middleware/authorization.middle.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import apiAuth from "../../middleware/apiAuth.middelware.js";
import categoryValidation from "./category.validation.js";

const router = Router();
const managerAccess = [
  apiAuth,
  authentication,
  authorization(["admin", "branch_manager"]),
];

// Create Category (Manager only)
router.post(
  "/",
  ...managerAccess,
  validationMiddle(categoryValidation.createCategorySchema),
  categoryController.createCategory,
);

// Get All Categories (with branch details) - Public with apiAuth
router.get(
  "/",
  apiAuth,
  categoryController.getAllCategories,
);

// Get Full Menu (Categories + Products + Sizes & Prices) - Public with apiAuth (optional ?branchId=...)
router.get(
  "/menu",
  apiAuth,
  validationMiddle(categoryValidation.fullMenuSchema),
  categoryController.getFullMenu,
);

// Get Category With Its Products - Public with apiAuth
router.get(
  "/:id/products",
  apiAuth,
  validationMiddle(categoryValidation.getOrDeleteCategorySchema),
  categoryController.getCategoryWithProducts,
);

// Get Category by Id - Public with apiAuth
router.get(
  "/:id",
  apiAuth,
  validationMiddle(categoryValidation.getOrDeleteCategorySchema),
  categoryController.getCategoryById,
);

// Update Category (Manager only)
router.put(
  "/:id",
  ...managerAccess,
  validationMiddle(categoryValidation.updateCategorySchema),
  categoryController.updateCategory,
);

// Delete Category (Manager only)
router.delete(
  "/:id",
  ...managerAccess,
  validationMiddle(categoryValidation.getOrDeleteCategorySchema),
  categoryController.deleteCategory,
);

export default router;
