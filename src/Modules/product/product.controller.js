//Elshaer
import fs from "fs/promises";
import productService from "./product.service.js";
import {
  successCreate,
  successUpdate,
  successFetch,
  successDelete,
} from "../../services/success.response.js";
import v2 from "../../services/media.config.js";

/**
 * Uploads req.file to Cloudinary and guarantees temporary file cleanup.
 */
const resolveProductImage = async (req, fallbackImageUrl) => {
  if (!req.file) return fallbackImageUrl;

  try {
    const { secure_url } = await v2.uploader.upload(req.file.path, {
      folder: "e-comm/foods",
    });
    return secure_url;
  } finally {
    await fs.unlink(req.file.path).catch(() => {});
  }
};

const createProduct = async (req, res, next) => {
  try {
    const body = req.body || {};
    const image_url = await resolveProductImage(req, body.image_url || null);
    const data = await productService.createProduct(
      {
        ...body,
        ...(image_url && { image_url }),
      },
      req.user,
    );
    successCreate({ res, data });
  } catch (error) {
    next(error);
  }
};

const getAllProducts = async (req, res, next) => {
  try {
    const data = await productService.getAllProducts(req.query);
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

const getProductFullDetails = async (req, res, next) => {
  try {
    const { id } = req.params;
    const data = await productService.getProductFullDetails(id);
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

const getProductAdditions = async (req, res, next) => {
  try {
    const { id } = req.params;
    const data = await productService.getProductAdditions(id);
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

const getProductsWithSizes = async (req, res, next) => {
  try {
    const data = await productService.getProductsWithSizes(req.query);
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

const getProductsByCategory = async (req, res, next) => {
  try {
    const { categoryId } = req.params;
    const data = await productService.getProductsByCategory(
      categoryId,
      req.query,
    );
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

const updateProduct = async (req, res, next) => {
  try {
    const body = req.body || {};
    const image_url = await resolveProductImage(req, body.image_url);
    const { id } = req.params;
    const data = await productService.updateProduct(
      id,
      {
        ...body,
        ...(image_url !== undefined && { image_url }),
      },
      req.user,
    );
    successUpdate({ res, data });
  } catch (error) {
    next(error);
  }
};

const toggleProductStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const data = await productService.toggleProductStatus(id, req.user);
    successUpdate({
      res,
      data,
      message: `تم ${data.is_available ? "تفعيل" : "إيقاف"} توفر المنتج بنجاح`,
    });
  } catch (error) {
    next(error);
  }
};

const deleteProduct = async (req, res, next) => {
  try {
    const { id } = req.params;
    await productService.deleteProduct(id, req.user);
    successDelete({ res });
  } catch (error) {
    next(error);
  }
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
