import Joi from "joi";

/**
 * Builds a Joi UUID validator with localized error messages.
 * @param {string} label - Field label used in validation messages.
 * @param {object} [options]
 * @param {boolean} [options.required=false]
 * @param {boolean} [options.nullable=false]
 * @param {string} [options.requiredMessage]
 * @returns {Joi.StringSchema}
 */
export const uuidField = (
  label,
  { required = false, nullable = false, requiredMessage } = {},
) => {
  let schema = Joi.string()
    .trim()
    .uuid()
    .messages({
      "string.base": `${label} يجب أن يكون نصاً`,
      "string.empty": `${label} لا يمكن أن يكون فارغاً`,
      "string.guid": `${label} يجب أن يكون UUID صالحاً`,
      ...(required && {
        "any.required": requiredMessage || `${label} مطلوب`,
      }),
    });

  if (nullable) {
    schema = schema.allow(null);
  }
  if (required) {
    schema = schema.required();
  }
  return schema;
};

/**
 * Builds a `{ params }` schema validating a single UUID route parameter.
 * @param {string} [paramName="id"]
 * @param {string} [label="المعرّف"]
 * @param {string} [requiredMessage]
 */
export const uuidParamSchema = (
  paramName = "id",
  label = "المعرّف",
  requiredMessage,
) => ({
  params: Joi.object({
    [paramName]: uuidField(label, { required: true, requiredMessage }),
  }),
});
