export function notFound(req, res) {
  res.status(404).json({ error: 'Route not found' });
}

// express knows this is the error handler because it has 4 params
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  const status = err.status || 500;
  if (status >= 500) {
    console.error(err);
    // don't leak internal details to the client
    return res.status(status).json({ error: 'Something went wrong' });
  }
  res.status(status).json({ error: err.message });
}
