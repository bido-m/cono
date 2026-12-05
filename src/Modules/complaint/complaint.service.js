import { complaintModel } from "../../DB/Models/complaint.model.js";
import { orderModel } from "../../DB/Models/order.model.js";
import { branchModel } from "../../DB/Models/branch.model.js";
import { AppError } from "../../utils/AppError.js";
import { assertBranchAccess, parsePagination } from "../../utils/branchAccess.js";
import {
  nextPrefixedCode,
  normalizePrefixedCode,
} from "../../utils/trackingCode.js";

const VALID_PRIORITIES = ["low", "medium", "high", "urgent"];
const VALID_STATUSES = ["open", "in_review", "resolved", "escalated", "closed"];

export const createComplaintService = async (payload = {}) => {
  const {
    customer_name,
    phone,
    category = "other",
    priority = "medium",
    description,
    tracking_code,
    branch_id,
    order_id,
    source = "web",
  } = payload;

  if (!customer_name || !phone || !description) {
    throw new AppError(400, "الاسم ورقم الهاتف ووصف الشكوى مطلوبين");
  }

  const cleanPhone = String(phone).trim();
  const safePriority = VALID_PRIORITIES.includes(priority) ? priority : "medium";
  let resolvedOrderId = order_id || null;
  let resolvedBranchId = branch_id || null;

  if (tracking_code && !resolvedOrderId) {
    const orderCode = normalizePrefixedCode(tracking_code, "ORD-");
    const matchedOrder = await orderModel.findOne({
      where: { tracking_code: orderCode, phone: cleanPhone },
      attributes: ["id", "branch_id"],
    });
    if (matchedOrder) {
      resolvedOrderId = matchedOrder.id;
      resolvedBranchId = resolvedBranchId || matchedOrder.branch_id;
    }
  }

  if (resolvedBranchId) {
    const existBranch = await branchModel.findByPk(resolvedBranchId, {
      attributes: ["id"],
    });
    if (!existBranch) {
      throw new AppError(404, "الفرع المحدد غير موجود");
    }
  }

  const ticket_code = await nextPrefixedCode("complaint_ticket_seq", "CMP-");

  return await complaintModel.create({
    ticket_code,
    branch_id: resolvedBranchId,
    order_id: resolvedOrderId,
    source,
    customer_name: String(customer_name).trim(),
    phone: cleanPhone,
    category: String(category).trim().slice(0, 50) || "other",
    priority: safePriority,
    description: String(description).trim(),
    status: safePriority === "urgent" ? "escalated" : "open",
  });
};

export const trackComplaintService = async ({ ticket_code, phone, user } = {}) => {
  const code = normalizePrefixedCode(ticket_code, "CMP-");
  const cleanPhone = phone ? String(phone).trim() : "";

  if (!user) {
    if (!code || !cleanPhone) {
      throw new AppError(400, "يرجى إدخال كود الشكوى ورقم الهاتف المسجل للمتابعة");
    }
  } else if (!code && !cleanPhone) {
    throw new AppError(400, "يرجى إدخال كود الشكوى أو رقم الهاتف");
  }

  const where = {};
  if (code) where.ticket_code = code;
  if (cleanPhone) where.phone = cleanPhone;
  if (user?.role === "branch_manager") {
    where.branch_id = user.branch_id;
  }

  const complaint = await complaintModel.findOne({
    where,
    include: [
      { model: branchModel, as: "branch", attributes: ["id", "name"] },
      {
        model: orderModel,
        as: "order",
        attributes: ["id", "tracking_code", "order_status"],
      },
    ],
    order: [["createdAt", "DESC"]],
  });

  if (!complaint) {
    throw new AppError(
      404,
      !user
        ? "لا توجد شكوى مطابقة لهذا الكود ورقم الهاتف"
        : "الشكوى غير موجودة",
    );
  }

  if (user && complaint.branch_id) {
    assertBranchAccess(user, complaint.branch_id);
  }

  return complaint;
};

export const getComplaintsService = async ({ user, query = {} } = {}) => {
  const { status, priority, source, category, branch_id } = query;
  const { limit, offset } = parsePagination(query);
  const where = {};

  if (user?.role === "branch_manager") {
    where.branch_id = user.branch_id;
  } else if (branch_id) {
    where.branch_id = branch_id;
  }

  if (status) where.status = status;
  if (priority) where.priority = priority;
  if (source) where.source = source;
  if (category) where.category = category;

  return await complaintModel.findAndCountAll({
    where,
    include: [
      { model: branchModel, as: "branch", attributes: ["id", "name"] },
      { model: orderModel, as: "order", attributes: ["id", "tracking_code"] },
    ],
    order: [["createdAt", "DESC"]],
    ...(limit !== undefined && { limit, offset }),
  });
};

export const updateComplaintService = async ({
  id,
  ticket_code,
  status,
  priority,
  resolution_note,
  user,
} = {}) => {
  const where = id
    ? { id }
    : ticket_code
      ? { ticket_code: normalizePrefixedCode(ticket_code, "CMP-") }
      : null;

  if (!where) {
    throw new AppError(400, "يرجى تحديد معرّف أو كود الشكوى");
  }

  const complaint = await complaintModel.findOne({ where });
  if (!complaint) throw new AppError(404, "الشكوى غير موجودة");

  if (complaint.branch_id) {
    assertBranchAccess(user, complaint.branch_id);
  }

  if (status !== undefined) {
    if (!VALID_STATUSES.includes(status)) {
      throw new AppError(400, "حالة الشكوى غير صالحة");
    }
    complaint.status = status;
  }
  if (priority !== undefined) {
    if (!VALID_PRIORITIES.includes(priority)) {
      throw new AppError(400, "درجة الأولوية غير صالحة");
    }
    complaint.priority = priority;
  }
  if (resolution_note !== undefined) {
    complaint.resolution_note = resolution_note;
  }

  if (!complaint.changed()) {
    throw new AppError(400, "لم يتم اكتشاف أي تغييرات جديدة");
  }

  await complaint.save();
  return complaint;
};
