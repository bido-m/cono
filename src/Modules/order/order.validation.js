import Joi from "joi";
import { uuidField, uuidParamSchema } from "../../utils/validationHelpers.js";

const ORDER_STATUSES = [
  "received",
  "in preparation",
  "out for delivery",
  "delivered",
  "cancelled",
];

const additionItemSchema = Joi.object({
  addition_id: uuidField("Addition ID", { required: true }),
  quantity: Joi.number().integer().min(1).max(50).default(1),
  addition_name: Joi.string().allow("", null).optional(),
  price: Joi.number().min(0).optional(),
});

const orderItemSchema = Joi.object({
  product_id: uuidField("Product ID", { required: true }),
  product_size_id: uuidField("Product Size ID", { required: true }),
  discount_id: uuidField("Discount ID", { nullable: true }),
  quantity: Joi.number().integer().min(1).max(100).required(),
  product_name: Joi.string().allow("", null).optional(),
  size_name: Joi.string().allow("", null).optional(),
  product_price: Joi.number().min(0).optional(),
  additions: Joi.array().items(additionItemSchema).default([]),
});

export const ORDER_SOURCES = [
  "web",
  "whatsapp",
  "messenger",
  "instagram",
  "in_branch",
];

export const createOrderSchema = {
  body: Joi.object({
    branch_id: uuidField("Branch ID", { required: true }),
    order_type: Joi.string().valid("delivery", "pickup").required(),
    source: Joi.string().valid(...ORDER_SOURCES).default("web"),
    full_name: Joi.string().trim().min(2).max(150).required(),
    phone: Joi.string()
      .trim()
      .pattern(/^01[0125][0-9]{8}$/)
      .required()
      .messages({
        "string.pattern.base": "Invalid Egyptian phone number format",
      }),
    reserve_phone: Joi.string()
      .trim()
      .pattern(/^01[0125][0-9]{8}$/)
      .allow("", null)
      .messages({
        "string.pattern.base": "Invalid Egyptian reserve phone number format",
      }),
    address_details: Joi.string()
      .trim()
      .max(1000)
      .allow("", null)
      .when("order_type", {
        is: "delivery",
        then: Joi.string().trim().min(5).max(1000).required(),
      }),
    delivery_zone_id: Joi.string()
      .trim()
      .uuid()
      .allow(null)
      .when("order_type", {
        is: "delivery",
        then: Joi.string().trim().uuid().required(),
      }),
    kitchen_notes: Joi.string().trim().max(1000).allow("", null),
    items: Joi.array().items(orderItemSchema).min(1).required(),
  }),
};

export const updateOrderStatusSchema = {
  params: uuidParamSchema("id", "Order ID").params,
  body: Joi.object({
    status: Joi.string()
      .valid(...ORDER_STATUSES)
      .required(),
  }),
};

export const getOrdersQuerySchema = {
  query: Joi.object({
    status: Joi.string()
      .valid(...ORDER_STATUSES)
      .optional(),
    order_type: Joi.string().valid("delivery", "pickup").optional(),
    source: Joi.string().valid(...ORDER_SOURCES).optional(),
    branch_id: Joi.string().trim().uuid().optional(),
    page: Joi.number().integer().min(1).optional(),
    limit: Joi.number().integer().min(1).max(100).optional(),
  }),
};

export const updateOrderAiSchema = Joi.object({
  tracking_code: Joi.string().trim().optional(),
  order_id: uuidField("Order ID").optional(),
  phone: Joi.string().trim().optional(),
  full_name: Joi.string().trim().min(2).max(150).optional(),
  reserve_phone: Joi.string()
    .trim()
    .pattern(/^01[0125][0-9]{8}$/)
    .allow("", null)
    .optional()
    .messages({
      "string.pattern.base": "Invalid Egyptian reserve phone number format",
    }),
  branch_id: uuidField("Branch ID").optional(),
  order_type: Joi.string().valid("delivery", "pickup").optional(),
  delivery_zone_id: Joi.string().trim().uuid().allow("", null).optional(),
  address_details: Joi.string().trim().min(5).max(1000).allow("", null).optional(),
  kitchen_notes: Joi.string().trim().max(1000).allow("", null).optional(),
  items: Joi.array().items(orderItemSchema).min(1).optional(),
})
  .or("full_name", "reserve_phone", "branch_id", "order_type", "delivery_zone_id", "address_details", "kitchen_notes", "items")
  .messages({
    "object.missing": "يرجى تحديد حقل واحد على الأقل لتعديله في الطلب",
  });
