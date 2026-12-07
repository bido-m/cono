import { Op } from "sequelize";
import { branchModel } from "../../DB/Models/branch.model.js";
import { deliveryZoneModel } from "../../DB/Models/deliveryZone.model.js";
import { categoryModel } from "../../DB/Models/category.model.js";
import { productModel } from "../../DB/Models/product.model.js";
import { sizeModel } from "../../DB/Models/size.model.js";
import productService from "../product/product.service.js";
import discountService from "../discount/discount.service.js";
import {
  cancelOrderByCustomerService,
  createOrderService,
  getAllOrdersService,
  previewOrderService,
  trackOrderService,
  updateOrderService,
  updateOrderStatusService,
} from "../order/order.service.js";
import {
  createOrderSchema,
  updateOrderAiSchema,
} from "../order/order.validation.js";
import {
  cancelComplaintByCustomerService,
  createComplaintService,
  getComplaintsService,
  trackComplaintService,
  updateComplaintByCustomerService,
  updateComplaintService,
} from "../complaint/complaint.service.js";
import { withCache } from "../../utils/ttlCache.js";

const TOOL_CACHE_TTL_MS = 45_000;
const ORDER_SOURCES = ["web", "whatsapp", "messenger", "instagram", "in_branch"];
const COMPLAINT_SOURCES = ["web", "whatsapp", "messenger", "instagram"];

const isUuid = (val) =>
  typeof val === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

const resolveSource = (channel, allowed, fallback = "web") =>
  allowed.includes(channel) ? channel : fallback;

const ARABIC_DIGITS_MAP = {
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
  "۰": "0",
  "۱": "1",
  "۲": "2",
  "۳": "3",
  "۴": "4",
  "۵": "5",
  "۶": "6",
  "۷": "7",
  "۸": "8",
  "۹": "9",
};

/**
 * Normalizes voice-transcribed or formatted Egyptian phones (Arabic digits, spaces, +20 / 0020).
 */
export const normalizeEgyptianPhone = (raw) => {
  if (raw == null) return raw;
  let cleaned = String(raw)
    .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGITS_MAP[ch] || ch)
    .replace(/[\s\-().]/g, "");
  if (cleaned.startsWith("+20")) cleaned = `0${cleaned.slice(3)}`;
  else if (cleaned.startsWith("0020")) cleaned = `0${cleaned.slice(4)}`;
  else if (cleaned.startsWith("20") && cleaned.length === 12 && cleaned[2] === "1") {
    cleaned = `0${cleaned.slice(2)}`;
  }
  return cleaned;
};

const formatSizes = (sizes = []) =>
  sizes
    .filter((s) => s.is_available !== false)
    .map((s) => ({
      product_size_id: s.product_size?.id,
      size_name: s.size_name,
      price: Number(s.product_size?.price),
    }));

const formatOrderSummary = (order, includePrivate = false) => ({
  tracking_code: order.tracking_code,
  ...(includePrivate && {
    order_id: order.id,
    phone: order.phone,
  }),
  customer_name: order.full_name,
  reserve_phone: order.reserve_phone || undefined,
  address_details: order.address_details || undefined,
  order_status: order.order_status,
  order_type: order.order_type,
  source: order.source,
  branch_id: order.branch_id,
  branch: order.branch?.name || undefined,
  delivery_zone_id: order.delivery_zone_id || null,
  delivery_zone: order.deliveryZone?.name || undefined,
  estimated_delivery_minutes: order.deliveryZone?.delivery_time || undefined,
  kitchen_notes: order.kitchen_notes || undefined,
  subtotal: Number(order.subtotal),
  discount_amount: Number(order.discount_amount),
  delivery_fee: Number(order.delivery_fee),
  total_amount: Number(order.total_amount),
  created_at: order.createdAt,
  ...(order.items && {
    items: order.items.map((item) => ({
      product_id: item.product_id,
      product_size_id: item.product_size_id,
      discount_id: item.discount_id || null,
      product_name: item.product_name,
      size_name: item.size_name,
      quantity: item.quantity,
      total_price: Number(item.total_price),
      additions: (item.additions || []).map((a) => ({
        addition_id: a.addition_id,
        name: a.addition_name,
        quantity: a.quantity,
        price: Number(a.price),
      })),
    })),
  }),
});

const formatComplaintSummary = (complaint, includePrivate = false) => ({
  ticket_code: complaint.ticket_code,
  ...(includePrivate && {
    complaint_id: complaint.id,
    customer_name: complaint.customer_name,
    phone: complaint.phone,
    source: complaint.source,
  }),
  status: complaint.status,
  priority: complaint.priority,
  category: complaint.category,
  description: complaint.description,
  resolution_note: complaint.resolution_note || null,
  branch: complaint.branch?.name || undefined,
  order_tracking_code: complaint.order?.tracking_code || undefined,
  created_at: complaint.createdAt,
});

const orderItemsParameterSchema = {
  type: "array",
  description: "List of items to order.",
  items: {
    type: "object",
    properties: {
      product_id: { type: "string", description: "Product UUID from search_menu." },
      product_size_id: {
        type: "string",
        description: "Product size UUID (product_size_id from search_menu).",
      },
      quantity: { type: "integer", description: "Quantity (1 to 100)." },
      discount_id: { type: "string", description: "Optional active discount UUID." },
      additions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            addition_id: {
              type: "string",
              description: "Addition UUID from get_product_details.",
            },
            quantity: { type: "integer", description: "Quantity (default 1)." },
          },
          required: ["addition_id"],
        },
      },
    },
    required: ["product_id", "product_size_id", "quantity"],
  },
};

const restaurantTools = [
  // ======================== 1. DISCOVERY & MENU ========================
  {
    modes: ["customer", "admin"],
    declaration: {
      type: "function",
      name: "get_branches",
      description:
        "Get all branches with addresses, phones, map links, and whether each branch accepts orders.",
      parameters: { type: "object", properties: {} },
    },
    execute: async () =>
      withCache("tool:branches", TOOL_CACHE_TTL_MS, async () => {
        const branches = await branchModel.findAll({
          attributes: ["id", "name", "phone", "address", "map_url", "accept_order"],
          order: [["name", "ASC"]],
        });
        return branches.map((b) => b.toJSON());
      }),
  },

  {
    modes: ["customer", "admin"],
    declaration: {
      type: "function",
      name: "get_delivery_zones",
      description:
        "Get available delivery zones, delivery fees (EGP), and estimated delivery time (minutes).",
      parameters: {
        type: "object",
        properties: {
          branch_id: {
            type: "string",
            description: "Optional branch UUID from get_branches.",
          },
        },
      },
    },
    execute: async ({ branch_id } = {}) => {
      if (branch_id && !isUuid(branch_id)) {
        return { error: "branch_id must be a valid UUID from get_branches" };
      }
      return await withCache(
        `tool:zones:${branch_id || "all"}`,
        TOOL_CACHE_TTL_MS,
        async () => {
          const zones = await deliveryZoneModel.findAll({
            where: { is_available: true, ...(branch_id && { branch_id }) },
            attributes: ["id", "branch_id", "name", "price", "delivery_time"],
            order: [["name", "ASC"]],
          });
          return zones.map((z) => z.toJSON());
        },
      );
    },
  },

  {
    modes: ["customer", "admin"],
    declaration: {
      type: "function",
      name: "get_menu_media",
      description:
        "Call when the customer asks for the full menu. Sends menu PDF/images if configured, otherwise returns category names.",
      parameters: { type: "object", properties: {} },
    },
    execute: async (_args, context = {}) => {
      const media = context.businessConfig?.menu_media || [];
      if (media.length > 0) {
        context.attachments?.push(...media);
        return {
          sent_as_attachments: true,
          count: media.length,
          note: "Menu files/images are attached to your response. Invite the customer to pick an item or ask for details.",
        };
      }

      const categories = await categoryModel.findAll({
        attributes: ["id", "name", "branch_id"],
        order: [["name", "ASC"]],
      });
      return {
        sent_as_attachments: false,
        categories: categories.map((c) => c.toJSON()),
      };
    },
  },

  {
    modes: ["customer", "admin"],
    declaration: {
      type: "function",
      name: "get_categories",
      description: "Get available menu category names and IDs.",
      parameters: {
        type: "object",
        properties: {
          branch_id: {
            type: "string",
            description: "Optional branch UUID from get_branches.",
          },
        },
      },
    },
    execute: async ({ branch_id } = {}) => {
      if (branch_id && !isUuid(branch_id)) {
        return { error: "branch_id must be a valid UUID from get_branches" };
      }
      return await withCache(
        `tool:cats:${branch_id || "all"}`,
        TOOL_CACHE_TTL_MS,
        async () => {
          const categories = await categoryModel.findAll({
            where: branch_id ? { branch_id } : {},
            attributes: ["id", "name", "branch_id"],
            order: [["name", "ASC"]],
          });
          return categories.map((c) => c.toJSON());
        },
      );
    },
  },

  {
    modes: ["customer", "admin"],
    declaration: {
      type: "function",
      name: "search_menu",
      description:
        "Search available products by keyword, category_id, or branch_id (max 10 results with sizes and prices in EGP).",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Short search keyword in Arabic or English.",
          },
          category_id: {
            type: "string",
            description: "Optional category UUID from get_categories.",
          },
          branch_id: {
            type: "string",
            description: "Optional branch UUID from get_branches.",
          },
          limit: { type: "integer", description: "Max items (1 to 10)." },
        },
      },
    },
    execute: async ({ query, category_id, branch_id, limit } = {}) => {
      if (category_id && !isUuid(category_id)) {
        return { error: "category_id must be a valid UUID from get_categories" };
      }
      if (branch_id && !isUuid(branch_id)) {
        return { error: "branch_id must be a valid UUID from get_branches" };
      }

      const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 10);
      const keyword = query?.trim();
      const cacheKey = `tool:search:${keyword || ""}:${category_id || ""}:${branch_id || ""}:${safeLimit}`;

      return await withCache(cacheKey, TOOL_CACHE_TTL_MS, async () => {
        const where = { is_available: true };

        if (category_id) {
          where.category_id = category_id;
        } else if (branch_id) {
          const branchCats = await categoryModel.findAll({
            where: { branch_id },
            attributes: ["id"],
          });
          where.category_id = { [Op.in]: branchCats.map((c) => c.id) };
        }

        if (keyword) {
          where[Op.or] = [
            { product_name: { [Op.iLike]: `%${keyword}%` } },
            { description: { [Op.iLike]: `%${keyword}%` } },
          ];
        }

        const products = await productModel.findAll({
          where,
          include: [
            { model: categoryModel, as: "category", attributes: ["id", "name"] },
            {
              model: sizeModel,
              as: "sizes",
              attributes: ["id", "size_name", "is_available"],
              through: { attributes: ["id", "price"] },
            },
          ],
          limit: safeLimit,
          order: [["product_name", "ASC"]],
        });

        return products.map((p) => ({
          product_id: p.id,
          name: p.product_name,
          category: p.category?.name,
          description: p.description,
          sizes: formatSizes(p.sizes),
        }));
      });
    },
  },

  {
    modes: ["customer", "admin"],
    declaration: {
      type: "function",
      name: "get_product_details",
      description:
        "Get additions/toppings and active discounts for one product by its UUID.",
      parameters: {
        type: "object",
        properties: {
          product_id: {
            type: "string",
            description: "Required product UUID from search_menu.",
          },
        },
        required: ["product_id"],
      },
    },
    execute: async ({ product_id } = {}) => {
      if (!isUuid(product_id)) {
        return { error: "product_id must be a valid UUID from search_menu" };
      }
      return await withCache(`tool:prod:${product_id}`, TOOL_CACHE_TTL_MS, async () => {
        const product = await productService.getProductById(product_id);
        const discounts = [
          ...(product.discounts || []),
          ...(product.category?.discounts || []),
        ];
        return {
          product_id: product.id,
          name: product.product_name,
          is_available: product.is_available,
          sizes: formatSizes(product.sizes),
          additions: (product.additions || [])
            .filter((a) => a.is_available !== false)
            .map((a) => ({
              addition_id: a.id,
              name: a.name,
              price: Number(a.product_addition?.price || 0),
            })),
          discounts: discounts.map((d) => ({
            discount_id: d.id,
            name: d.name,
            type: d.type,
            value: Number(d.value),
          })),
        };
      });
    },
  },

  {
    modes: ["customer", "admin"],
    declaration: {
      type: "function",
      name: "get_active_discounts",
      description: "Get all currently active discounts and offers.",
      parameters: { type: "object", properties: {} },
    },
    execute: async () =>
      withCache("tool:discounts", TOOL_CACHE_TTL_MS, async () => {
        const discounts = await discountService.getActiveDiscounts();
        return discounts.map((d) => ({
          discount_id: d.id,
          name: d.name,
          type: d.type,
          value: Number(d.value),
          category: d.category?.name,
          product: d.product?.product_name || "All products in category",
          ends_at: d.ends_at,
        }));
      }),
  },

  // ======================== 2. ORDERS (PREVIEW, CREATE, TRACK, CANCEL) ========================
  {
    modes: ["customer", "admin"],
    declaration: {
      type: "function",
      name: "preview_order",
      description:
        "Calculate exact server-side subtotal, discounts, delivery_fee, and total_amount BEFORE asking customer confirmation. Never calculate totals manually.",
      parameters: {
        type: "object",
        properties: {
          branch_id: { type: "string", description: "Branch UUID." },
          order_type: { type: "string", enum: ["delivery", "pickup"] },
          delivery_zone_id: {
            type: "string",
            description: "Required when order_type is delivery.",
          },
          address_details: {
            type: "string",
            description: "Optional during preview.",
          },
          items: orderItemsParameterSchema,
        },
        required: ["branch_id", "order_type", "items"],
      },
    },
    execute: async (args = {}) => {
      if (!isUuid(args.branch_id)) {
        return { error: "branch_id must be a valid UUID from get_branches" };
      }
      if (args.order_type === "delivery" && !isUuid(args.delivery_zone_id)) {
        return { error: "delivery_zone_id must be a valid UUID from get_delivery_zones" };
      }
      return await previewOrderService({
        ...args,
        address_details:
          args.address_details ||
          (args.order_type === "delivery" ? "Pending customer address" : null),
      });
    },
  },

  {
    modes: ["customer", "admin"],
    declaration: {
      type: "function",
      name: "create_order",
      description:
        "Create the final order ONLY AFTER showing the preview_order summary and receiving explicit customer confirmation. Returns tracking_code.",
      parameters: {
        type: "object",
        properties: {
          confirmed_by_customer: {
            type: "boolean",
            description:
              "Must be true ONLY after customer explicitly confirmed the order summary.",
          },
          branch_id: { type: "string", description: "Branch UUID." },
          order_type: { type: "string", enum: ["delivery", "pickup"] },
          full_name: { type: "string", description: "Customer full name." },
          phone: {
            type: "string",
            description: "Egyptian mobile number matching ^01[0125][0-9]{8}$.",
          },
          reserve_phone: { type: "string", description: "Optional backup Egyptian phone." },
          delivery_zone_id: {
            type: "string",
            description: "Required UUID when order_type is delivery.",
          },
          address_details: {
            type: "string",
            description: "Required full address when order_type is delivery.",
          },
          kitchen_notes: { type: "string", description: "Optional kitchen notes." },
          items: orderItemsParameterSchema,
        },
        required: [
          "confirmed_by_customer",
          "branch_id",
          "order_type",
          "full_name",
          "phone",
          "items",
        ],
      },
    },
    execute: async (args = {}, context = {}) => {
      if (args.confirmed_by_customer !== true) {
        return {
          error:
            "Order was NOT placed. Show the preview_order summary first and ask the customer to confirm before setting confirmed_by_customer=true.",
        };
      }

      const { confirmed_by_customer: _ignored, ...rawPayload } = args;
      rawPayload.source = resolveSource(context.channel, ORDER_SOURCES, "web");
      if (rawPayload.phone) rawPayload.phone = normalizeEgyptianPhone(rawPayload.phone);
      if (rawPayload.reserve_phone) {
        rawPayload.reserve_phone = normalizeEgyptianPhone(rawPayload.reserve_phone);
      }

      const { error, value } = createOrderSchema.body.validate(rawPayload, {
        abortEarly: false,
        convert: true,
      });
      if (error) {
        return { error: error.details.map((d) => d.message).join(" | ") };
      }

      const order = await createOrderService(value);
      return {
        tracking_code: order.tracking_code,
        order_id: order.id,
        order_status: order.order_status,
        order_type: order.order_type,
        source: order.source,
        subtotal: Number(order.subtotal),
        discount_amount: Number(order.discount_amount),
        delivery_fee: Number(order.delivery_fee),
        total_amount: Number(order.total_amount),
      };
    },
  },

  {
    modes: ["customer", "admin"],
    declaration: {
      type: "function",
      name: "track_order",
      description:
        "Track an order status and details. Customers MUST provide BOTH tracking_code (e.g. ORD-1001) and registered phone number. Admins can provide tracking_code or phone.",
      parameters: {
        type: "object",
        properties: {
          tracking_code: {
            type: "string",
            description: "Order tracking code such as ORD-1001 or 1001.",
          },
          phone: {
            type: "string",
            description: "Customer phone number registered with the order.",
          },
        },
      },
    },
    execute: async ({ tracking_code, phone } = {}, context = {}) => {
      const isAdmin = context.mode === "admin" && Boolean(context.user);
      const order = await trackOrderService({
        tracking_code,
        phone: normalizeEgyptianPhone(phone),
        user: isAdmin ? context.user : null,
      });
      return formatOrderSummary(order, isAdmin);
    },
  },

  {
    modes: ["customer", "admin"],
    declaration: {
      type: "function",
      name: "update_order",
      description:
        "Modify an existing order IN PLACE (address, delivery_zone_id, order_type, full_name, reserve_phone, kitchen_notes, or full items list) while its status is still 'received', preserving the same tracking_code. NEVER cancel+create a new order when editing is requested. For partial address/note edits omit items; when adding/removing/changing items call track_order first and pass the updated complete items array.",
      parameters: {
        type: "object",
        properties: {
          tracking_code: { type: "string", description: "Order tracking code (e.g. ORD-1001)." },
          order_id: { type: "string", description: "Admin only: Order UUID if tracking_code omitted." },
          phone: { type: "string", description: "Required for customers: registered phone number." },
          full_name: { type: "string" },
          reserve_phone: { type: "string" },
          branch_id: { type: "string", description: "Only if changing branch (requires new items)." },
          order_type: { type: "string", enum: ["delivery", "pickup"] },
          delivery_zone_id: { type: "string" },
          address_details: { type: "string" },
          kitchen_notes: { type: "string" },
          items: orderItemsParameterSchema,
        },
      },
    },
    execute: async (args = {}, context = {}) => {
      const isAdmin = context.mode === "admin" && Boolean(context.user);
      const normalizedArgs = {
        ...args,
        ...(args.phone !== undefined && { phone: normalizeEgyptianPhone(args.phone) }),
        ...(args.reserve_phone && {
          reserve_phone: normalizeEgyptianPhone(args.reserve_phone),
        }),
      };

      const { error, value } = updateOrderAiSchema.validate(normalizedArgs, {
        abortEarly: false,
        convert: true,
      });
      if (error) {
        return { error: error.details.map((d) => d.message).join(" | ") };
      }

      const updated = await updateOrderService({
        ...value,
        user: isAdmin ? context.user : null,
      });
      return formatOrderSummary(updated, isAdmin);
    },
  },

  {
    modes: ["customer", "admin"],
    declaration: {
      type: "function",
      name: "cancel_order",
      description:
        "Cancel a customer order ONLY when the customer wants to cancel it completely (not edit it), and only while status is 'received'. Requires both tracking_code and registered phone.",
      parameters: {
        type: "object",
        properties: {
          tracking_code: { type: "string", description: "Order tracking code (e.g. ORD-1001)." },
          phone: { type: "string", description: "Registered customer phone number." },
        },
        required: ["tracking_code", "phone"],
      },
    },
    execute: async ({ tracking_code, phone } = {}) => {
      const order = await cancelOrderByCustomerService({
        tracking_code,
        phone: normalizeEgyptianPhone(phone),
      });
      return {
        tracking_code: order.tracking_code,
        order_status: order.order_status,
        message: "Order cancelled successfully",
      };
    },
  },

  // ======================== 3. COMPLAINTS & ESCALATION ========================
  {
    modes: ["customer", "admin"],
    declaration: {
      type: "function",
      name: "create_complaint",
      description:
        "Register an official customer complaint and return a ticket_code (CMP-...). Set priority='urgent' for spoiled food, health safety, payment issues, or severe anger.",
      parameters: {
        type: "object",
        properties: {
          customer_name: { type: "string", description: "Customer name." },
          phone: { type: "string", description: "Customer contact phone number." },
          category: {
            type: "string",
            description:
              "Short category slug (e.g. food_quality, missing_item, late_delivery, wrong_order, staff_behavior, billing, other).",
          },
          priority: {
            type: "string",
            enum: ["low", "medium", "high", "urgent"],
          },
          description: { type: "string", description: "Clear summary of the issue." },
          tracking_code: {
            type: "string",
            description: "Optional related order tracking code (e.g. ORD-1001).",
          },
          branch_id: {
            type: "string",
            description: "Optional branch UUID if known.",
          },
        },
        required: ["customer_name", "phone", "description"],
      },
    },
    execute: async (args = {}, context = {}) => {
      if (args.branch_id && !isUuid(args.branch_id)) {
        return { error: "branch_id must be a valid UUID" };
      }
      const complaint = await createComplaintService({
        ...args,
        phone: normalizeEgyptianPhone(args.phone),
        source: resolveSource(context.channel, COMPLAINT_SOURCES, "web"),
      });
      return {
        ticket_code: complaint.ticket_code,
        status: complaint.status,
        priority: complaint.priority,
        category: complaint.category,
      };
    },
  },

  {
    modes: ["customer", "admin"],
    declaration: {
      type: "function",
      name: "track_complaint",
      description:
        "Track complaint status and management resolution note. Customers MUST provide BOTH ticket_code (e.g. CMP-1001) and phone.",
      parameters: {
        type: "object",
        properties: {
          ticket_code: {
            type: "string",
            description: "Complaint ticket code such as CMP-1001 or 1001.",
          },
          phone: { type: "string", description: "Customer phone registered with complaint." },
        },
      },
    },
    execute: async ({ ticket_code, phone } = {}, context = {}) => {
      const isAdmin = context.mode === "admin" && Boolean(context.user);
      const complaint = await trackComplaintService({
        ticket_code,
        phone: normalizeEgyptianPhone(phone),
        user: isAdmin ? context.user : null,
      });
      return formatComplaintSummary(complaint, isAdmin);
    },
  },

  {
    modes: ["customer"],
    declaration: {
      type: "function",
      name: "update_complaint",
      description:
        "Update or add extra details to an active customer complaint before it is resolved/closed. If appending new details to an existing complaint, call track_complaint first and pass the combined complaint text in the customer's language. Requires ticket_code and registered phone.",
      parameters: {
        type: "object",
        properties: {
          ticket_code: { type: "string", description: "Complaint ticket code (e.g. CMP-1001)." },
          phone: { type: "string", description: "Registered customer phone." },
          description: {
            type: "string",
            description:
              "Actual complaint text in the customer's language (old + new details). Never use placeholder text.",
          },
          category: { type: "string", description: "Optional updated category slug." },
          tracking_code: { type: "string", description: "Optional order code (ORD-...) to link." },
        },
        required: ["ticket_code", "phone"],
      },
    },
    execute: async ({ ticket_code, phone, description, category, tracking_code } = {}) => {
      const updated = await updateComplaintByCustomerService({
        ticket_code,
        phone: normalizeEgyptianPhone(phone),
        description,
        category,
        tracking_code,
      });
      return formatComplaintSummary(updated, false);
    },
  },

  {
    modes: ["customer"],
    declaration: {
      type: "function",
      name: "cancel_complaint",
      description:
        "Close/cancel a customer complaint when the customer asks to withdraw or cancel it. Requires ticket_code and registered phone.",
      parameters: {
        type: "object",
        properties: {
          ticket_code: { type: "string", description: "Complaint ticket code (e.g. CMP-1001)." },
          phone: { type: "string", description: "Registered customer phone." },
          reason: { type: "string", description: "Optional cancellation reason." },
        },
        required: ["ticket_code", "phone"],
      },
    },
    execute: async ({ ticket_code, phone, reason } = {}) => {
      const closed = await cancelComplaintByCustomerService({
        ticket_code,
        phone: normalizeEgyptianPhone(phone),
        reason,
      });
      return {
        ticket_code: closed.ticket_code,
        status: closed.status,
        resolution_note: closed.resolution_note,
      };
    },
  },

  {
    modes: ["customer"],
    declaration: {
      type: "function",
      name: "request_human_handoff",
      description:
        "Escalate conversation to a human agent ONLY in extreme cases: customer explicitly insists on speaking to a human/manager, or urgent critical incident (spoiled food/health issue/payment dispute). Register urgent complaint first if applicable.",
      parameters: {
        type: "object",
        properties: {
          reason: { type: "string", description: "Short reason for escalation." },
          urgency: { type: "string", enum: ["high", "urgent"] },
        },
        required: ["reason"],
      },
    },
    execute: async ({ reason, urgency = "high" } = {}, context = {}) => {
      context.handoff = { requested: true, reason, urgency };
      return {
        escalated: true,
        urgency,
        note: "Human handoff flagged. Reassure the customer politely that a customer service specialist will take over shortly.",
      };
    },
  },

  // ======================== 4. ADMIN / MODERATOR TOOLS ONLY ========================
  {
    modes: ["admin"],
    declaration: {
      type: "function",
      name: "admin_get_orders",
      description:
        "List orders with optional filters (status, source channel, order_type, branch_id, phone, tracking_code). Admin/Manager only.",
      parameters: {
        type: "object",
        properties: {
          status: {
            type: "string",
            enum: ["received", "in preparation", "out for delivery", "delivered", "cancelled"],
          },
          source: { type: "string", enum: ORDER_SOURCES },
          order_type: { type: "string", enum: ["delivery", "pickup"] },
          branch_id: { type: "string" },
          phone: { type: "string" },
          tracking_code: { type: "string" },
          limit: { type: "integer", description: "Max rows (default 20, max 50)." },
        },
      },
    },
    execute: async (args = {}, context = {}) => {
      if (!context.user) return { error: "Authenticated staff user required" };
      const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50);
      const query = {
        ...args,
        ...(args.phone && { phone: normalizeEgyptianPhone(args.phone) }),
        page: 1,
        limit,
      };
      const data = await getAllOrdersService({
        user: context.user,
        query,
      });
      return {
        total_count: data.count,
        orders: data.rows.map((o) => formatOrderSummary(o, true)),
      };
    },
  },

  {
    modes: ["admin"],
    declaration: {
      type: "function",
      name: "admin_update_order_status",
      description:
        "Update order status by tracking_code (e.g. ORD-1001) or order_id UUID. Admin/Manager only.",
      parameters: {
        type: "object",
        properties: {
          tracking_code: { type: "string", description: "Order tracking code like ORD-1001." },
          order_id: { type: "string", description: "Order UUID if tracking_code not provided." },
          status: {
            type: "string",
            enum: ["received", "in preparation", "out for delivery", "delivered", "cancelled"],
          },
        },
        required: ["status"],
      },
    },
    execute: async ({ tracking_code, order_id, status } = {}, context = {}) => {
      if (!context.user) return { error: "Authenticated staff user required" };

      let targetId = order_id;
      if (!targetId && tracking_code) {
        const order = await trackOrderService({ tracking_code, user: context.user });
        targetId = order.id;
      }
      if (!isUuid(targetId)) {
        return { error: "Provide a valid tracking_code or order_id UUID" };
      }

      const updated = await updateOrderStatusService({
        id: targetId,
        status,
        user: context.user,
      });
      return {
        tracking_code: updated.tracking_code,
        order_status: updated.order_status,
      };
    },
  },

  {
    modes: ["admin"],
    declaration: {
      type: "function",
      name: "admin_get_complaints",
      description:
        "List customer complaints with optional filters (status, priority, source, branch_id). Admin/Manager only.",
      parameters: {
        type: "object",
        properties: {
          status: {
            type: "string",
            enum: ["open", "in_review", "resolved", "escalated", "closed"],
          },
          priority: { type: "string", enum: ["low", "medium", "high", "urgent"] },
          source: { type: "string", enum: COMPLAINT_SOURCES },
          branch_id: { type: "string" },
          limit: { type: "integer", description: "Max rows (default 20, max 50)." },
        },
      },
    },
    execute: async (args = {}, context = {}) => {
      if (!context.user) return { error: "Authenticated staff user required" };
      const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50);
      const data = await getComplaintsService({
        user: context.user,
        query: { ...args, page: 1, limit },
      });
      return {
        total_count: data.count,
        complaints: data.rows.map((c) => formatComplaintSummary(c, true)),
      };
    },
  },

  {
    modes: ["admin"],
    declaration: {
      type: "function",
      name: "admin_update_complaint",
      description:
        "Update a complaint status, priority, or resolution_note by ticket_code (CMP-1001) or complaint_id UUID. Admin/Manager only.",
      parameters: {
        type: "object",
        properties: {
          ticket_code: { type: "string", description: "Ticket code like CMP-1001." },
          complaint_id: { type: "string", description: "Complaint UUID if ticket_code omitted." },
          status: {
            type: "string",
            enum: ["open", "in_review", "resolved", "escalated", "closed"],
          },
          priority: { type: "string", enum: ["low", "medium", "high", "urgent"] },
          resolution_note: { type: "string", description: "Resolution summary for customer/team." },
        },
      },
    },
    execute: async (
      { ticket_code, complaint_id, status, priority, resolution_note } = {},
      context = {},
    ) => {
      if (!context.user) return { error: "Authenticated staff user required" };
      if (complaint_id && !isUuid(complaint_id)) {
        return { error: "complaint_id must be a valid UUID" };
      }
      const updated = await updateComplaintService({
        id: complaint_id,
        ticket_code,
        status,
        priority,
        resolution_note,
        user: context.user,
      });
      return formatComplaintSummary(updated, true);
    },
  },
];

// قاموس حزم الأدوات حسب نوع النشاط (سهل إضافة clinic أو hospital لاحقاً)
const TOOL_PACKS = {
  restaurant: restaurantTools,
};

export const getToolDeclarations = (
  businessType = "restaurant",
  mode = "customer",
) => {
  const pack = TOOL_PACKS[businessType] || [];
  return pack
    .filter((tool) => tool.modes.includes(mode))
    .map((tool) => tool.declaration);
};

export const executeTool = async (name, args = {}, context = {}) => {
  const { businessType = "restaurant", mode = "customer" } = context;
  const pack = TOOL_PACKS[businessType] || [];
  const tool = pack.find(
    (t) => t.declaration.name === name && t.modes.includes(mode),
  );

  if (!tool) {
    return { error: `Tool "${name}" is not available or not permitted` };
  }

  try {
    return await tool.execute(args || {}, context);
  } catch (error) {
    return { error: error.message || "Failed to execute tool" };
  }
};
