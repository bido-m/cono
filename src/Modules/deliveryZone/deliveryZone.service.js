import { Op } from "sequelize";
import { branchModel } from "../../DB/Models/branch.model.js";
import { deliveryZoneModel } from "../../DB/Models/deliveryZone.model.js";
import { orderModel } from "../../DB/Models/order.model.js";
import { AppError } from "../../utils/AppError.js";
import { assertBranchAccess } from "../../utils/branchAccess.js";

export const addService = async (deliveryZoneData, user) => {
  const { branch_id, name, price, delivery_time } = deliveryZoneData;
  assertBranchAccess(user, branch_id);

  const existBranch = await branchModel.findByPk(branch_id);
  if (!existBranch) {
    throw new AppError(404, "Branch Not Found!");
  }
  const existDeliveryZone = await deliveryZoneModel.findOne({
    where: { branch_id, name },
  });
  if (existDeliveryZone) {
    throw new AppError(409, "Delivery zone exist!");
  }
  const data = await deliveryZoneModel.create({
    branch_id,
    name,
    price,
    delivery_time,
  });
  return data;
};

export const getOneService = async (id, user) => {
  const data = await deliveryZoneModel.findByPk(id, {
    include: [
      {
        model: branchModel,
        as: "branch",
        attributes: ["name"],
      },
    ],
  });
  if (!data) {
    throw new AppError(404, "Delivery zone Not Found");
  }
  assertBranchAccess(user, data.branch_id);
  return data;
};

export const updateService = async ({ id, deliveryZoneData, user }) => {
  const { name, price } = deliveryZoneData;
  const zone = await deliveryZoneModel.findByPk(id);
  if (!zone) {
    throw new AppError(404, "Delivery zone Not Found!");
  }
  assertBranchAccess(user, zone.branch_id);

  if (name && name !== zone.name) {
    const isExist = await deliveryZoneModel.findOne({
      where: { branch_id: zone.branch_id, name, id: { [Op.ne]: id } },
    });
    if (isExist) throw new AppError(409, "Delivery zone already exists!");
  }
  if (price !== undefined) {
    deliveryZoneData.price = Number(price).toFixed(2);
  }
  zone.set(deliveryZoneData);
  if (!zone.changed()) {
    throw new AppError(400, "No changes detected. Data is identical!");
  }
  await zone.save();
  return zone;
};

export const removeService = async (id, user) => {
  const zone = await deliveryZoneModel.findByPk(id);
  if (!zone) {
    throw new AppError(404, "Delivery zone Not Found");
  }
  assertBranchAccess(user, zone.branch_id);

  const usedInOrders = await orderModel.count({
    where: { delivery_zone_id: id },
  });
  if (usedInOrders > 0) {
    throw new AppError(
      400,
      "Cannot delete delivery zone because it is referenced by existing orders",
    );
  }

  await zone.destroy();
  return true;
};

export const switchAvailableService = async (id, user) => {
  const deliveryZone = await deliveryZoneModel.findByPk(id);
  if (!deliveryZone) {
    throw new AppError(404, "Delivery zone Not Found");
  }
  assertBranchAccess(user, deliveryZone.branch_id);

  deliveryZone.is_available = !deliveryZone.is_available;
  await deliveryZone.save();
  return { is_available: deliveryZone.is_available };
};
