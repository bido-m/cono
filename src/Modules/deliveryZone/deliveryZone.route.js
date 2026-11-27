import { Router } from "express";
import * as deliveryZone from "./deliveryZone.controller.js";
import { authorization } from "../../middleware/authorization.middle.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import { deliveryZoneSchema, updateDeliverySchema } from "./deliveryZone.validation.js";
import { uuidParamSchema } from "../../utils/validationHelpers.js";
import { apiAuth } from "../../middleware/apiAuth.middelware.js";

const router = Router();
const validateZoneId = validationMiddle(uuidParamSchema("id", "Delivery Zone ID"));

router.route("/")
.post(apiAuth,authentication,authorization(["admin","branch_manager"]),validationMiddle(deliveryZoneSchema),deliveryZone.add)
.get(apiAuth,authentication,authorization(["admin","branch_manager"]),deliveryZone.getAll);

router.route("/:id")
.get(apiAuth,authentication,authorization(["admin","branch_manager"]),validateZoneId,deliveryZone.getOne)
.put(apiAuth,authentication,authorization(["admin","branch_manager"]),validateZoneId,validationMiddle(updateDeliverySchema),deliveryZone.update)
.patch(apiAuth,authentication,authorization(["admin","branch_manager"]),validateZoneId,deliveryZone.switchAvailable)
.delete(apiAuth,authentication,authorization(["admin","branch_manager"]),validateZoneId,deliveryZone.remove);

export default router;
