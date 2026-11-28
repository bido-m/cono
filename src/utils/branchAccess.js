import { AppError } from "./AppError.js";

/**
 * Enforces branch scoping for branch_manager users while allowing full access for admins.
 * @param {object|undefined} user - Authenticated user object from req.user.
 * @param {string} targetBranchId - UUID of the branch owning the target resource.
 */
export const assertBranchAccess = (user, targetBranchId) => {
  if (!user || user.role === "admin") return;

  if (user.role === "branch_manager") {
    if (!user.branch_id || user.branch_id !== targetBranchId) {
      throw new AppError(403, "غير مصرح لك بالتعامل مع فرع آخر غير فرعك");
    }
  }
};

/**
 * Parses optional pagination parameters (`page`, `limit`) from query string.
 * @param {object} [query={}]
 * @returns {{ limit: number|undefined, offset: number|undefined, isPaginated: boolean }}
 */
export const parsePagination = (query = {}) => {
  const hasPage = query.page !== undefined;
  const hasLimit = query.limit !== undefined;
  if (!hasPage && !hasLimit) {
    return { limit: undefined, offset: undefined, isPaginated: false };
  }

  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  return {
    limit,
    offset: (page - 1) * limit,
    isPaginated: true,
  };
};
