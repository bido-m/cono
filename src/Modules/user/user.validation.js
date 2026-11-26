import Joi from "joi";

export const changeBranchSchema = {
  params: Joi.object({
    id: Joi.string().uuid().required(),
  }),
  body: Joi.object({
    branch_id: Joi.string().uuid().required().messages({
      "any.required": "branch_id is required",
      "string.guid": "branch_id must be a valid UUID",
    }),
  }),
};

export const updateUserSchema = {
  params: Joi.object({
    id: Joi.string().uuid().required(),
  }),
  body: Joi.object({
    first_name: Joi.string().trim().min(2).max(50),
    last_name: Joi.string().trim().min(2).max(50),
    phone: Joi.string().trim().pattern(/^01[0125][0-9]{8}$/).messages({
      "string.pattern.base": "Invalid Egyptian phone number format",
    }),
    email: Joi.string().trim().email(),
  }).min(1).messages({
    "object.min": "You must provide at least one field to update!",
  }),
};
