import { additionModel } from "../../DB/Models/addition.model.js";
import { productModel } from "../../DB/Models/product.model.js";
import { productAdditionModel } from "../../DB/Models/productAddition.model.js";
import { AppError } from "../../utils/AppError.js";
import { parsePagination } from "../../utils/branchAccess.js";
import { Op } from "sequelize";

const createAddition = async (data = {}) => {
  const { name, is_available = true } = data;

  const existingAddition = await additionModel.findOne({ where: { name } });
  if (existingAddition) {
    throw new AppError(409, "الإضافة التي أدخلتها موجودة مسبقاً");
  }

  return await additionModel.create({ name, is_available });
};

const getAllAdditions = async (query = {}) => {
  const { limit, offset } = parsePagination(query);
  return await additionModel.findAll({
    order: [["id", "ASC"]],
    ...(limit !== undefined && { limit, offset }),
  });
};

const getAdditionById = async (id) => {
  const addition = await additionModel.findByPk(id);
  if (!addition) {
    throw new AppError(404, "هذه الإضافة غير موجودة أو محذوفة مسبقاً");
  }
  return addition;
};

const getAdditionWithProducts = async (id) => {
  const addition = await additionModel.findByPk(id, {
    include: [
      {
        model: productModel,
        as: "products",
        attributes: ["id", "product_name", "image_url"],
        through: { attributes: ["id", "price"] },
      },
    ],
  });
  if (!addition) {
    throw new AppError(404, "هذه الإضافة غير موجودة أو محذوفة مسبقاً");
  }
  return addition;
};

const updateAddition = async (id, data = {}) => {
  const { name, is_available } = data;

  const addition = await additionModel.findByPk(id);
  if (!addition) {
    throw new AppError(404, "الإضافة المراد تعديلها غير موجودة");
  }

  addition.set({
    ...(name !== undefined && { name }),
    ...(is_available !== undefined && { is_available }),
  });

  if (!addition.changed()) {
    return addition;
  }

  if (addition.changed("name")) {
    const checkExistingName = await additionModel.findOne({
      where: {
        name,
        id: { [Op.ne]: id },
      },
    });
    if (checkExistingName) {
      throw new AppError(409, "هذا الاسم مستخدم مسبقاً في إضافة أخرى");
    }
  }

  await addition.save();
  return addition;
};

const toggleAdditionStatus = async (id) => {
  const addition = await additionModel.findByPk(id);
  if (!addition) {
    throw new AppError(404, "الإضافة غير موجودة أو محذوفة مسبقاً");
  }
  addition.is_available = !addition.is_available;
  await addition.save();
  return addition;
};

const deleteAddition = async (id) => {
  const addition = await additionModel.findByPk(id);
  if (!addition) {
    throw new AppError(404, "الإضافة المراد حذفها غير موجودة بالفعل");
  }

  const isUsed = await productAdditionModel.findOne({
    where: { addition_id: id },
  });
  if (isUsed) {
    throw new AppError(
      400,
      "لا يمكن حذف هذه الإضافة لأنها مرتبطة بمنتج بالفعل، يجب حذف الرابط أولاً",
    );
  }

  await addition.destroy();
  return true;
};

export default {
  createAddition,
  getAllAdditions,
  getAdditionById,
  getAdditionWithProducts,
  updateAddition,
  toggleAdditionStatus,
  deleteAddition,
};
