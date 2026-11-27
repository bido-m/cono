import { Router } from "express";
import * as branch from "./branch.controller.js";
import { authorization } from "../../middleware/authorization.middle.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import { branchSchema } from "./branch.validation.js";
import { uuidParamSchema } from "../../utils/validationHelpers.js";
import { apiAuth } from "../../middleware/apiAuth.middelware.js";

const router = Router();
const validateBranchId = validationMiddle(uuidParamSchema("id", "Branch ID"));

router.route("/")
.post(apiAuth,authentication,authorization(["admin"]),validationMiddle(branchSchema),branch.add)
.get(apiAuth,authentication,authorization(["admin"]),branch.getAll);

router.route("/:id")
.get(apiAuth,authentication,authorization(["admin"]),validateBranchId,branch.getOne)
.put(apiAuth,authentication,authorization(["admin"]),validateBranchId,validationMiddle(branchSchema),branch.update)
.patch(apiAuth,authentication,authorization(["admin"]),validateBranchId,branch.switchAccept)
.delete(apiAuth,authentication,authorization(["admin"]),validateBranchId,branch.remove);

export default router;
