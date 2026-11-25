import { Router } from "express";
import * as branch from "./branch.controller.js";
import { authorization } from "../../middleware/authorization.middle.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import { branchSchema } from "./branch.validation.js";

const router = Router();

router.route("/")
.post(authentication,authorization(["admin"]),validationMiddle(branchSchema),branch.add)
.get(authentication,authorization(["admin"]),branch.getAll);

router.route("/:id")
.get(authentication,authorization(["admin"]),branch.getOne)
.put(authentication,authorization(["admin"]),validationMiddle(branchSchema),branch.update)
.patch(authentication,authorization(["admin"]),branch.switchAccept)
.delete(authentication,authorization(["admin"]),branch.remove);

export default router;