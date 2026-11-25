import { Router } from "express";
import * as user from "./user.controller.js";
import { authorization } from "../../middleware/authorization.middle.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import { updateUserSchema, changeBranchSchema } from "./user.validation.js";

const router = Router();

router.get("/profile",authentication,authorization(["admin","branch_manager"]),user.profile);
router.get("/",authentication,authorization(["admin"]),user.getAll);
router.route("/:id")
.get(authentication,authorization(["admin"]),user.getOne)
.put(authentication,authorization(["admin","branch_manager"]),validationMiddle(updateUserSchema),user.update)
.delete(authentication,authorization(["admin"]),user.remove);
router.patch("/:id/change-branch",authentication,authorization(["admin"]),validationMiddle(changeBranchSchema),user.changeBranch);

export default router;