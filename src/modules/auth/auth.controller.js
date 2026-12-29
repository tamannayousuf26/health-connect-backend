import { loginSchema, registerSchema } from './auth.schemas.js';
import * as authService from './auth.service.js';

// express 5 sends async errors to the error handler, so no try/catch needed
export async function register(req, res) {
  const body = registerSchema.parse(req.body);
  res.status(201).json(await authService.registerPatient(body));
}

export async function login(req, res) {
  const body = loginSchema.parse(req.body);
  res.json(await authService.login(body));
}

export async function me(req, res) {
  res.json({ user: await authService.getMe(req.user.id) });
}
