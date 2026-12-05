import { Router } from "express";
import {
  adminChat,
  customerChat,
  getConfig,
  getConversationMessages,
  listConversations,
  markConversationRead,
  sendModeratorReply,
  toggleConversationAi,
  toggleGlobalTrigger,
  upsertConfig,
} from "./ai.controller.js";
import {
  chatSchema,
  conversationIdSchema,
  conversationListQuerySchema,
  moderatorReplySchema,
  toggleConversationSchema,
  toggleGlobalSchema,
  upsertConfigSchema,
} from "./ai.validation.js";
import apiAuth from "../../middleware/apiAuth.middelware.js";
import { authentication } from "../../middleware/authentication.middle.js";
import { authorization } from "../../middleware/authorization.middle.js";
import { validationMiddle } from "../../middleware/validation.middle.js";
import { uploadAiMedia } from "../../services/uploadMedia.js";

const router = Router();
const adminOnly = [apiAuth, authentication, authorization(["admin"])];
const staffAccess = [
  apiAuth,
  authentication,
  authorization(["admin", "branch_manager"]),
];

// Customer AI Chat (Public + Basic Auth, supports text + audio/image upload via `media`)
router.post(
  "/chat",
  apiAuth,
  uploadAiMedia().single("media"),
  validationMiddle(chatSchema),
  customerChat,
);

// Staff AI Moderator Assistant (Basic Auth + Staff JWT Token `x`)
router.post(
  "/admin/chat",
  ...staffAccess,
  uploadAiMedia().single("media"),
  validationMiddle(chatSchema),
  adminChat,
);

// Dynamic Business Config & Global/Channel Triggers (Admin only)
router.get("/config", ...adminOnly, getConfig);
router.put(
  "/config",
  ...adminOnly,
  validationMiddle(upsertConfigSchema),
  upsertConfig,
);
router.patch(
  "/toggle",
  ...adminOnly,
  validationMiddle(toggleGlobalSchema),
  toggleGlobalTrigger,
);

// Conversations & Per-Conversation Human Handover Triggers (Admin or Branch Manager)
router.get(
  "/conversations",
  ...staffAccess,
  validationMiddle(conversationListQuerySchema),
  listConversations,
);
router.get(
  "/conversations/:id/messages",
  ...staffAccess,
  validationMiddle(conversationIdSchema),
  getConversationMessages,
);
router.patch(
  "/conversations/:id/toggle",
  ...staffAccess,
  validationMiddle(toggleConversationSchema),
  toggleConversationAi,
);
router.patch(
  "/conversations/:id/read",
  ...staffAccess,
  validationMiddle(conversationIdSchema),
  markConversationRead,
);
router.post(
  "/conversations/:id/reply",
  ...staffAccess,
  validationMiddle(moderatorReplySchema),
  sendModeratorReply,
);

export default router;
