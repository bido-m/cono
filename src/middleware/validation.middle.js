export const validationMiddle = (schema) => {
  return (req, res, next) => {
    const validationSources = ["body", "params", "query"];
    const errors = [];

    const hasSource = validationSources.some((source) => schema && schema[source]);

    if (!hasSource && schema && (schema.isJoi || typeof schema.validate === "function")) {
      const { error, value } = schema.validate(req.body, {
        abortEarly: false,
        convert: true,
      });

      if (error) {
        error.details.forEach((detail) => errors.push(detail.message));
      } else {
        req.body = value;
      }
    } else if (schema) {
      for (const source of validationSources) {
        if (schema[source]) {
          const { error, value } = schema[source].validate(req[source], {
            abortEarly: false,
            convert: true,
          });

          if (error) {
            error.details.forEach((detail) => errors.push(detail.message));
          } else if (source === "query") {
            // Express 5 defines req.query as a read-only getter on IncomingMessage
            Object.defineProperty(req, "query", {
              value,
              writable: true,
              enumerable: true,
              configurable: true,
            });
          } else {
            req[source] = value;
          }
        }
      }
    }

    if (errors.length > 0) {
      return res.status(400).json({
        message: "Validation Error",
        errors,
      });
    }

    next();
  };
};
