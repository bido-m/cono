import { productModel } from "../../DB/Models/product.model.js";
import { categoryModel } from "../../DB/Models/category.model.js";
import { discountModel } from "../../DB/Models/discount.model.js";
import { orderDetailsModel } from "../../DB/Models/orderDetails.model.js";
import { AppError } from "../../utils/AppError.js";
import { assertBranchAccess, parsePagination } from "../../utils/branchAccess.js";
import { buildActiveDiscountWhere } from "../../utils/discountHelpers.js";
import { Op } from "sequelize";

const createDiscount = async (data = {}, user) => {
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
  assertBranchAccess(user, existCategory.branch_id);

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

const getAllDiscounts = async (user, query = {}) => {
  const { limit, offset } = parsePagination(query);
  const categoryInclude = {
    model: categoryModel,
    as: "category",
    attributes: ["id", "name", "branch_id"],
    ...(user?.role === "branch_manager" && {
      where: { branch_id: user.branch_id },
      required: true,
    }),
  };

  return await discountModel.findAll({
    include: [
      categoryInclude,
      {
        model: productModel,
        as: "product",
        attributes: ["id", "product_name"],
        required: false,
      },
    ],
    order: [["id", "ASC"]],
    ...(limit !== undefined && { limit, offset }),
  });
};

const getDiscountById = async (id, user) => {
  const discount = await discountModel.findByPk(id, {
    include: [
      {
        model: categoryModel,
        as: "category",
        attributes: ["id", "name", "branch_id"],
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
  assertBranchAccess(user, discount.category?.branch_id);
  return discount;
};

const getActiveDiscounts = async (query = {}) => {
  const { limit, offset } = parsePagination(query);
  return await discountModel.findAll({
    where: buildActiveDiscountWhere(),
    include: [
      {
        model: categoryModel,
        as: "category",
        attributes: ["id", "name", "branch_id"],
      },
      {
        model: productModel,
        as: "product",
        attributes: ["id", "product_name"],
        required: false,
      },
    ],
    order: [["id", "ASC"]],
    ...(limit !== undefined && { limit, offset }),
  });
};

const updateDiscount = async (id, data = {}, user) => {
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

  const discount = await discountModel.findByPk(id, {
    include: [{ model: categoryModel, as: "category" }],
  });
  if (!discount) {
    throw new AppError(404, "التخفيض المطلوب غير موجود أو تم مسحه مسبقاً");
  }
  assertBranchAccess(user, discount.category?.branch_id);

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

  if (discount.type === "percentage" && Number(discount.value) > 100) {
    throw new AppError(400, "نسبة التخفيض لا تتعدى 100%");
  }

  if (
    discount.starts_at &&
    discount.ends_at &&
    new Date(discount.ends_at) <= new Date(discount.starts_at)
  ) {
    throw new AppError(400, "تاريخ الانتهاء يجب أن يكون بعد تاريخ البداية");
  }

  if (discount.changed("category_id")) {
    const existCategory = await categoryModel.findByPk(discount.category_id);
    if (!existCategory) {
      throw new AppError(404, "الصنف غير موجود");
    }
    assertBranchAccess(user, existCategory.branch_id);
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

const toggleDiscountStatus = async (id, user) => {
  const discount = await discountModel.findByPk(id, {
    include: [{ model: categoryModel, as: "category" }],
  });
  if (!discount) {
    throw new AppError(404, "التخفيض المطلوب غير موجود أو تم مسحه مسبقاً");
  }
  assertBranchAccess(user, discount.category?.branch_id);

  discount.is_active = !discount.is_active;
  await discount.save();
  return discount;
};

const deleteDiscount = async (id, user) => {
  const discount = await discountModel.findByPk(id, {
    include: [{ model: categoryModel, as: "category" }],
  });
  if (!discount) {
    throw new AppError(404, "التخفيض المطلوب غير موجود أو تم مسحه مسبقاً");
  }
  assertBranchAccess(user, discount.category?.branch_id);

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
