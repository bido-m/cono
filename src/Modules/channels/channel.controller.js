import {
  listChannelConnectionsService,
  toggleChannelConnectionService,
  upsertChannelConnectionService,
} from "./channel.service.js";
import {
  successFetch,
  successUpdate,
} from "../../services/success.response.js";

export const listChannelConnections = async (_req, res, next) => {
  try {
    const data = await listChannelConnectionsService();
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

export const upsertChannelConnection = async (req, res, next) => {
  try {
    const data = await upsertChannelConnectionService(req.body);
    successUpdate({ res, data });
  } catch (error) {
    next(error);
  }
};

export const toggleChannelConnection = async (req, res, next) => {
  try {
    const data = await toggleChannelConnectionService(
      req.params.id,
      req.body.is_active,
    );
    successUpdate({ res, data });
  } catch (error) {
    next(error);
  }
};
