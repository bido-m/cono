import { Router } from "express";
import {
  handleMetaWebhook,
  verifyMetaWebhook,
} from "./meta.webhook.controller.js";

const router = Router();

router.route("/meta").get(verifyMetaWebhook).post(handleMetaWebhook);

export default router;
