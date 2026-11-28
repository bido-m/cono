import { productAdditionModel } from "../../DB/Models/productAddition.model.js";
import { productModel } from "../../DB/Models/product.model.js";
import { categoryModel } from "../../DB/Models/category.model.js";
import { additionModel } from "../../DB/Models/addition.model.js";
import { orderDetailAdditionModel } from "../../DB/Models/orderDetailAddition.model.js";
import { AppError } from "../../utils/AppError.js";
import { assertBranchAccess, parsePagination } from "../../utils/branchAccess.js";
import { Op } from "sequelize";

const createProductAddition = async (data = {}, user) => {
  const { product_id, addition_id, price = 0 } = data;

  const product = await productModel.findByPk(product_id, {
    include: [{ model: categoryModel, as: "category" }],
  });
  if (!product) {
    throw new AppError(404, "المنتج المحدد غير موجود أو تم حذفه مسبقاً");
  }
  assertBranchAccess(user, product.category?.branch_id);

  const addition = await additionModel.findByPk(addition_id);
  if (!addition) {
    throw new AppError(404, "الإضافة المحددة غير موجودة أو تم حذفها مسبقاً");
  }

  const existProductAddition = await productAdditionModel.findOne({
    where: { product_id, addition_id },
  });
  if (existProductAddition) {
    throw new AppError(409, "هذه الإضافة مضافة بالفعل لهذا المنتج مسبقاً");
  }

  return await productAdditionModel.create({
    product_id,
    addition_id,
    price,
  });
};

const getAllProductAdditions = async (query = {}) => {
  const { limit, offset } = parsePagination(query);
  return await productAdditionModel.findAll({
    include: [
      {
        model: productModel,
        as: "product",
        attributes: ["id", "product_name", "image_url"],
      },
      {
        model: additionModel,
        as: "addition",
        attributes: ["id", "name"],
      },
    ],
    order: [["id", "ASC"]],
    ...(limit !== undefined && { limit, offset }),
  });
};

const getProductAdditionById = async (id) => {
  const productAddition = await productAdditionModel.findByPk(id, {
    include: [
      {
        model: productModel,
        as: "product",
        attributes: ["id", "product_name", "image_url"],
      },
      {
        model: additionModel,
        as: "addition",
        attributes: ["id", "name"],
      },
    ],
  });
  if (!productAddition) {
    throw new AppError(
      404,
      "إضافة المنتج المحددة غير موجودة أو تم حذفها مسبقاً",
    );
  }
  return productAddition;
};

const getAdditionsByProductId = async (productId) => {
  const product = await productModel.findByPk(productId);
  if (!product) {
    throw new AppError(404, "المنتج المحدد غير موجود");
  }

  return await productAdditionModel.findAll({
    where: { product_id: productId },
    include: [
      {
        model: additionModel,
        as: "addition",
        attributes: ["id", "name"],
      },
    ],
    order: [["id", "ASC"]],
  });
};

const updateProductAddition = async (id, data = {}, user) => {
  const { product_id, addition_id, price } = data;

  const productAddition = await productAdditionModel.findByPk(id, {
    include: [
      {
        model: productModel,
        as: "product",
        include: [{ model: categoryModel, as: "category" }],
      },
    ],
  });
  if (!productAddition) {
    throw new AppError(
      404,
      "إضافة المنتج المراد تعديلها غير موجودة أو تم حذفها مسبقاً",
    );
  }
  assertBranchAccess(user, productAddition.product?.category?.branch_id);

  productAddition.set({
    ...(product_id !== undefined && { product_id }),
    ...(addition_id !== undefined && { addition_id }),
    ...(price !== undefined && { price }),
  });

  if (!productAddition.changed()) {
    return productAddition;
  }

  if (productAddition.changed("product_id")) {
    const product = await productModel.findByPk(productAddition.product_id, {
      include: [{ model: categoryModel, as: "category" }],
    });
    if (!product) {
      throw new AppError(404, "المنتج الجديد غير موجود أو تم حذفه مسبقاً");
    }
    assertBranchAccess(user, product.category?.branch_id);
  }

  if (productAddition.changed("addition_id")) {
    const addition = await additionModel.findByPk(productAddition.addition_id);
    if (!addition) {
      throw new AppError(404, "الإضافة الجديدة غير موجودة أو تم حذفها مسبقاً");
    }
  }

  if (
    productAddition.changed("product_id") ||
    productAddition.changed("addition_id")
  ) {
    const existProductAddition = await productAdditionModel.findOne({
      where: {
        product_id: productAddition.product_id,
        addition_id: productAddition.addition_id,
        id: { [Op.ne]: id },
      },
    });

    if (existProductAddition) {
      throw new AppError(409, "هذه الإضافة مضافة بالفعل لهذا المنتج مسبقاً");
    }
  }

  await productAddition.save();
  return productAddition;
};

const deleteProductAddition = async (id, user) => {
  const productAddition = await productAdditionModel.findByPk(id, {
    include: [
      {
        model: productModel,
        as: "product",
        include: [{ model: categoryModel, as: "category" }],
      },
    ],
  });
  if (!productAddition) {
    throw new AppError(
      404,
      "إضافة المنتج المراد حذفها غير موجودة أو تم حذفها مسبقاً",
    );
  }
  assertBranchAccess(user, productAddition.product?.category?.branch_id);

  const isUsed = await orderDetailAdditionModel.count({
    where: { addition_id: productAddition.addition_id },
  });
  if (isUsed > 0) {
    throw new AppError(
      400,
      "لا يمكن حذف هذه الإضافة لأنها مسجلة في تفاصيل طلبات سابقة",
    );
  }

  await productAddition.destroy();
  return true;
};

export default {
  createProductAddition,
  getAllProductAdditions,
  getProductAdditionById,
  getAdditionsByProductId,
  updateProductAddition,
  deleteProductAddition,
};
