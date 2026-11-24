import productService from "./product.service.js";
import {
  successCreate,
  successUpdate,
  successFetch,
  successDelete,
} from "../../services/success.response.js";
import v2 from "../../services/media.config.js";
const createProduct = async (req, res, next) => {
  try {
    let image_url = req.body.image_url || null;
    if (req.file) {
      const { secure_url } = await v2.uploader.upload(req.file.path, {
        folder: "e-comm/foods",
      });
      image_url = secure_url;
    }
    const data = await productService.createProduct({
      ...req.body,
      ...(image_url && { image_url }),
    });
    successCreate({ res, data });
  } catch (error) {
    next(error);
  }
};
const getAllProducts = async (req, res, next) => {
  try {
    const data = await productService.getAllProducts();
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};
const getProductById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const data = await productService.getProductById(id);
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};
const updateProduct = async (req, res, next) => {
  try {
    let image_url = req.body.image_url;
    if (req.file) {
      const { secure_url } = await v2.uploader.upload(req.file.path, {
        folder: "e-comm/foods",
      });
      image_url = secure_url;
    }
    const { id } = req.params;
    const data = await productService.updateProduct(id, {
      ...req.body,
      ...(image_url !== undefined && { image_url }),
    });
    successUpdate({ res, data });
  } catch (error) {
    next(error);
  }
};
const deleteProduct = async (req, res, next) => {
  try {
    const { id } = req.params;
    await productService.deleteProduct(id);
    successDelete({ res });
  } catch (error) {
    next(error);
  }
};
export default {
  createProduct,
  getAllProducts,
  getProductById,
  updateProduct,
  deleteProduct,
};
