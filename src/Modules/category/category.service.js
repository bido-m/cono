import { categoryModel } from "../../DB/Models/category.model.js";
import { branchModel } from "../../DB/Models/branch.model.js";
import { productModel } from "../../DB/Models/product.model.js";
import { sizeModel } from "../../DB/Models/size.model.js";
import { discountModel } from "../../DB/Models/discount.model.js";
import { AppError } from "../../utils/AppError.js";
import { assertBranchAccess, parsePagination } from "../../utils/branchAccess.js";
import { Op } from "sequelize";

const createCategory = async (data = {}, user) => {
  const { branch_id, name } = data;
  assertBranchAccess(user, branch_id);

  const existBranch = await branchModel.findByPk(branch_id);
  if (!existBranch) {
    throw new AppError(404, "الفرع المحدد غير موجود");
  }

  const existCategory = await categoryModel.findOne({
    where: { branch_id, name },
  });
  if (existCategory) {
    throw new AppError(409, "هذا الصنف مدرج مسبقاً في هذا الفرع");
  }

  return await categoryModel.create({ branch_id, name });
};

const getAllCategories = async (query = {}) => {
  const { limit, offset } = parsePagination(query);
  return await categoryModel.findAll({
    include: [
      {
        model: branchModel,
        as: "branch",
        attributes: ["id", "name"],
      },
    ],
    order: [["id", "ASC"]],
    ...(limit !== undefined && { limit, offset }),
  });
};

const getCategoryById = async (id) => {
  const category = await categoryModel.findByPk(id, {
    include: [
      {
        model: branchModel,
        as: "branch",
        attributes: ["id", "name"],
      },
    ],
  });
  if (!category) {
    throw new AppError(404, "هذا الصنف غير موجود أو تم حذفه مسبقاً");
  }
  return category;
};

const getCategoryWithProducts = async (id) => {
  const category = await categoryModel.findByPk(id, {
    include: [
      {
        model: branchModel,
        as: "branch",
        attributes: ["id", "name"],
      },
      {
        model: productModel,
        as: "products",
        include: [
          {
            model: sizeModel,
            as: "sizes",
            attributes: ["id", "size_name"],
            through: { attributes: ["id", "price"] },
          },
        ],
      },
    ],
  });
  if (!category) {
    throw new AppError(404, "هذا الصنف غير موجود أو تم حذفه مسبقاً");
  }
  return category;
};

const getFullMenu = async (branchId) => {
  const whereClause = branchId ? { branch_id: branchId } : {};
  return await categoryModel.findAll({
    where: whereClause,
    include: [
      {
        model: productModel,
        as: "products",
        where: { is_available: true },
        required: false,
        include: [
          {
            model: sizeModel,
            as: "sizes",
            attributes: ["id", "size_name"],
            through: { attributes: ["id", "price"] },
          },
        ],
      },
    ],
    order: [
      ["id", "ASC"],
      [{ model: productModel, as: "products" }, "id", "ASC"],
    ],
  });
};

const updateCategory = async (id, data = {}, user) => {
  const { branch_id, name } = data;

  const category = await categoryModel.findByPk(id);
  if (!category) {
    throw new AppError(404, "الصنف غير موجود أو تم حذفه مسبقاً");
  }
  assertBranchAccess(user, category.branch_id);

  category.set({
    ...(branch_id !== undefined && { branch_id }),
    ...(name !== undefined && { name }),
  });

  if (!category.changed()) {
    return category;
  }

  if (category.changed("branch_id")) {
    assertBranchAccess(user, category.branch_id);
    const existBranch = await branchModel.findByPk(category.branch_id);
    if (!existBranch) {
      throw new AppError(404, "الفرع الجديد غير موجود");
    }
  }

  if (category.changed("name") || category.changed("branch_id")) {
    const duplicatedCategory = await categoryModel.findOne({
      where: {
        branch_id: category.branch_id,
        name: category.name,
        id: { [Op.ne]: id },
      },
    });

    if (duplicatedCategory) {
      throw new AppError(409, "اسم الصنف موجود في هذا الفرع مسبقاً");
    }
  }

  await category.save();

  return category;
};

const deleteCategory = async (id, user) => {
  const category = await categoryModel.findByPk(id);
  if (!category) {
    throw new AppError(404, "هذا الصنف غير موجود أو تم حذفه مسبقاً");
  }
  assertBranchAccess(user, category.branch_id);

  const [relatedProduct, relatedDiscount] = await Promise.all([
    productModel.count({ where: { category_id: id } }),
    discountModel.count({ where: { category_id: id } }),
  ]);

  if (relatedProduct > 0 || relatedDiscount > 0) {
    throw new AppError(
      400,
      "لا يمكن حذف هذا الصنف لوجود منتجات أو خصومات مرتبطة به",
    );
  }

  await category.destroy();
  return true;
};

export default {
  createCategory,
  getAllCategories,
  getCategoryById,
  getCategoryWithProducts,
  getFullMenu,
  updateCategory,
  deleteCategory,
};
