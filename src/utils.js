class HttpError extends Error {
  constructor(status, message, errors) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

const asyncH = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const re = {
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  time: /^([01]\d|2[0-3]):[0-5]\d$/,
  date: /^\d{4}-\d{2}-\d{2}$/,
};

/** Lempar 400 jika objek errors berisi pesan kesalahan per field. */
function assertValid(errors) {
  if (Object.keys(errors).length) throw new HttpError(400, 'Data tidak valid', errors);
}

const str = (v) => (typeof v === 'string' ? v.trim() : '');

module.exports = { HttpError, asyncH, re, assertValid, str };
