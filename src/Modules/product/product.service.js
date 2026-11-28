import { productModel } from "../../DB/Models/product.model.js";
import { categoryModel } from "../../DB/Models/category.model.js";
import { sizeModel } from "../../DB/Models/size.model.js";
import { additionModel } from "../../DB/Models/addition.model.js";
import { discountModel } from "../../DB/Models/discount.model.js";
import { productSizeModel } from "../../DB/Models/productSize.model.js";
import { productAdditionModel } from "../../DB/Models/productAddition.model.js";
import { orderDetailsModel } from "../../DB/Models/orderDetails.model.js";
import { AppError } from "../../utils/AppError.js";
import { assertBranchAccess, parsePagination } from "../../utils/branchAccess.js";
import { buildActiveDiscountWhere } from "../../utils/discountHelpers.js";
import { Op } from "sequelize";

const createProduct = async (data = {}, user) => {
  const {
    category_id,
    product_name,
    description,
    image_url,
    is_available = true,
  } = data;

  const existCategory = await categoryModel.findByPk(category_id);
  if (!existCategory) {
    throw new AppError(404, "الصنف الذي ادخلته غير موجود او محذوف مسبقاً");
  }
  assertBranchAccess(user, existCategory.branch_id);

  const existProduct = await productModel.findOne({
    where: { category_id, product_name },
  });
  if (existProduct) {
    throw new AppError(409, "هذا المنتج موجود في هذا الصنف مسبقاً");
  }

  return await productModel.create({
    category_id,
    product_name,
    description,
    image_url,
    is_available,
  });
};

const getAllProducts = async (query = {}) => {
  const { limit, offset } = parsePagination(query);
  return await productModel.findAll({
    include: [
      {
        model: categoryModel,
        as: "category",
        attributes: ["id", "name", "branch_id"],
      },
      {
        model: sizeModel,
        as: "sizes",
        attributes: ["id", "size_name"],
        through: { attributes: ["id", "price"] },
      },
    ],
    order: [["id", "ASC"]],
    ...(limit !== undefined && { limit, offset }),
  });
};

const getProductById = async (id) => {
  const activeDiscountWhere = buildActiveDiscountWhere();

  const product = await productModel.findByPk(id, {
    include: [
      {
        model: categoryModel,
        as: "category",
        attributes: ["id", "name", "branch_id"],
        include: [
          {
            model: discountModel,
            as: "discounts",
            where: { ...activeDiscountWhere, product_id: null },
            required: false,
          },
        ],
      },
      {
        model: sizeModel,
        as: "sizes",
        attributes: ["id", "size_name", "is_available"],
        through: { attributes: ["id", "price"] },
      },
      {
        model: additionModel,
        as: "additions",
        attributes: ["id", "name", "is_available"],
        through: { attributes: ["id", "price"] },
      },
      {
        model: discountModel,
        as: "discounts",
        where: activeDiscountWhere,
        required: false,
      },
    ],
  });

  if (!product) {
    throw new AppError(404, "المنتج غير موجود او محذوف مسبقاً");
  }
  return product;
};

const getProductFullDetails = async (id) => {
  return await getProductById(id);
};

const getProductAdditions = async (id) => {
  const product = await productModel.findByPk(id, {
    attributes: ["id", "product_name"],
    include: [
      {
        model: additionModel,
        as: "additions",
        attributes: ["id", "name", "is_available"],
        required: false,
        through: {
          attributes: ["id", "price"],
        },
      },
    ],
  });

  if (!product) {
    throw new AppError(404, "المنتج غير موجود أو تم حذفه مسبقاً");
  }

  return product;
};

const getProductsWithSizes = async (query = {}) => {
  const { limit, offset } = parsePagination(query);
  return await productModel.findAll({
    attributes: ["id", "product_name", "image_url", "is_available"],
    include: [
      {
        model: sizeModel,
        as: "sizes",
        attributes: ["id", "size_name"],
        required: true,
        through: {
          attributes: ["id", "price"],
        },
      },
    ],
    order: [["id", "ASC"]],
    ...(limit !== undefined && { limit, offset }),
  });
};

const getProductsByCategory = async (categoryId, query = {}) => {
  const category = await categoryModel.findByPk(categoryId);
  if (!category) {
    throw new AppError(404, "الصنف المحدد غير موجود");
  }

  const { limit, offset } = parsePagination(query);
  return await productModel.findAll({
    where: { category_id: categoryId },
    include: [
      {
        model: sizeModel,
        as: "sizes",
        attributes: ["id", "size_name"],
        through: { attributes: ["id", "price"] },
      },
    ],
    order: [["id", "ASC"]],
    ...(limit !== undefined && { limit, offset }),
  });
};

const updateProduct = async (id, data = {}, user) => {
  const { category_id, product_name, description, image_url, is_available } =
    data;

  const product = await productModel.findByPk(id, {
    include: [{ model: categoryModel, as: "category" }],
  });
  if (!product) {
    throw new AppError(404, "المنتج غير موجود او محذوف مسبقاً");
  }
  assertBranchAccess(user, product.category?.branch_id);

  product.set({
    ...(category_id !== undefined && { category_id }),
    ...(product_name !== undefined && { product_name }),
    ...(description !== undefined && { description }),
    ...(image_url !== undefined && { image_url }),
    ...(is_available !== undefined && { is_available }),
  });

  if (!product.changed()) {
    return product;
  }

  if (product.changed("category_id")) {
    const category = await categoryModel.findByPk(product.category_id);
    if (!category) {
      throw new AppError(404, "الصنف الجديد غير موجود");
    }
    assertBranchAccess(user, category.branch_id);
  }

  if (product.changed("product_name") || product.changed("category_id")) {
    const duplicateProduct = await productModel.findOne({
      where: {
        category_id: product.category_id,
        product_name: product.product_name,
        id: { [Op.ne]: id },
      },
    });

    if (duplicateProduct) {
      throw new AppError(409, "هذا المنتج موجود في هذا الصنف مسبقاً");
    }
  }

  await product.save();
  return product;
};

const toggleProductStatus = async (id, user) => {
  const product = await productModel.findByPk(id, {
    include: [{ model: categoryModel, as: "category" }],
  });
  if (!product) {
    throw new AppError(404, "المنتج غير موجود او محذوف مسبقاً");
  }
  assertBranchAccess(user, product.category?.branch_id);

  product.is_available = !product.is_available;
  await product.save();
  return product;
};

const deleteProduct = async (id, user) => {
  const product = await productModel.findByPk(id, {
    include: [{ model: categoryModel, as: "category" }],
  });
  if (!product) {
    throw new AppError(404, "المنتج غير موجود او محذوف مسبقاً");
  }
  assertBranchAccess(user, product.category?.branch_id);

  const isUsedInOrders = await orderDetailsModel.count({
    where: { product_id: id },
  });

  if (isUsedInOrders > 0) {
    throw new AppError(
      400,
      "لا يمكن حذف هذا المنتج لأنه مسجل في طلبات سابقة، يمكنك إيقاف توفره (is_available: false) بدلاً من حذفه للحفاظ على سجلات الطلبات",
    );
  }

  await Promise.all([
    productSizeModel.destroy({ where: { product_id: id } }),
    productAdditionModel.destroy({ where: { product_id: id } }),
    discountModel.destroy({ where: { product_id: id } }),
  ]);

  await product.destroy();
  return true;
};

export default {
  createProduct,
  getAllProducts,
  getProductById,
  getProductFullDetails,
  getProductAdditions,
  getProductsWithSizes,
  getProductsByCategory,
  updateProduct,
  toggleProductStatus,
  deleteProduct,
};
