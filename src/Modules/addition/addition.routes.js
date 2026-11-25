import { Router } from "express";
import additionController from "./addition.controller.js";
import { authorization } from "../../middleware/authorization.middle.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import apiAuth from "../../middleware/apiAuth.middelware.js";
import additionSchema from "./addition.validation.js";

const router = Router();

const managerAccess = [
  apiAuth,
  authentication,
  authorization(["admin", "branch_manager"]),
];

// Create (Manager only)
router.post(
  "/",
  ...managerAccess,
  validationMiddle(additionSchema.createAdditionSchema),
  additionController.createAddition,
);

// Get All - Public with apiAuth
router.get("/", apiAuth, additionController.getAllAdditions);

// Get Addition with Products - Public with apiAuth
router.get(
  "/:id/products",
  apiAuth,
  validationMiddle(additionSchema.IdSchema),
  additionController.getAdditionWithProducts,
);

// Get By ID - Public with apiAuth
router.get(
  "/:id",
  apiAuth,
  validationMiddle(additionSchema.IdSchema),
  additionController.getAdditionById,
);

// Update (Manager only)
router.put(
  "/:id",
  ...managerAccess,
  validationMiddle(additionSchema.updateAdditionSchema),
  additionController.updateAddition,
);

// Toggle Addition Availability (Manager only)
router.patch(
  "/:id/toggle-status",
  ...managerAccess,
  validationMiddle(additionSchema.IdSchema),
  additionController.toggleAdditionStatus,
);

// Delete (Manager only)
router.delete(
  "/:id",
  ...managerAccess,
  validationMiddle(additionSchema.IdSchema),
  additionController.deleteAddition,
);

export default router;
