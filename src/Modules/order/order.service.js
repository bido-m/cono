import { Op } from "sequelize";
import { sequelize } from "../../DB/connection.js";
import { orderModel } from "../../DB/Models/order.model.js";
import { orderDetailsModel } from "../../DB/Models/orderDetails.model.js";
import { orderDetailAdditionModel } from "../../DB/Models/orderDetailAddition.model.js";
import { branchModel } from "../../DB/Models/branch.model.js";
import { deliveryZoneModel } from "../../DB/Models/deliveryZone.model.js";
import { productModel } from "../../DB/Models/product.model.js";
import { categoryModel } from "../../DB/Models/category.model.js";
import { productSizeModel } from "../../DB/Models/productSize.model.js";
import { sizeModel } from "../../DB/Models/size.model.js";
import { productAdditionModel } from "../../DB/Models/productAddition.model.js";
import { additionModel } from "../../DB/Models/addition.model.js";
import { discountModel } from "../../DB/Models/discount.model.js";
import { AppError } from "../../utils/AppError.js";
import { parsePagination } from "../../utils/branchAccess.js";
import {
  buildActiveDiscountWhere,
  calculateDiscountAmount,
} from "../../utils/discountHelpers.js";

const isDiscountCurrentlyValid = (discount, now) => {
  if (!discount || !discount.is_active) return false;
  if (discount.starts_at && new Date(discount.starts_at) > now) return false;
  if (discount.ends_at && new Date(discount.ends_at) < now) return false;
  return true;
};

export const createOrderService = async (orderPayload) => {
  const {
    branch_id,
    order_type,
    full_name,
    phone,
    reserve_phone,
    address_details,
    delivery_zone_id,
    kitchen_notes,
    items,
  } = orderPayload;

  if (!items || !items.length) {
    throw new AppError(400, "Order must contain at least one item!");
  }

  const branch = await branchModel.findByPk(branch_id);
  if (!branch) throw new AppError(404, "Branch Not Found!");
  if (!branch.accept_order) {
    throw new AppError(400, "This branch is currently not accepting orders!");
  }

  let delivery_fee = 0;
  if (order_type === "delivery") {
    if (!delivery_zone_id) {
      throw new AppError(400, "delivery_zone_id is required for delivery orders!");
    }
    if (!address_details) {
      throw new AppError(400, "address_details is required for delivery orders!");
    }
    const zone = await deliveryZoneModel.findOne({
      where: { id: delivery_zone_id, branch_id, is_available: true },
    });
    if (!zone) {
      throw new AppError(
        400,
        "Selected delivery zone is invalid or currently unavailable!",
      );
    }
    delivery_fee = Number(zone.price);
  }

  const now = new Date();
  const transaction = await sequelize.transaction();
  try {
    let subtotal = 0;
    let discount_amount = 0;

    const order = await orderModel.create(
      {
        branch_id,
        order_type,
        full_name,
        phone,
        reserve_phone,
        address_details: order_type === "delivery" ? address_details : null,
        delivery_zone_id: order_type === "delivery" ? delivery_zone_id : null,
        kitchen_notes,
        order_status: "received",
        delivery_fee,
        subtotal: 0,
        discount_amount: 0,
        total_amount: 0,
      },
      { transaction },
    );

    for (const item of items) {
      const product = await productModel.findByPk(item.product_id, {
        include: [{ model: categoryModel, as: "category" }],
        transaction,
      });

      if (!product) {
        throw new AppError(404, `Product ${item.product_id} not found`);
      }
      if (!product.is_available) {
        throw new AppError(400, `Product "${product.product_name}" is currently unavailable`);
      }
      if (product.category?.branch_id !== branch_id) {
        throw new AppError(400, `Product "${product.product_name}" does not belong to the selected branch`);
      }

      const productSize = await productSizeModel.findOne({
        where: { id: item.product_size_id, product_id: product.id },
        include: [{ model: sizeModel, as: "size" }],
        transaction,
      });

      if (!productSize) {
        throw new AppError(400, `Invalid product_size_id for product "${product.product_name}"`);
      }
      if (productSize.size && !productSize.size.is_available) {
        throw new AppError(400, `Selected size "${productSize.size.size_name}" is currently unavailable`);
      }

      const unitPrice = Number(productSize.price);
      const itemQty = Number(item.quantity);

      let perUnitAdditionsTotal = 0;
      const verifiedAdditions = [];

      if (item.additions && item.additions.length) {
        for (const add of item.additions) {
          const productAddition = await productAdditionModel.findOne({
            where: { product_id: product.id, addition_id: add.addition_id },
            include: [{ model: additionModel, as: "addition" }],
            transaction,
          });

          if (!productAddition || !productAddition.addition) {
            throw new AppError(
              400,
              `Addition ${add.addition_id} is not available for product "${product.product_name}"`,
            );
          }
          if (!productAddition.addition.is_available) {
            throw new AppError(
              400,
              `Addition "${productAddition.addition.name}" is currently unavailable`,
            );
          }

          const addPrice = Number(productAddition.price);
          const addQty = Number(add.quantity || 1);
          perUnitAdditionsTotal += addPrice * addQty;

          verifiedAdditions.push({
            addition_id: productAddition.addition.id,
            addition_name: productAddition.addition.name,
            price: addPrice,
            quantity: addQty,
          });
        }
      }

      const lineSubtotal = Number(
        ((unitPrice + perUnitAdditionsTotal) * itemQty).toFixed(2),
      );
      subtotal += lineSubtotal;

      // Resolve applicable discount (explicitly requested OR active product/category discount)
      let appliedDiscount = null;
      if (item.discount_id) {
        const requestedDiscount = await discountModel.findByPk(item.discount_id, {
          transaction,
        });
        if (!requestedDiscount) {
          throw new AppError(404, `Discount ${item.discount_id} not found`);
        }
        const matchesProduct = requestedDiscount.product_id === product.id;
        const matchesCategoryOnly =
          requestedDiscount.product_id === null &&
          requestedDiscount.category_id === product.category_id;

        if (!matchesProduct && !matchesCategoryOnly) {
          throw new AppError(
            400,
            `Discount "${requestedDiscount.name}" does not apply to product "${product.product_name}"`,
          );
        }

        if (isDiscountCurrentlyValid(requestedDiscount, now)) {
          appliedDiscount = requestedDiscount;
        }
      } else {
        appliedDiscount = await discountModel.findOne({
          where: {
            ...buildActiveDiscountWhere(now),
            [Op.or]: [
              { product_id: product.id },
              { category_id: product.category_id, product_id: null },
            ],
          },
          order: [["product_id", "DESC"]], // Prefer product-specific discount over category-wide
          transaction,
        });
      }

      const lineDiscount = calculateDiscountAmount(appliedDiscount, lineSubtotal);
      discount_amount += lineDiscount;
      const lineTotal = Number((lineSubtotal - lineDiscount).toFixed(2));

      const orderDetail = await orderDetailsModel.create(
        {
          order_id: order.id,
          product_id: product.id,
          product_size_id: productSize.id,
          discount_id: appliedDiscount ? appliedDiscount.id : null,
          product_name: product.product_name,
          size_name: productSize.size ? productSize.size.size_name : null,
          product_price: unitPrice,
          quantity: itemQty,
          total_price: lineTotal,
          has_discount: Boolean(appliedDiscount && lineDiscount > 0),
        },
        { transaction },
      );

      if (verifiedAdditions.length) {
        const additionsToInsert = verifiedAdditions.map((add) => ({
          order_detail_id: orderDetail.id,
          ...add,
        }));

        await orderDetailAdditionModel.bulkCreate(additionsToInsert, {
          transaction,
        });
      }
    }

    const total_amount = Math.max(0, subtotal - discount_amount + delivery_fee);
    await order.update(
      {
        subtotal: subtotal.toFixed(2),
        discount_amount: discount_amount.toFixed(2),
        delivery_fee: delivery_fee.toFixed(2),
        total_amount: total_amount.toFixed(2),
      },
      { transaction },
    );

    await transaction.commit();
    return order;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
};

export const getAllOrdersService = async ({ user, query }) => {
  const { status, order_type, branch_id } = query;
  const { limit, offset } = parsePagination(query);
  const where = {};

  if (user.role === "branch_manager") {
    where.branch_id = user.branch_id;
  } else if (branch_id) {
    where.branch_id = branch_id;
  }
  if (status) where.order_status = status;
  if (order_type) where.order_type = order_type;

  return await orderModel.findAndCountAll({
    where,
    order: [["createdAt", "DESC"]],
    ...(limit !== undefined && { limit, offset }),
  });
};

export const getOneOrderService = async ({ id, user }) => {
  const order = await orderModel.findByPk(id, {
    include: [
      {
        model: orderDetailsModel,
        as: "items",
        include: [
          {
            model: orderDetailAdditionModel,
            as: "additions",
          },
        ],
      },
    ],
  });
  if (!order) throw new AppError(404, "Order Not Found!");
  if (user.role === "branch_manager" && user.branch_id !== order.branch_id) {
    throw new AppError(403, "You are not authorized to view this order!");
  }
  return order;
};

export const updateOrderStatusService = async ({ id, status, user }) => {
  const validStatuses = [
    "received",
    "in preparation",
    "out for delivery",
    "delivered",
    "cancelled",
  ];
  if (!validStatuses.includes(status)) {
    throw new AppError(400, "Invalid order status!");
  }
  const order = await orderModel.findByPk(id);
  if (!order) throw new AppError(404, "Order Not Found!");
  if (user.role === "branch_manager" && user.branch_id !== order.branch_id) {
    throw new AppError(403, "You are not authorized to update this order!");
  }
  if (["delivered", "cancelled"].includes(order.order_status)) {
    throw new AppError(
      400,
      `Cannot change status of an already ${order.order_status} order!`,
    );
  }
  order.order_status = status;
  await order.save();
  return order;
};
