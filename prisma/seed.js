import bcrypt from 'bcryptjs';
import { prisma } from '../src/db.js';

// demo password, it is also written in the README for the reviewer
const PASSWORD = 'Demo@1234';

// everything uses upsert, so running the seed twice does not make duplicates
async function seedUser({ email, ...data }) {
  return prisma.user.upsert({
    where: { email },
    update: data,
    create: { email, ...data },
  });
}

async function seedDoctor({ user, specialty, schedule }) {
  const doctorUser = await seedUser({ ...user, role: 'doctor' });
  const doctor = await prisma.doctorProfile.upsert({
    where: { userId: doctorUser.id },
    update: { specialty },
    create: { userId: doctorUser.id, specialty },
  });

  for (const { branchId, weekdays, startTime, endTime, slotMinutes } of schedule) {
    for (const weekday of weekdays) {
      const key = { doctorId: doctor.id, weekday, startTime };
      const data = { branchId, endTime, slotMinutes, isActive: true };
      await prisma.doctorAvailability.upsert({
        where: { doctorId_weekday_startTime: key },
        update: data,
        create: { ...key, ...data },
      });
    }
  }
}

async function main() {
  const passwordHash = await bcrypt.hash(PASSWORD, 10);

  const branchData = [
    { name: 'Dhanmondi', address: 'Road 27, Dhanmondi, Dhaka', phone: '+8801700000001' },
    { name: 'Uttara', address: 'Sector 7, Uttara, Dhaka', phone: '+8801700000002' },
  ];
  const [dhanmondi, uttara] = await Promise.all(
    branchData.map((b) => prisma.branch.upsert({ where: { name: b.name }, update: b, create: b })),
  );

  await seedUser({ email: 'patient@healthconnect.dev', name: 'Nusrat Jahan', phone: '+8801711000001', role: 'patient', passwordHash });
  await seedUser({ email: 'patient2@healthconnect.dev', name: 'Imran Hossain', phone: '+8801711000002', role: 'patient', passwordHash });
  await seedUser({ email: 'reception@healthconnect.dev', name: 'Sadia Islam', phone: '+8801711000003', role: 'receptionist', branchId: dhanmondi.id, passwordHash });
  await seedUser({ email: 'admin@healthconnect.dev', name: 'Admin User', phone: '+8801711000004', role: 'admin', passwordHash });

  const everyDay = [0, 1, 2, 3, 4, 5, 6];

  // works every day, so the demo always has free slots
  await seedDoctor({
    user: { email: 'doctor@healthconnect.dev', name: 'Dr. Arif Rahman', phone: '+8801711000005', passwordHash },
    specialty: 'Cardiology',
    schedule: [{ branchId: dhanmondi.id, weekdays: everyDay, startTime: '09:00', endTime: '21:00', slotMinutes: 20 }],
  });
  await seedDoctor({
    user: { email: 'doctor2@healthconnect.dev', name: 'Dr. Farhana Akter', phone: '+8801711000006', passwordHash },
    specialty: 'Dermatology',
    schedule: [
      { branchId: dhanmondi.id, weekdays: [0, 2, 4], startTime: '10:00', endTime: '14:00', slotMinutes: 15 },
      { branchId: uttara.id, weekdays: [1, 3], startTime: '16:00', endTime: '20:00', slotMinutes: 15 },
    ],
  });
  await seedDoctor({
    user: { email: 'doctor3@healthconnect.dev', name: 'Dr. Kamal Uddin', phone: '+8801711000007', passwordHash },
    specialty: 'General Medicine',
    schedule: [{ branchId: uttara.id, weekdays: everyDay, startTime: '10:00', endTime: '18:00', slotMinutes: 15 }],
  });

  console.log('Seed done');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
