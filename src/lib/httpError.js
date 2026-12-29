// error with a status code, the error handler turns it into a response
export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}
