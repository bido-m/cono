import { Router } from "express";
import * as deliveryZone from "./deliveryZone.controller.js";
import { authorization } from "../../middleware/authorization.middle.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import { deliveryZoneSchema, updateDeliverySchema } from "./deliveryZone.validation.js";
import { uuidParamSchema } from "../../utils/validationHelpers.js";

const router = Router();
const validateZoneId = validationMiddle(uuidParamSchema("id", "Delivery Zone ID"));

router.route("/")
.post(authentication,authorization(["admin","branch_manager"]),validationMiddle(deliveryZoneSchema),deliveryZone.add)
.get(authentication,authorization(["admin","branch_manager"]),deliveryZone.getAll);

router.route("/:id")
.get(authentication,authorization(["admin","branch_manager"]),validateZoneId,deliveryZone.getOne)
.put(authentication,authorization(["admin","branch_manager"]),validateZoneId,validationMiddle(updateDeliverySchema),deliveryZone.update)
.patch(authentication,authorization(["admin","branch_manager"]),validateZoneId,deliveryZone.switchAvailable)
.delete(authentication,authorization(["admin","branch_manager"]),validateZoneId,deliveryZone.remove);

export default router;
