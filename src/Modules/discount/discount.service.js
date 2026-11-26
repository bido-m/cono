import { productModel } from "../../DB/Models/product.model.js";
import { categoryModel } from "../../DB/Models/category.model.js";
import { discountModel } from "../../DB/Models/discount.model.js";
import { orderDetailsModel } from "../../DB/Models/orderDetails.model.js";
import { AppError } from "../../utils/AppError.js";
import { Op } from "sequelize";

const createDiscount = async (data = {}) => {
  const {
    name,
    category_id,
    product_id = null,
    type,
    value,
    starts_at,
    ends_at,
    is_active = true,
  } = data;

  const existCategory = await categoryModel.findByPk(category_id);
  if (!existCategory) {
    throw new AppError(404, "الصنف غير موجود");
  }

  if (product_id) {
    const existProduct = await productModel.findOne({
      where: { id: product_id, category_id },
      attributes: ["id"],
    });
    if (!existProduct) {
      throw new AppError(404, "المنتج غير موجود أو غير تابع للصنف المختار");
    }
  }

  const duplicateDiscount = await discountModel.findOne({
    where: {
      name,
      category_id,
      product_id: product_id || null,
    },
  });

  if (duplicateDiscount) {
    const errorMsg = product_id
      ? "هذا التخفيض موجود مسبقاً لهذا المنتج"
      : "هذا التخفيض موجود مسبقاً على مستوى هذا الصنف";
    throw new AppError(409, errorMsg);
  }

  return await discountModel.create({
    name,
    category_id,
    product_id: product_id || null,
    type,
    value,
    starts_at,
    ends_at,
    is_active,
  });
};

const getAllDiscounts = async () => {
  return await discountModel.findAll({
    include: [
      {
        model: categoryModel,
        as: "category",
        attributes: ["id", "name"],
      },
      {
        model: productModel,
        as: "product",
        attributes: ["id", "product_name"],
        required: false,
      },
    ],
    order: [["id", "ASC"]],
  });
};

const getDiscountById = async (id) => {
  const discount = await discountModel.findByPk(id, {
    include: [
      {
        model: categoryModel,
        as: "category",
        attributes: ["id", "name"],
      },
      {
        model: productModel,
        as: "product",
        attributes: ["id", "product_name"],
        required: false,
      },
    ],
  });
  if (!discount) {
    throw new AppError(404, "التخفيض المطلوب غير موجود او تم مسحه مسبقاً");
  }
  return discount;
};

const getActiveDiscounts = async () => {
  const now = new Date();
  return await discountModel.findAll({
    where: {
      is_active: true,
      [Op.and]: [
        {
          [Op.or]: [
            { starts_at: null },
            { starts_at: { [Op.lte]: now } },
          ],
        },
        {
          [Op.or]: [
            { ends_at: null },
            { ends_at: { [Op.gte]: now } },
          ],
        },
      ],
    },
    include: [
      {
        model: categoryModel,
        as: "category",
        attributes: ["id", "name"],
      },
      {
        model: productModel,
        as: "product",
        attributes: ["id", "product_name"],
        required: false,
      },
    ],
    order: [["id", "ASC"]],
  });
};

const updateDiscount = async (id, data = {}) => {
  const {
    name,
    category_id,
    product_id,
    type,
    value,
    starts_at,
    ends_at,
    is_active,
  } = data;

  const discount = await discountModel.findByPk(id);
  if (!discount) {
    throw new AppError(404, "التخفيض المطلوب غير موجود أو تم مسحه مسبقاً");
  }

  discount.set({
    ...(name !== undefined && { name }),
    ...(category_id !== undefined && { category_id }),
    ...(product_id !== undefined && { product_id: product_id || null }),
    ...(type !== undefined && { type }),
    ...(value !== undefined && { value }),
    ...(starts_at !== undefined && { starts_at }),
    ...(ends_at !== undefined && { ends_at }),
    ...(is_active !== undefined && { is_active }),
  });

  if (!discount.changed()) {
    return discount;
  }

  if (discount.changed("category_id")) {
    const existCategory = await categoryModel.findByPk(discount.category_id);
    if (!existCategory) {
      throw new AppError(404, "الصنف غير موجود");
    }
  }

  if (discount.changed("product_id") && discount.product_id) {
    const effectiveCategoryId = discount.category_id;
    const existProduct = await productModel.findOne({
      where: { id: discount.product_id, category_id: effectiveCategoryId },
      attributes: ["id"],
    });
    if (!existProduct) {
      throw new AppError(404, "المنتج غير موجود أو غير تابع للصنف المختار");
    }
  }

  const isIdentityChanged =
    discount.changed("name") ||
    discount.changed("category_id") ||
    discount.changed("product_id");

  if (isIdentityChanged) {
    const duplicateDiscount = await discountModel.findOne({
      where: {
        name: discount.name,
        category_id: discount.category_id,
        product_id: discount.product_id || null,
        id: { [Op.ne]: id },
      },
    });

    if (duplicateDiscount) {
      const errorMsg = discount.product_id
        ? "هذا التخفيض موجود مسبقاً لهذا المنتج"
        : "هذا التخفيض موجود مسبقاً على مستوى هذا الصنف";
      throw new AppError(409, errorMsg);
    }
  }

  await discount.save();
  return discount;
};

const toggleDiscountStatus = async (id) => {
  const discount = await discountModel.findByPk(id);
  if (!discount) {
    throw new AppError(404, "التخفيض المطلوب غير موجود أو تم مسحه مسبقاً");
  }
  discount.is_active = !discount.is_active;
  await discount.save();
  return discount;
};

const deleteDiscount = async (id) => {
  const discount = await discountModel.findByPk(id);
  if (!discount) {
    throw new AppError(404, "التخفيض المطلوب غير موجود أو تم مسحه مسبقاً");
  }

  const isUsedInOrders = await orderDetailsModel.count({
    where: { discount_id: id },
  });

  if (isUsedInOrders > 0) {
    throw new AppError(
      400,
      "لا يمكن حذف هذا التخفيض لأنه مسجل في أوردرات سابقة، يمكنك إلغاء تفعيله (is_active: false) بدلاً من حذفه",
    );
  }

  await discount.destroy();
  return true;
};

export default {
  createDiscount,
  getAllDiscounts,
  getDiscountById,
  getActiveDiscounts,
  updateDiscount,
  toggleDiscountStatus,
  deleteDiscount,
};
