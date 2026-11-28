//Elshaer
import categoryService from "./category.service.js";
import {
  successCreate,
  successUpdate,
  successFetch,
  successDelete,
} from "../../services/success.response.js";

const createCategory = async (req, res, next) => {
  try {
    const data = await categoryService.createCategory(req.body, req.user);
    successCreate({ res, data });
  } catch (error) {
    next(error);
  }
};

const getAllCategories = async (req, res, next) => {
  try {
    const data = await categoryService.getAllCategories(req.query);
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

const getCategoryById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const data = await categoryService.getCategoryById(id);
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

const getCategoryWithProducts = async (req, res, next) => {
  try {
    const { id } = req.params;
    const data = await categoryService.getCategoryWithProducts(id);
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

const getFullMenu = async (req, res, next) => {
  try {
    const { branchId } = req.query;
    const data = await categoryService.getFullMenu(branchId);
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

const updateCategory = async (req, res, next) => {
  try {
    const { id } = req.params;
    const data = await categoryService.updateCategory(id, req.body, req.user);
    successUpdate({ res, data });
  } catch (error) {
    next(error);
  }
};

const deleteCategory = async (req, res, next) => {
  try {
    const { id } = req.params;
    await categoryService.deleteCategory(id, req.user);
    successDelete({ res });
  } catch (error) {
    next(error);
  }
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
