export function validate(schema, source = "body") {
  return (req, _res, next) => {
    try {
      const parsed = schema.parse(req[source]);
      if (source === "query") {
        req.validatedQuery = parsed;
      } else if (source === "params") {
        req.validatedParams = parsed;
      } else {
        req.body = parsed;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
