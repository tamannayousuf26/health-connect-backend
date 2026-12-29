import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../../db.js';
import { httpError } from '../../lib/httpError.js';

// never select passwordHash here, this goes to the client
const publicUser = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  branchId: true,
  doctorProfile: { select: { id: true, specialty: true } },
};

function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '1d' });
}

export async function registerPatient({ name, email, phone, password }) {
  const passwordHash = await bcrypt.hash(password, 10);
  try {
    // role is fixed here, so nobody can sign up as admin or doctor
    const user = await prisma.user.create({
      data: { name, email, phone, passwordHash, role: 'patient' },
      select: publicUser,
    });
    return { token: signToken(user), user };
  } catch (e) {
    if (e.code === 'P2002') throw httpError(409, 'This email is already registered');
    throw e;
  }
}

export async function login({ email, password }) {
  const found = await prisma.user.findUnique({
    where: { email },
    select: { ...publicUser, passwordHash: true },
  });
  const ok = found && (await bcrypt.compare(password, found.passwordHash));
  // same message for both cases, so nobody can check which emails exist
  if (!ok) throw httpError(401, 'Wrong email or password');

  const { passwordHash, ...user } = found;
  return { token: signToken(user), user };
}

export async function getMe(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: publicUser });
  if (!user) throw httpError(401, 'Account not found');
  return user;
}
