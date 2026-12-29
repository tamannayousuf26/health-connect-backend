import { ZodError } from 'zod';

export function notFound(req, res) {
  res.status(404).json({ error: 'Route not found' });
}

// express knows this is the error handler because it has 4 params
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  // validation failed: send one message per field, so the form can show it
  if (err instanceof ZodError) {
    const fields = {};
    for (const issue of err.issues) fields[issue.path.join('.') || 'body'] ??= issue.message;
    return res.status(400).json({ error: 'Please check your input', fields });
  }

  const status = err.status || 500;
  if (status >= 500) {
    console.error(err);
    // don't leak internal details to the client
    return res.status(status).json({ error: 'Something went wrong' });
  }
  res.status(status).json({ error: err.message });
}
