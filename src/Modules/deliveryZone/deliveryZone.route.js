import { Router } from "express";
import * as deliveryZone from "./deliveryZone.controller.js";
import { authorization } from "../../middleware/authorization.middle.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import { deliveryZoneSchema, updateDeliverySchema } from "./deliveryZone.validation.js";

const router = Router();

router.route("/")
.post(authentication,authorization(["admin","branch_manager"]),validationMiddle(deliveryZoneSchema),deliveryZone.add)
.get(authentication,authorization(["admin","branch_manager"]),deliveryZone.getAll);

router.route("/:id")
.get(authentication,authorization(["admin","branch_manager"]),deliveryZone.getOne)
.put(authentication,authorization(["admin","branch_manager"]),validationMiddle(updateDeliverySchema),deliveryZone.update)
.patch(authentication,authorization(["admin","branch_manager"]),deliveryZone.switchAvailable)
.delete(authentication,authorization(["admin","branch_manager"]),deliveryZone.remove);

export default router;