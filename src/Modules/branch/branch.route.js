import { Router } from "express";
import * as branch from "./branch.controller.js";
import { authorization } from "../../middleware/authorization.middle.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import { branchSchema } from "./branch.validation.js";
import { uuidParamSchema } from "../../utils/validationHelpers.js";

const router = Router();
const validateBranchId = validationMiddle(uuidParamSchema("id", "Branch ID"));

router.route("/")
.post(authentication,authorization(["admin"]),validationMiddle(branchSchema),branch.add)
.get(authentication,authorization(["admin"]),branch.getAll);

router.route("/:id")
.get(authentication,authorization(["admin"]),validateBranchId,branch.getOne)
.put(authentication,authorization(["admin"]),validateBranchId,validationMiddle(branchSchema),branch.update)
.patch(authentication,authorization(["admin"]),validateBranchId,branch.switchAccept)
.delete(authentication,authorization(["admin"]),validateBranchId,branch.remove);

export default router;
