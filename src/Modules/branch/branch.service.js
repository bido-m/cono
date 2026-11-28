import { Op } from "sequelize";
import { branchModel } from "../../DB/Models/branch.model.js";
import { userModel } from "../../DB/Models/user.model.js";
import { categoryModel } from "../../DB/Models/category.model.js";
import { deliveryZoneModel } from "../../DB/Models/deliveryZone.model.js";
import { orderModel } from "../../DB/Models/order.model.js";
import { AppError } from "../../utils/AppError.js";

export const addService = async (branchData) => {
  const { name, phone, address, map_url } = branchData;
  const existBranch = await branchModel.findOne({ where: { name } });
  if (existBranch) {
    throw new AppError(409, "Branch already exist!");
  }
  const data = await branchModel.create({ name, phone, address, map_url });
  return data;
};

export const getOneService = async (id) => {
  const data = await branchModel.findByPk(id);
  if (!data) {
    throw new AppError(404, "Branch Not Found");
  }
  return data;
};

export const updateService = async ({ id, branchData }) => {
  const existBranch = await branchModel.findByPk(id);
  if (!existBranch) {
    throw new AppError(404, "Branch Not Found!");
  }

  existBranch.set(branchData);
  if (!existBranch.changed()) {
    throw new AppError(400, "No changes detected. Data is identical!");
  }

  if (existBranch.changed("name")) {
    const duplicate = await branchModel.findOne({
      where: { name: existBranch.name, id: { [Op.ne]: id } },
    });
    if (duplicate) {
      throw new AppError(409, "Branch name already exist!");
    }
  }

  await existBranch.save();
  return existBranch;
};

export const removeService = async (id) => {
  const branch = await branchModel.findByPk(id);
  if (!branch) {
    throw new AppError(404, "Branch Not Found");
  }

  const [usersCount, categoriesCount, zonesCount, ordersCount] =
    await Promise.all([
      userModel.count({ where: { branch_id: id } }),
      categoryModel.count({ where: { branch_id: id } }),
      deliveryZoneModel.count({ where: { branch_id: id } }),
      orderModel.count({ where: { branch_id: id } }),
    ]);

  if (usersCount > 0 || categoriesCount > 0 || zonesCount > 0 || ordersCount > 0) {
    throw new AppError(
      400,
      "Cannot delete branch because it has linked users, categories, delivery zones, or orders",
    );
  }

  await branch.destroy();
  return true;
};

export const switchAcceptService = async (id) => {
  const branch = await branchModel.findByPk(id);
  if (!branch) {
    throw new AppError(404, "Branch Not Found");
  }
  branch.accept_order = !branch.accept_order;
  await branch.save();
  return { accept_order: branch.accept_order };
};
