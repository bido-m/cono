import { userModel } from "../../DB/Models/user.model.js";
import { branchModel } from "../../DB/Models/branch.model.js";
import { AppError } from "../../utils/AppError.js";
import { parsePagination } from "../../utils/branchAccess.js";
import { successFetch, successUpdate, successDelete } from "../../services/success.response.js";

const profile = async (req,res,next) => {
    try {
        const data = await userModel.findByPk(req.user.id, {
            attributes: { exclude: ["password"] },
            include: [
                {
                model: branchModel,
                as: "branch",
                attributes: ["id", "name"],
                },
            ],
        });
        if (!data) throw new AppError(404, "User Not Found!");
        successFetch({res,data});
    } catch (error) {
        return next(error);
    }
}

const getAll = async (req,res,next) => {
    try {
        const { limit, offset } = parsePagination(req.query);
        const data = await userModel.findAndCountAll({
            attributes: { exclude: ["password"] },
            include: [
                {
                model: branchModel,
                as: "branch",
                attributes: ["id", "name"],
                },
            ],
            order: [["createdAt", "DESC"]],
            ...(limit !== undefined && { limit, offset }),
        });
        successFetch({res,data});
    } catch (error) {
        return next(error);
    }
}

const getOne = async (req,res,next) => {
    try {
        const { id } = req.params;
        const data = await userModel.findByPk(id, {
            attributes: { exclude: ["password"] },
            include: [
                {
                model: branchModel,
                as: "branch",
                attributes: ["id", "name"],
                },
            ],
        });
        if (!data) throw new AppError(404, "User Not Found!");
        successFetch({res,data});
    } catch (error) {
        return next(error);
    }
}

const changeBranch = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { branch_id } = req.body;
    const branch = await branchModel.findByPk(branch_id);
    if (!branch) throw new AppError(404, "Branch Not Found!");
    const user = await userModel.findByPk(id);
    if (!user) throw new AppError(404, "User Not Found!");
    user.branch_id = branch_id;
    await user.save();
    successUpdate({ res, data: { message: "Branch updated successfully" } });
  } catch (error) {
    return next(error);
  }
}


const update = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (req.user?.role === "branch_manager" && req.user.id !== id) {
      throw new AppError(403, "Branch managers can only update their own account!");
    }
    const { first_name, last_name, phone, email } = req.body;
    const user = await userModel.findByPk(id);
    if (!user) throw new AppError(404, "User Not Found!");
    if (email && email !== user.email) {
      const existEmail = await userModel.findOne({ where: { email } });
      if (existEmail) throw new AppError(409, "Email already in use!");
    }
    if (phone && phone !== user.phone) {
      const existPhone = await userModel.findOne({ where: { phone } });
      if (existPhone) throw new AppError(409, "Phone already in use!");
    }
    user.set({
      ...(first_name !== undefined && { first_name }),
      ...(last_name !== undefined && { last_name }),
      ...(phone !== undefined && { phone }),
      ...(email !== undefined && { email }),
    });
    if (!user.changed()) {
      throw new AppError(400, "No changes detected. Data is identical!");
    }
    await user.save();
    const { password, ...updatedData } = user.toJSON();
    successUpdate({ res, data: updatedData });
  } catch (error) {
    return next(error);
  }
}

const remove = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (req.user && req.user.id === id) {
      throw new AppError(400, "You cannot delete your own account!");
    }
    const deletedCount = await userModel.destroy({ where: { id } });
    if (!deletedCount) throw new AppError(404, "User Not Found!");
    successDelete({ res });
  } catch (error) {
    return next(error);
  }
}

export{ profile, getAll, getOne, changeBranch, update, remove };