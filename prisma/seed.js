import bcrypt from 'bcryptjs';
import { prisma } from '../src/db.js';
import { computeEnd, dhakaDate, weekdayOf } from '../src/lib/time.js';
import { buildSlots } from '../src/modules/doctors/slots.js';

// demo password, it is also written in the README for the reviewer
const PASSWORD = 'Demo@1234';

// running the seed twice is safe, it does not make duplicates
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

  // the doctor may have changed the hours in the app, don't add a second schedule
  if (await prisma.doctorAvailability.count({ where: { doctorId: doctor.id } })) return doctor;

  await prisma.doctorAvailability.createMany({
    data: schedule.flatMap(({ weekdays, ...hours }) =>
      weekdays.map((weekday) => ({ doctorId: doctor.id, weekday, ...hours })),
    ),
  });
  return doctor;
}

// some old and some upcoming appointments, so the pages don't look empty
async function seedAppointments(doctors, patients) {
  const patientIds = patients.map((p) => p.id);
  if (await prisma.appointment.count({ where: { patientId: { in: patientIds } } })) return;

  const now = new Date();
  const appointments = [];
  for (let day = -3; day <= 4; day++) {
    const date = dhakaDate(computeEnd(now, day * 24 * 60));
    let next = 0; // every patient has at most one appointment per day

    for (const doctor of doctors) {
      const windows = await prisma.doctorAvailability.findMany({
        where: { doctorId: doctor.id, weekday: weekdayOf(date), isActive: true },
      });
      const slots = windows.flatMap((w) => buildSlots(w, date)).filter((s) => day !== 0 || s.start > now);

      for (const [i, slot] of slots.filter((_, n) => n % 3 === 0).slice(0, 3).entries()) {
        if (next === patients.length) break;
        const isPast = day < 0;
        const missed = isPast && next === 4;
        appointments.push({
          doctorId: doctor.id,
          branchId: slot.branchId,
          patientId: patientIds[next++],
          scheduledStart: slot.start,
          scheduledEnd: slot.end,
          status: missed ? 'no_show' : isPast ? 'completed' : 'booked',
          serialNumber: isPast && !missed ? i + 1 : null,
        });
      }
    }
  }
  // skip a slot if a real user already booked it
  await prisma.appointment.createMany({ data: appointments, skipDuplicates: true });
}

async function main() {
  const passwordHash = await bcrypt.hash(PASSWORD, 10);

  const branchData = [
    { name: 'Dhanmondi', address: 'Road 27, Dhanmondi, Dhaka', phone: '+8801700000001' },
    { name: 'Uttara', address: 'Sector 7, Uttara, Dhaka', phone: '+8801700000002' },
    { name: 'Mirpur', address: 'Section 10, Mirpur, Dhaka', phone: '+8801700000003' },
    { name: 'Chattogram', address: 'GEC Circle, Chattogram', phone: '+8801700000004' },
  ];
  const [dhanmondi, uttara, mirpur, chattogram] = await Promise.all(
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

  // More people, so the demo feels like a real center. All names are made up.
  const weekdays = [0, 1, 2, 3, 4]; // Sunday to Thursday
  const moreDoctors = [
    ['Dr. Mehnaz Chowdhury', 'Gynecology', dhanmondi, everyDay, '17:00', '21:00', 20],
    ['Dr. Tanvir Hasan', 'Orthopedics', dhanmondi, [6, 1, 3], '16:00', '20:00', 20],
    ['Dr. Sabrina Haque', 'Pediatrics', uttara, everyDay, '16:00', '21:00', 15],
    ['Dr. Rezaul Karim', 'Neurology', mirpur, weekdays, '17:00', '21:00', 20],
    ['Dr. Nasrin Sultana', 'ENT', mirpur, everyDay, '10:00', '14:00', 15],
    ['Dr. Anisur Rahman', 'Diabetes and Hormone', chattogram, weekdays, '09:00', '13:00', 15],
    ['Dr. Farzana Yasmin', 'Eye', chattogram, everyDay, '17:00', '20:00', 15],
  ];
  const doctors = [];
  for (const [i, [name, specialty, branch, days, startTime, endTime, slotMinutes]] of moreDoctors.entries()) {
    doctors.push(
      await seedDoctor({
        user: { email: `doctor${i + 4}@healthconnect.dev`, name, phone: `+88017110001${String(i).padStart(2, '0')}`, passwordHash },
        specialty,
        schedule: [{ branchId: branch.id, weekdays: days, startTime, endTime, slotMinutes }],
      }),
    );
  }

  const otherReceptions = [
    ['Rumana Akter', uttara],
    ['Shakil Ahmed', mirpur],
    ['Jannatul Ferdous', chattogram],
  ];
  for (const [i, [name, branch]] of otherReceptions.entries()) {
    await seedUser({ email: `reception${i + 2}@healthconnect.dev`, name, phone: `+88017110002${String(i).padStart(2, '0')}`, role: 'receptionist', branchId: branch.id, passwordHash });
  }

  const patientNames = [
    'Rafiqul Islam', 'Taslima Begum', 'Mahmudul Hasan', 'Sharmin Akter', 'Abdul Mannan', 'Fatema Khatun',
    'Sajid Hossain', 'Moumita Das', 'Jahangir Alam', 'Ayesha Siddika', 'Shuvo Roy', 'Rokeya Begum',
  ];
  const patients = [];
  for (const [i, name] of patientNames.entries()) {
    patients.push(
      await seedUser({ email: `patient${i + 3}@healthconnect.dev`, name, phone: `+88017110003${String(i).padStart(2, '0')}`, role: 'patient', passwordHash }),
    );
  }
  await seedAppointments(doctors, patients);

  console.log('Seed done');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
