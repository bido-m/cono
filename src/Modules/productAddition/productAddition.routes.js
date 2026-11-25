import { Router } from "express";
import { authorization } from "../../middleware/authorization.middle.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import apiAuth from "../../middleware/apiAuth.middelware.js";
import productAdditionValidation from "./productAddition.validation.js";
import productAdditionController from "./productAddition.controller.js";

const managerAccess = [
  apiAuth,
  authentication,
  authorization(["admin", "branch_manager"]),
];

const router = Router();

// Create (Manager only)
router.post(
  "/",
  ...managerAccess,
  validationMiddle(productAdditionValidation.createProductAdditionSchema),
  productAdditionController.createProductAddition,
);

// Get All (with product & addition details) - Public with apiAuth
router.get(
  "/",
  apiAuth,
  productAdditionController.getAllProductAdditions,
);

// Get Additions By Product Id - Public with apiAuth
router.get(
  "/product/:productId",
  apiAuth,
  validationMiddle(productAdditionValidation.productIdSchema),
  productAdditionController.getAdditionsByProductId,
);

// Get By Id - Public with apiAuth
router.get(
  "/:id",
  apiAuth,
  validationMiddle(productAdditionValidation.IdSchema),
  productAdditionController.getProductAdditionById,
);

// Update (Manager only)
router.put(
  "/:id",
  ...managerAccess,
  validationMiddle(productAdditionValidation.updateProductAdditionSchema),
  productAdditionController.updateProductAddition,
);

// Delete (Manager only)
router.delete(
  "/:id",
  ...managerAccess,
  validationMiddle(productAdditionValidation.IdSchema),
  productAdditionController.deleteProductAddition,
);

export default router;
