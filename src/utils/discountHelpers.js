import { Op } from "sequelize";

/**
 * Builds a Sequelize WHERE clause matching currently active discounts within their valid time window.
 * @param {Date} [now=new Date()]
 * @returns {object}
 */
export const buildActiveDiscountWhere = (now = new Date()) => ({
  is_active: true,
  [Op.and]: [
    {
      [Op.or]: [{ starts_at: null }, { starts_at: { [Op.lte]: now } }],
    },
    {
      [Op.or]: [{ ends_at: null }, { ends_at: { [Op.gte]: now } }],
    },
  ],
});

/**
 * Calculates the monetary discount deduction for a given base line amount.
 * Caps the deduction so it never exceeds baseAmount.
 * @param {object|null|undefined} discount
 * @param {number} baseAmount
 * @returns {number}
 */
export const calculateDiscountAmount = (discount, baseAmount) => {
  if (!discount || baseAmount <= 0) return 0;

  const value = Number(discount.value);
  if (!Number.isFinite(value) || value <= 0) return 0;

  const rawDiscount =
    discount.type === "percentage" ? (baseAmount * value) / 100 : value;

  return Math.min(baseAmount, Number(rawDiscount.toFixed(2)));
};
