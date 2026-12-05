import { Router } from "express";
import {
  listChannelConnections,
  toggleChannelConnection,
  upsertChannelConnection,
} from "./channel.controller.js";
import {
  toggleChannelSchema,
  upsertChannelSchema,
} from "./channel.validation.js";
import apiAuth from "../../middleware/apiAuth.middelware.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { authorization } from "../../middleware/authorization.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";

const router = Router();
const adminOnly = [apiAuth, authentication, authorization(["admin"])];

router.get("/", ...adminOnly, listChannelConnections);
router.put(
  "/",
  ...adminOnly,
  validationMiddle(upsertChannelSchema),
  upsertChannelConnection,
);
router.post(
  "/",
  ...adminOnly,
  validationMiddle(upsertChannelSchema),
  upsertChannelConnection,
);
router.patch(
  "/:id/toggle",
  ...adminOnly,
  validationMiddle(toggleChannelSchema),
  toggleChannelConnection,
);

export default router;
