import { Router } from "express";
import { authorization } from "../../middleware/authorization.middle.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import apiAuth from "../../middleware/apiAuth.middelware.js";
import sizeValidation from "./size.validation.js";
import sizeController from "./size.controller.js";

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
  validationMiddle(sizeValidation.createSizeSchema),
  sizeController.creatSize,
);

// Get All - Public with apiAuth
router.get("/", apiAuth, sizeController.getAllSizes);

// Get Size with Products - Public with apiAuth
router.get(
  "/:id/products",
  apiAuth,
  validationMiddle(sizeValidation.IdSchema),
  sizeController.getSizeWithProducts,
);

// Get By Id - Public with apiAuth
router.get(
  "/:id",
  apiAuth,
  validationMiddle(sizeValidation.IdSchema),
  sizeController.getSizeById,
);

// Update (Manager only)
router.put(
  "/:id",
  ...managerAccess,
  validationMiddle(sizeValidation.updateSizeSchema),
  sizeController.updateSize,
);

// Toggle Size Availability (Manager only)
router.patch(
  "/:id/toggle-status",
  ...managerAccess,
  validationMiddle(sizeValidation.IdSchema),
  sizeController.toggleSizeStatus,
);

// Delete (Manager only)
router.delete(
  "/:id",
  ...managerAccess,
  validationMiddle(sizeValidation.IdSchema),
  sizeController.deleteSize,
);

export default router;
