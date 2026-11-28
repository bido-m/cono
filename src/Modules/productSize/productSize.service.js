import { productSizeModel } from "../../DB/Models/productSize.model.js";
import { productModel } from "../../DB/Models/product.model.js";
import { categoryModel } from "../../DB/Models/category.model.js";
import { sizeModel } from "../../DB/Models/size.model.js";
import { orderDetailsModel } from "../../DB/Models/orderDetails.model.js";
import { AppError } from "../../utils/AppError.js";
import { assertBranchAccess, parsePagination } from "../../utils/branchAccess.js";
import { Op } from "sequelize";

const createProductSize = async (data = {}, user) => {
  const { size_id, product_id, price } = data;

  const size = await sizeModel.findByPk(size_id);
  if (!size) {
    throw new AppError(404, "الحجم الذي أدخلته غير موجود أو تم حذفه مسبقاً");
  }

  const product = await productModel.findByPk(product_id, {
    include: [{ model: categoryModel, as: "category" }],
  });
  if (!product) {
    throw new AppError(404, "المنتج الذي أدخلته غير موجود أو تم حذفه مسبقاً");
  }
  assertBranchAccess(user, product.category?.branch_id);

  const existProductSize = await productSizeModel.findOne({
    where: { product_id, size_id },
  });
  if (existProductSize) {
    throw new AppError(409, "هذا الحجم مضاف بالفعل لهذا المنتج مسبقاً");
  }

  return await productSizeModel.create({ product_id, size_id, price });
};

const getAllProductSizes = async (query = {}) => {
  const { limit, offset } = parsePagination(query);
  return await productSizeModel.findAll({
    include: [
      {
        model: productModel,
        as: "product",
        attributes: ["id", "product_name", "image_url"],
      },
      {
        model: sizeModel,
        as: "size",
        attributes: ["id", "size_name"],
      },
    ],
    order: [["id", "ASC"]],
    ...(limit !== undefined && { limit, offset }),
  });
};

const getProductSizeById = async (id) => {
  const productSize = await productSizeModel.findByPk(id, {
    include: [
      {
        model: productModel,
        as: "product",
        attributes: ["id", "product_name", "image_url"],
      },
      {
        model: sizeModel,
        as: "size",
        attributes: ["id", "size_name"],
      },
    ],
  });
  if (!productSize) {
    throw new AppError(
      404,
      "الحجم المحدد لهذا المنتج غير موجود أو تم حذفه مسبقاً",
    );
  }
  return productSize;
};

const getSizesByProductId = async (productId) => {
  const product = await productModel.findByPk(productId);
  if (!product) {
    throw new AppError(404, "المنتج المحدد غير موجود");
  }

  return await productSizeModel.findAll({
    where: { product_id: productId },
    include: [
      {
        model: sizeModel,
        as: "size",
        attributes: ["id", "size_name"],
      },
    ],
    order: [["id", "ASC"]],
  });
};

const updateProductSize = async (id, data = {}, user) => {
  const { size_id, product_id, price } = data;

  const productSize = await productSizeModel.findByPk(id, {
    include: [
      {
        model: productModel,
        as: "product",
        include: [{ model: categoryModel, as: "category" }],
      },
    ],
  });
  if (!productSize) {
    throw new AppError(
      404,
      "الحجم المحدد لهذا المنتج غير موجود أو تم حذفه مسبقاً",
    );
  }
  assertBranchAccess(user, productSize.product?.category?.branch_id);

  productSize.set({
    ...(size_id !== undefined && { size_id }),
    ...(product_id !== undefined && { product_id }),
    ...(price !== undefined && { price }),
  });

  if (!productSize.changed()) {
    return productSize;
  }

  if (productSize.changed("size_id")) {
    const size = await sizeModel.findByPk(productSize.size_id);
    if (!size) {
      throw new AppError(404, "الحجم الجديد غير موجود أو تم حذفه مسبقاً");
    }
  }

  if (productSize.changed("product_id")) {
    const product = await productModel.findByPk(productSize.product_id, {
      include: [{ model: categoryModel, as: "category" }],
    });
    if (!product) {
      throw new AppError(404, "المنتج الجديد غير موجود أو تم حذفه مسبقاً");
    }
    assertBranchAccess(user, product.category?.branch_id);
  }

  if (productSize.changed("size_id") || productSize.changed("product_id")) {
    const existProductSize = await productSizeModel.findOne({
      where: {
        product_id: productSize.product_id,
        size_id: productSize.size_id,
        id: { [Op.ne]: id },
      },
    });
    if (existProductSize) {
      throw new AppError(409, "هذا الحجم مضاف بالفعل لهذا المنتج مسبقاً");
    }
  }

  await productSize.save();
  return productSize;
};

const deleteProductSize = async (id, user) => {
  const productSize = await productSizeModel.findByPk(id, {
    include: [
      {
        model: productModel,
        as: "product",
        include: [{ model: categoryModel, as: "category" }],
      },
    ],
  });
  if (!productSize) {
    throw new AppError(
      404,
      "الحجم المحدد لهذا المنتج غير موجود أو تم حذفه مسبقاً",
    );
  }
  assertBranchAccess(user, productSize.product?.category?.branch_id);

  const isUsedInOrders = await orderDetailsModel.count({
    where: { product_size_id: id },
  });

  if (isUsedInOrders > 0) {
    throw new AppError(400, "لا يمكن حذف هذا الحجم لأنه مرتبط بطلبات سابقة");
  }

  await productSize.destroy();
  return true;
};

export default {
  createProductSize,
  getAllProductSizes,
  getProductSizeById,
  getSizesByProductId,
  updateProductSize,
  deleteProductSize,
};
