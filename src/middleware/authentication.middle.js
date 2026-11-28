import jwt from "jsonwebtoken";
import { userModel } from "../DB/Models/user.model.js";
import config from "../utils/config.js";
import { AppError } from "../utils/AppError.js";

export const authentication = async (req, res, next) => {
  try {
    const { x } = req.headers;
    if (!x) {
      return next(new AppError(401, "Authentication token is required"));
    }

    const { id } = jwt.verify(x, config.JWT_SECRET);
    const user = await userModel.findByPk(id);
    if (!user) {
      return res.status(404).json({ message: "user not found" });
    }
    if (!user.is_active) {
      return next(new AppError(403, "User account is deactivated"));
    }

    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
};
