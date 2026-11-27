import { Router } from "express";
import * as auth from "./auth.controller.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import { registerSchema, loginSchema } from "./auth.validation.js";
import { apiAuth } from "../../middleware/apiAuth.middelware.js";

const router = Router();

router.post("/register",apiAuth, validationMiddle(registerSchema), auth.register);
router.post("/login",apiAuth, validationMiddle(loginSchema), auth.login);

export default router;