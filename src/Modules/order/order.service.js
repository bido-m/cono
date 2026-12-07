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
import {
  nextPrefixedCode,
  normalizePrefixedCode,
} from "../../utils/trackingCode.js";

const isDiscountCurrentlyValid = (discount, now) => {
  if (!discount || !discount.is_active) return false;
  if (discount.starts_at && new Date(discount.starts_at) > now) return false;
  if (discount.ends_at && new Date(discount.ends_at) < now) return false;
  return true;
};

const resolveItemAdditions = async (
  additions = [],
  product,
  transaction,
) => {
  let perUnitAdditionsTotal = 0;
  const verifiedAdditions = [];

  for (const add of additions) {
    const productAddition = await productAdditionModel.findOne({
      where: { product_id: product.id, addition_id: add.addition_id },
      include: [{ model: additionModel, as: "addition" }],
      ...(transaction && { transaction }),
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

  return { perUnitAdditionsTotal, verifiedAdditions };
};

const resolveItemDiscount = async (item, product, now, transaction) => {
  if (item.discount_id) {
    const requestedDiscount = await discountModel.findByPk(item.discount_id, {
      ...(transaction && { transaction }),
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

    return isDiscountCurrentlyValid(requestedDiscount, now)
      ? requestedDiscount
      : null;
  }

  return await discountModel.findOne({
    where: {
      ...buildActiveDiscountWhere(now),
      [Op.or]: [
        { product_id: product.id },
        { category_id: product.category_id, product_id: null },
      ],
    },
    order: [["product_id", "DESC"]],
    ...(transaction && { transaction }),
  });
};

/**
 * Validates branch, delivery zone, item availability, and computes authoritative totals.
 * Shared by both previewOrderService (read-only) and createOrderService (transactional).
 */
const prepareOrderCalculation = async (orderPayload, transaction = null) => {
  const {
    branch_id,
    order_type,
    address_details,
    delivery_zone_id,
    items,
  } = orderPayload;

  if (!items || !items.length) {
    throw new AppError(400, "Order must contain at least one item!");
  }

  const branch = await branchModel.findByPk(branch_id, {
    ...(transaction && { transaction }),
  });
  if (!branch) throw new AppError(404, "Branch Not Found!");
  if (!branch.accept_order) {
    throw new AppError(400, "This branch is currently not accepting orders!");
  }

  let delivery_fee = 0;
  let deliveryZoneName = null;
  if (order_type === "delivery") {
    if (!delivery_zone_id) {
      throw new AppError(
        400,
        "delivery_zone_id is required for delivery orders!",
      );
    }
    if (!address_details) {
      throw new AppError(
        400,
        "address_details is required for delivery orders!",
      );
    }
    const zone = await deliveryZoneModel.findOne({
      where: { id: delivery_zone_id, branch_id, is_available: true },
      ...(transaction && { transaction }),
    });
    if (!zone) {
      throw new AppError(
        400,
        "Selected delivery zone is invalid or currently unavailable!",
      );
    }
    delivery_fee = Number(zone.price);
    deliveryZoneName = zone.name;
  }

  const now = new Date();
  let subtotal = 0;
  let discount_amount = 0;
  const preparedItems = [];

  for (const item of items) {
    const product = await productModel.findByPk(item.product_id, {
      include: [{ model: categoryModel, as: "category" }],
      ...(transaction && { transaction }),
    });

    if (!product) {
      throw new AppError(404, `Product ${item.product_id} not found`);
    }
    if (!product.is_available) {
      throw new AppError(
        400,
        `Product "${product.product_name}" is currently unavailable`,
      );
    }
    if (product.category?.branch_id !== branch_id) {
      throw new AppError(
        400,
        `Product "${product.product_name}" does not belong to the selected branch`,
      );
    }

    const productSize = await productSizeModel.findOne({
      where: { id: item.product_size_id, product_id: product.id },
      include: [{ model: sizeModel, as: "size" }],
      ...(transaction && { transaction }),
    });

    if (!productSize) {
      throw new AppError(
        400,
        `Invalid product_size_id for product "${product.product_name}"`,
      );
    }
    if (productSize.size && !productSize.size.is_available) {
      throw new AppError(
        400,
        `Selected size "${productSize.size.size_name}" is currently unavailable`,
      );
    }

    const unitPrice = Number(productSize.price);
    const itemQty = Number(item.quantity);
    const { perUnitAdditionsTotal, verifiedAdditions } =
      await resolveItemAdditions(item.additions, product, transaction);

    const lineSubtotal = Number(
      ((unitPrice + perUnitAdditionsTotal) * itemQty).toFixed(2),
    );
    subtotal += lineSubtotal;

    const appliedDiscount = await resolveItemDiscount(
      item,
      product,
      now,
      transaction,
    );
    const lineDiscount = calculateDiscountAmount(appliedDiscount, lineSubtotal);
    discount_amount += lineDiscount;
    const lineTotal = Number((lineSubtotal - lineDiscount).toFixed(2));

    preparedItems.push({
      product_id: product.id,
      product_size_id: productSize.id,
      discount_id: appliedDiscount ? appliedDiscount.id : null,
      discount_name: appliedDiscount ? appliedDiscount.name : null,
      product_name: product.product_name,
      size_name: productSize.size ? productSize.size.size_name : null,
      product_price: unitPrice,
      quantity: itemQty,
      line_subtotal: lineSubtotal,
      line_discount: lineDiscount,
      total_price: lineTotal,
      has_discount: Boolean(appliedDiscount && lineDiscount > 0),
      additions: verifiedAdditions,
    });
  }

  const total_amount = Math.max(0, subtotal - discount_amount + delivery_fee);

  return {
    branch_id,
    branch_name: branch.name,
    delivery_zone_name: deliveryZoneName,
    order_type,
    subtotal: Number(subtotal.toFixed(2)),
    discount_amount: Number(discount_amount.toFixed(2)),
    delivery_fee: Number(delivery_fee.toFixed(2)),
    total_amount: Number(total_amount.toFixed(2)),
    preparedItems,
  };
};

/**
 * Calculates a read-only server quote for an order without persisting anything to DB.
 */
export const previewOrderService = async (orderPayload) => {
  const quote = await prepareOrderCalculation(orderPayload);
  return {
    branch_id: quote.branch_id,
    branch_name: quote.branch_name,
    delivery_zone_name: quote.delivery_zone_name,
    order_type: quote.order_type,
    subtotal: quote.subtotal,
    discount_amount: quote.discount_amount,
    delivery_fee: quote.delivery_fee,
    total_amount: quote.total_amount,
    items: quote.preparedItems.map((i) => ({
      product_name: i.product_name,
      size_name: i.size_name,
      quantity: i.quantity,
      unit_price: i.product_price,
      additions: i.additions.map((a) => ({
        name: a.addition_name,
        price: a.price,
        quantity: a.quantity,
      })),
      discount_applied: i.discount_name,
      line_total: i.total_price,
    })),
  };
};

const insertOrderDetailsGraph = async (orderId, preparedItems, transaction) => {
  for (const item of preparedItems) {
    const orderDetail = await orderDetailsModel.create(
      {
        order_id: orderId,
        product_id: item.product_id,
        product_size_id: item.product_size_id,
        discount_id: item.discount_id,
        product_name: item.product_name,
        size_name: item.size_name,
        product_price: item.product_price,
        quantity: item.quantity,
        total_price: item.total_price,
        has_discount: item.has_discount,
      },
      { transaction },
    );

    if (item.additions.length) {
      const additionsToInsert = item.additions.map((add) => ({
        order_detail_id: orderDetail.id,
        ...add,
      }));

      await orderDetailAdditionModel.bulkCreate(additionsToInsert, {
        transaction,
      });
    }
  }
};

export const createOrderService = async (orderPayload) => {
  const {
    branch_id,
    order_type,
    source = "web",
    full_name,
    phone,
    reserve_phone,
    address_details,
    delivery_zone_id,
    kitchen_notes,
  } = orderPayload;

  const transaction = await sequelize.transaction();
  try {
    const calc = await prepareOrderCalculation(orderPayload, transaction);
    const tracking_code = await nextPrefixedCode("order_tracking_seq", "ORD-", {
      transaction,
    });

    const order = await orderModel.create(
      {
        tracking_code,
        branch_id,
        order_type,
        source,
        full_name,
        phone,
        reserve_phone,
        address_details: order_type === "delivery" ? address_details : null,
        delivery_zone_id: order_type === "delivery" ? delivery_zone_id : null,
        kitchen_notes,
        order_status: "received",
        subtotal: calc.subtotal.toFixed(2),
        discount_amount: calc.discount_amount.toFixed(2),
        delivery_fee: calc.delivery_fee.toFixed(2),
        total_amount: calc.total_amount.toFixed(2),
      },
      { transaction },
    );

    await insertOrderDetailsGraph(order.id, calc.preparedItems, transaction);

    await transaction.commit();
    return order;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
};

export const getAllOrdersService = async ({ user, query }) => {
  const { status, order_type, source, branch_id, phone, tracking_code } = query;
  const { limit, offset } = parsePagination(query);
  const where = {};

  if (user.role === "branch_manager") {
    where.branch_id = user.branch_id;
  } else if (branch_id) {
    where.branch_id = branch_id;
  }
  if (status) where.order_status = status;
  if (order_type) where.order_type = order_type;
  if (source) where.source = source;
  if (phone) where.phone = String(phone).trim();
  if (tracking_code) {
    where.tracking_code = normalizePrefixedCode(tracking_code, "ORD-");
  }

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

/**
 * Tracks an order by readable tracking_code + phone (enforced for customers).
 * Admins/branch_managers can look up by tracking_code alone within their branch scope.
 */
export const trackOrderService = async ({ tracking_code, phone, user } = {}) => {
  const code = normalizePrefixedCode(tracking_code, "ORD-");
  const cleanPhone = phone ? String(phone).trim() : "";

  if (!user) {
    if (!code || !cleanPhone) {
      throw new AppError(400, "يرجى إدخال كود الطلب ورقم الهاتف المسجل للتحقق");
    }
  } else if (!code && !cleanPhone) {
    throw new AppError(400, "يرجى إدخال كود الطلب أو رقم الهاتف");
  }

  const where = {};
  if (code) where.tracking_code = code;
  if (cleanPhone) where.phone = cleanPhone;
  if (user?.role === "branch_manager") {
    where.branch_id = user.branch_id;
  }

  const order = await orderModel.findOne({
    where,
    include: [
      { model: branchModel, as: "branch", attributes: ["id", "name", "phone"] },
      {
        model: deliveryZoneModel,
        as: "deliveryZone",
        attributes: ["id", "name", "delivery_time"],
      },
      {
        model: orderDetailsModel,
        as: "items",
        include: [{ model: orderDetailAdditionModel, as: "additions" }],
      },
    ],
    order: [["createdAt", "DESC"]],
  });

  if (!order) {
    throw new AppError(
      404,
      !user
        ? "لا يوجد طلب مطابق لهذا الكود ورقم الهاتف"
        : "الطلب غير موجود",
    );
  }

  return order;
};

/**
 * Allows a verified customer (tracking_code + phone) to cancel ONLY before kitchen prep starts.
 */
export const cancelOrderByCustomerService = async ({
  tracking_code,
  phone,
} = {}) => {
  const code = normalizePrefixedCode(tracking_code, "ORD-");
  const cleanPhone = phone ? String(phone).trim() : "";

  if (!code || !cleanPhone) {
    throw new AppError(400, "يرجى إدخال كود الطلب ورقم الهاتف المسجل لإلغاء الطلب");
  }

  const order = await orderModel.findOne({
    where: { tracking_code: code, phone: cleanPhone },
  });

  if (!order) {
    throw new AppError(404, "لا يوجد طلب مطابق لهذا الكود ورقم الهاتف");
  }

  if (order.order_status !== "received") {
    throw new AppError(
      400,
      `لا يمكن إلغاء الطلب تلقائياً لأن حالته الحالية "${order.order_status}"، يمكنك التواصل مع خدمة العملاء للمساعدة`,
    );
  }

  order.order_status = "cancelled";
  await order.save();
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

/**
 * Updates an existing order in-place (preserving tracking_code) while status is still 'received'.
 * Supports partial metadata/address edits or full item recalculation inside one DB transaction.
 */
export const updateOrderService = async ({
  tracking_code,
  order_id,
  phone,
  user = null,
  full_name,
  reserve_phone,
  branch_id,
  order_type,
  delivery_zone_id,
  address_details,
  kitchen_notes,
  items,
} = {}) => {
  const code = normalizePrefixedCode(tracking_code, "ORD-");
  const cleanPhone = phone ? String(phone).trim() : "";

  if (!user) {
    if (!code || !cleanPhone) {
      throw new AppError(400, "يرجى إدخال كود الطلب ورقم الهاتف المسجل لتعديل الطلب");
    }
  } else if (!code && !order_id) {
    throw new AppError(400, "يرجى تحديد كود الطلب أو معرّفه");
  }

  const where = {};
  if (order_id && user) {
    where.id = order_id;
  } else if (code) {
    where.tracking_code = code;
  }
  if (!user) {
    where.phone = cleanPhone;
  }
  if (user?.role === "branch_manager") {
    where.branch_id = user.branch_id;
  }

  const transaction = await sequelize.transaction();
  try {
    const order = await orderModel.findOne({
      where,
      include: [{ model: orderDetailsModel, as: "items", attributes: ["id"] }],
      transaction,
    });

    if (!order) {
      throw new AppError(
        404,
        !user
          ? "لا يوجد طلب مطابق لهذا الكود ورقم الهاتف"
          : "الطلب غير موجود",
      );
    }

    if (order.order_status !== "received") {
      throw new AppError(
        400,
        `لا يمكن تعديل الطلب لأن حالته الحالية "${order.order_status}"، يمكنك التواصل مع خدمة العملاء للمساعدة`,
      );
    }

    const nextBranchId = branch_id || order.branch_id;
    const nextOrderType = order_type || order.order_type;
    const nextDeliveryZoneId =
      nextOrderType === "delivery"
        ? delivery_zone_id !== undefined
          ? delivery_zone_id || null
          : order.delivery_zone_id
        : null;
    const nextAddress =
      nextOrderType === "delivery"
        ? address_details !== undefined
          ? (address_details && String(address_details).trim()) || null
          : order.address_details
        : null;

    if (branch_id && branch_id !== order.branch_id && !Array.isArray(items)) {
      throw new AppError(
        400,
        "عند تغيير الفرع يجب إرسال قائمة الأصناف الخاصة بالفرع الجديد",
      );
    }

    if (nextOrderType === "delivery") {
      if (!nextDeliveryZoneId) {
        throw new AppError(400, "يرجى تحديد منطقة التوصيل لطلبات الدليفري");
      }
      if (!nextAddress || nextAddress.length < 5) {
        throw new AppError(400, "يرجى إدخال عنوان التوصيل بالتفصيل (5 أحرف على الأقل)");
      }
    }

    let nextSubtotal = Number(order.subtotal);
    let nextDiscount = Number(order.discount_amount);
    let nextDeliveryFee = Number(order.delivery_fee);
    let nextTotal = Number(order.total_amount);

    if (Array.isArray(items)) {
      const calc = await prepareOrderCalculation(
        {
          branch_id: nextBranchId,
          order_type: nextOrderType,
          delivery_zone_id: nextDeliveryZoneId,
          address_details: nextAddress,
          items,
        },
        transaction,
      );

      const oldDetailIds = (order.items || []).map((d) => d.id);
      if (oldDetailIds.length > 0) {
        await orderDetailAdditionModel.destroy({
          where: { order_detail_id: oldDetailIds },
          transaction,
        });
        await orderDetailsModel.destroy({
          where: { id: oldDetailIds },
          transaction,
        });
      }

      await insertOrderDetailsGraph(order.id, calc.preparedItems, transaction);
      nextSubtotal = calc.subtotal;
      nextDiscount = calc.discount_amount;
      nextDeliveryFee = calc.delivery_fee;
      nextTotal = calc.total_amount;
    } else if (order_type !== undefined || delivery_zone_id !== undefined) {
      if (nextOrderType === "pickup") {
        nextDeliveryFee = 0;
      } else {
        const zone = await deliveryZoneModel.findOne({
          where: { id: nextDeliveryZoneId, branch_id: nextBranchId, is_available: true },
          transaction,
        });
        if (!zone) {
          throw new AppError(400, "منطقة التوصيل المختارة غير متاحة لهذا الفرع");
        }
        nextDeliveryFee = Number(zone.price);
      }
      nextTotal = Math.max(
        0,
        Number((nextSubtotal - nextDiscount + nextDeliveryFee).toFixed(2)),
      );
    }

    order.set({
      branch_id: nextBranchId,
      order_type: nextOrderType,
      delivery_zone_id: nextDeliveryZoneId,
      address_details: nextAddress,
      ...(full_name !== undefined && { full_name: String(full_name).trim() }),
      ...(reserve_phone !== undefined && { reserve_phone: reserve_phone || null }),
      ...(kitchen_notes !== undefined && { kitchen_notes: kitchen_notes || null }),
      subtotal: nextSubtotal.toFixed(2),
      discount_amount: nextDiscount.toFixed(2),
      delivery_fee: nextDeliveryFee.toFixed(2),
      total_amount: nextTotal.toFixed(2),
    });

    await order.save({ transaction });
    await transaction.commit();

    return await trackOrderService({
      tracking_code: order.tracking_code,
      ...(user ? { user } : { phone: order.phone }),
    });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
};
