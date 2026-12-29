import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../src/db.js';
import { computeEnd, dhakaDate, dhakaTime } from '../src/lib/time.js';

export const PASSWORD = 'secret123';
const passwordHash = bcrypt.hashSync(PASSWORD, 4); // low cost, so tests are fast

export const auth = (user) => ({
  Authorization: `Bearer ${jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET)}`,
});

export async function resetDb() {
  await prisma.$executeRaw`TRUNCATE users, branches, doctor_profiles, doctor_availability,
    appointments, queue_state, notifications, audit_logs CASCADE`;
}

export const makeUser = (name, role = 'patient', extra = {}) =>
  prisma.user.create({ data: { name, role, email: `${name}@test.dev`, passwordHash, ...extra } });

// one branch and one doctor who works every day 09:00-12:00 with 20 minute slots
export async function makeClinic() {
  const branch = await prisma.branch.create({ data: { name: 'Dhanmondi', address: 'Dhaka' } });
  const doctorUser = await makeUser('doctor', 'doctor');
  const doctor = await prisma.doctorProfile.create({ data: { userId: doctorUser.id, specialty: 'Cardiology' } });
  await prisma.doctorAvailability.createMany({
    data: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      doctorId: doctor.id,
      branchId: branch.id,
      weekday,
      startTime: '09:00',
      endTime: '12:00',
      slotMinutes: 20,
    })),
  });
  const [patient1, patient2, reception] = await Promise.all([
    makeUser('patient1'),
    makeUser('patient2'),
    makeUser('reception', 'receptionist', { branchId: branch.id }),
  ]);
  return { branch, doctorUser, doctor, patient1, patient2, reception };
}

export const tomorrow = () => dhakaDate(new Date(Date.now() + 24 * 60 * 60 * 1000));
export const tomorrowAt = (time) => dhakaTime(tomorrow(), time).toISOString();

// saved directly, because the api can't book a time that already passed today
export function makeTodayAppointment(clinic, patient, minute = 0) {
  const scheduledStart = computeEnd(dhakaTime(dhakaDate(), '00:00'), minute);
  return prisma.appointment.create({
    data: {
      doctorId: clinic.doctor.id,
      branchId: clinic.branch.id,
      patientId: patient.id,
      scheduledStart,
      scheduledEnd: computeEnd(scheduledStart, 20),
    },
  });
}
