//Elshaer
import {
  successCreate,
  successUpdate,
  successFetch,
  successDelete,
} from "../../services/success.response.js";
import discountService from "./discount.service.js";

const createDiscount = async (req, res, next) => {
  try {
    const data = await discountService.createDiscount(req.body, req.user);
    successCreate({ res, data });
  } catch (error) {
    next(error);
  }
};

const getAllDiscounts = async (req, res, next) => {
  try {
    const data = await discountService.getAllDiscounts(req.user, req.query);
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

const getDiscountById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const data = await discountService.getDiscountById(id, req.user);
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

const getActiveDiscounts = async (req, res, next) => {
  try {
    const data = await discountService.getActiveDiscounts(req.query);
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

const updateDiscount = async (req, res, next) => {
  try {
    const { id } = req.params;
    const data = await discountService.updateDiscount(id, req.body, req.user);
    successUpdate({ res, data });
  } catch (error) {
    next(error);
  }
};

const toggleDiscountStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const data = await discountService.toggleDiscountStatus(id, req.user);
    successUpdate({
      res,
      data,
      message: `تم ${data.is_active ? "تفعيل" : "إلغاء تفعيل"} التخفيض بنجاح`,
    });
  } catch (error) {
    next(error);
  }
};

const deleteDiscount = async (req, res, next) => {
  try {
    const { id } = req.params;
    await discountService.deleteDiscount(id, req.user);
    successDelete({ res });
  } catch (error) {
    next(error);
  }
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
