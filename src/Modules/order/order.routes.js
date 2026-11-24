import { Router } from "express";
import {
  createOrder,
  getAllOrders,
  getOneOrder,
  updateStatus,
} from "./order.controller.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { authorization } from "../../middleware/authorization.middle.js";

const router = Router();
const managerAccess = [
  authentication,
  authorization(["admin", "branch_manager"]),
];

// Create Order (Public/Customer or In-branch)
router.post("/", createOrder);

// Get All Orders (Admin or Branch Manager)
router.get("/", ...managerAccess, getAllOrders);

// Get One Order by ID (Admin or Branch Manager)
router.get("/:id", ...managerAccess, getOneOrder);

// Update Order Status (Admin or Branch Manager)
router.patch("/:id/status", ...managerAccess, updateStatus);
router.patch("/:id", ...managerAccess, updateStatus);

export default router;
