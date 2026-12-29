// API docs, shown at /api-docs
const json = (schema) => ({ content: { 'application/json': { schema } } });
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const ok = (description, schema) => ({ description, ...(schema && json(schema)) });
const fail = (description, example) => ({ description, ...json({ ...ref('Error'), example: { error: example } }) });
const wrap = (key, schema) => ({ type: 'object', properties: { [key]: schema } });
const list = (key, name) => wrap(key, { type: 'array', items: ref(name) });
const body = (schema) => ({ required: true, ...json(schema) });

const param = (name, where, description, extra = {}) => ({
  name,
  in: where,
  description,
  required: where === 'path',
  schema: { type: 'string', format: 'uuid' },
  ...extra,
});
const date = (description, required = false) => param('date', 'query', description, { required, schema: { type: 'string', format: 'date' } });

const e401 = fail('Missing or invalid token', 'Missing token');
const e403 = (who) => fail(`Only for: ${who}`, 'Forbidden');
const e400 = { description: 'Validation failed', ...json(ref('ValidationError')) };

const uuid = { type: 'string', format: 'uuid' };
const text = { type: 'string' };
const time = { type: 'string', format: 'date-time' };
const status = {
  type: 'string',
  enum: ['booked', 'checked_in', 'in_consultation', 'completed', 'cancelled', 'no_show', 'needs_reschedule'],
};

export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'Health Connect API',
    version: '1.0.0',
    description:
      'Appointment booking and live queue for a clinic with many branches.\n\n' +
      'How to try it: call **POST /auth/login** with `patient@healthconnect.dev` / `Demo@1234`, copy the token, click **Authorize** and paste it.\n\n' +
      '**Live updates (Socket.IO)**: connect with `auth: { token }`, then emit `queue:join` with `{ doctorId, date }`. ' +
      'The server sends `queue:update` (same shape as QueueSnapshot) and `notification:new`.',
  },
  servers: [{ url: '/api' }],
  security: [{ bearerAuth: [] }],
  paths: {
    '/health': { get: { tags: ['Health'], summary: 'Is the server and database up?', security: [], responses: { 200: ok('Up'), 503: ok('Database is down') } } },
    '/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Create a patient account',
        security: [],
        requestBody: body({
          type: 'object',
          required: ['name', 'email', 'password'],
          properties: { name: text, email: { type: 'string', format: 'email' }, phone: { ...text, example: '+8801711000000' }, password: { type: 'string', minLength: 8, maxLength: 72 } },
        }),
        responses: { 201: ok('Account created', ref('Session')), 400: e400, 409: fail('Email already used', 'This email is already registered') },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Log in and get a token',
        security: [],
        requestBody: body({
          type: 'object',
          required: ['email', 'password'],
          properties: { email: { ...text, example: 'patient@healthconnect.dev' }, password: { ...text, example: 'Demo@1234' } },
        }),
        responses: { 200: ok('Logged in', ref('Session')), 400: e400, 401: fail('Wrong login', 'Wrong email or password') },
      },
    },
    '/auth/me': { get: { tags: ['Auth'], summary: 'The logged in user', responses: { 200: ok('User', wrap('user', ref('User'))), 401: e401 } } },
    '/branches': { get: { tags: ['Doctors'], summary: 'All branches', responses: { 200: ok('Branches', list('branches', 'Branch')), 401: e401 } } },
    '/doctors': {
      get: {
        tags: ['Doctors'],
        summary: 'Doctors with their weekly schedule',
        parameters: [param('branchId', 'query', 'Only doctors of this branch')],
        responses: { 200: ok('Doctors', list('doctors', 'Doctor')), 401: e401 },
      },
    },
    '/doctors/{id}/slots': {
      get: {
        tags: ['Doctors'],
        summary: 'Slots of one day, free and taken',
        parameters: [param('id', 'path', 'Doctor id'), date('Day in Dhaka time', true), param('branchId', 'query', 'Branch id')],
        responses: { 200: ok('Slots', list('slots', 'Slot')), 400: e400, 401: e401, 404: fail('Not found', 'Doctor not found') },
      },
    },
    '/doctors/{id}/availability': {
      get: {
        tags: ['Doctors'],
        summary: 'Full schedule, also the inactive days (doctor, admin)',
        parameters: [param('id', 'path', 'Doctor id')],
        responses: { 200: ok('Schedule', list('availability', 'Availability')), 401: e401, 403: e403('this doctor, admin') },
      },
    },
    '/doctors/{id}/availability/{slotId}': {
      patch: {
        tags: ['Doctors'],
        summary: 'Change the schedule and notify affected patients (doctor, admin)',
        description: 'Booked appointments that no longer fit become `needs_reschedule`, and each patient gets a notification. All in one transaction.',
        parameters: [param('id', 'path', 'Doctor id'), param('slotId', 'path', 'Availability id')],
        requestBody: body({
          type: 'object',
          properties: { startTime: { ...text, example: '10:00' }, endTime: { ...text, example: '14:00' }, slotMinutes: { type: 'integer', minimum: 5, maximum: 120 }, isActive: { type: 'boolean' } },
        }),
        responses: {
          200: ok('Saved', { type: 'object', properties: { availability: ref('Availability'), affectedCount: { type: 'integer' } } }),
          400: e400,
          401: e401,
          403: e403('this doctor, admin'),
          404: fail('Not found', 'Schedule not found'),
          409: fail('Overlap', 'This overlaps another schedule on the same day'),
          422: fail('Wrong times', 'End time must be after start time'),
        },
      },
    },
    '/appointments': {
      post: {
        tags: ['Appointments'],
        summary: 'Book a slot (patient, receptionist)',
        description:
          'Two people can never get the same slot. A partial unique index in PostgreSQL on (doctor_id, scheduled_start) decides, so when requests come at the same moment exactly one gets **201** and all others get **409**.',
        requestBody: body({
          type: 'object',
          required: ['doctorId', 'branchId', 'scheduledStart'],
          properties: { doctorId: uuid, branchId: uuid, scheduledStart: { ...time, example: '2027-01-05T09:00:00+06:00' }, patientId: { ...uuid, description: 'Only when a receptionist books' } },
        }),
        responses: {
          201: ok('Booked', wrap('appointment', ref('Appointment'))),
          400: e400,
          401: e401,
          403: e403('patient, receptionist'),
          409: fail('Slot already taken. Load the slots again and let the user pick another one.', 'That slot was just taken.'),
          422: fail('Not a slot of this doctor, or in the past', 'The doctor is not available at this time'),
        },
      },
      get: {
        tags: ['Appointments'],
        summary: 'Appointments of one day (receptionist: own branch, admin: all)',
        parameters: [date('Default is today'), param('branchId', 'query', 'Admin only'), param('search', 'query', 'Patient name or phone', { schema: text })],
        responses: { 200: ok('Appointments', list('appointments', 'Appointment')), 401: e401, 403: e403('receptionist, admin') },
      },
    },
    '/appointments/mine': { get: { tags: ['Appointments'], summary: 'My appointments (patient)', responses: { 200: ok('Last 50', list('appointments', 'Appointment')), 401: e401, 403: e403('patient') } } },
    '/appointments/{id}/cancel': {
      post: {
        tags: ['Appointments'],
        summary: 'Cancel (patient: own, receptionist: own branch, admin)',
        parameters: [param('id', 'path', 'Appointment id')],
        responses: { 200: ok('Cancelled, the slot is free again', wrap('appointment', ref('Appointment'))), 401: e401, 404: fail('Not found', 'Appointment not found'), 409: fail('Too late', 'This appointment can no longer be cancelled') },
      },
    },
    '/appointments/{id}/check-in': {
      post: {
        tags: ['Queue'],
        summary: 'Check in and give the next serial number (receptionist, admin)',
        description: 'The serial comes from one atomic upsert, so parallel check-ins never get the same number.',
        parameters: [param('id', 'path', 'Appointment id')],
        responses: {
          200: ok('Checked in. The appointment has only its own columns here, without patient and doctor.', wrap('appointment', { type: 'object', properties: { id: uuid, status, serialNumber: { type: 'integer', example: 7 } } })),
          401: e401,
          403: e403('receptionist of this branch, admin'),
          404: fail('Not found', 'Appointment not found'),
          409: fail('Already done', 'This appointment is already checked in or closed'),
          422: fail('Not today', 'Only appointments for today can be checked in'),
        },
      },
    },
    '/appointments/{id}/no-show': {
      post: {
        tags: ['Queue'],
        summary: 'Mark as no-show (receptionist, admin)',
        parameters: [param('id', 'path', 'Appointment id')],
        responses: { 200: ok('Marked'), 401: e401, 403: e403('receptionist of this branch, admin'), 409: fail('Wrong status', 'This appointment can not be marked as no-show'), 422: fail('Too early', 'The appointment time has not come yet') },
      },
    },
    '/queue/{doctorId}': {
      get: {
        tags: ['Queue'],
        summary: 'Queue numbers, without names (everyone logged in)',
        parameters: [param('doctorId', 'path', 'Doctor id'), date('Default is today')],
        responses: { 200: ok('Queue', ref('QueueSnapshot')), 401: e401 },
      },
    },
    '/queue/{doctorId}/patients': {
      get: {
        tags: ['Queue'],
        summary: 'Queue with patient names (doctor: own, receptionist: own branch, admin)',
        parameters: [param('doctorId', 'path', 'Doctor id'), date('Default is today')],
        responses: { 200: ok('Patients', { type: 'object', properties: { patients: { type: 'array', items: { type: 'object' } } } }), 401: e401, 403: e403('this doctor, receptionist, admin') },
      },
    },
    '/queue/{doctorId}/advance': {
      post: {
        tags: ['Queue'],
        summary: 'Call the next patient (doctor)',
        description: 'Finishes the current patient, calls the next serial and sends `queue:update` to everyone watching this queue.',
        parameters: [param('doctorId', 'path', 'Doctor id')],
        responses: { 200: ok('New queue', ref('QueueSnapshot')), 401: e401, 403: e403('this doctor'), 409: fail('Empty queue', 'No patients are waiting') },
      },
    },
    '/notifications': { get: { tags: ['Notifications'], summary: 'My last 30 notifications', responses: { 200: ok('Notifications', list('notifications', 'Notification')), 401: e401 } } },
    '/notifications/read': { post: { tags: ['Notifications'], summary: 'Mark all as read', responses: { 204: ok('Done'), 401: e401 } } },
    '/admin/stats': { get: { tags: ['Admin'], summary: "Today's numbers per branch (admin)", responses: { 200: ok('Stats'), 401: e401, 403: e403('admin') } } },
  },
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Error: { type: 'object', properties: { error: text } },
      ValidationError: { type: 'object', properties: { error: text, fields: { type: 'object', additionalProperties: text } }, example: { error: 'Please check your input', fields: { scheduledStart: 'Pick a valid time' } } },
      User: { type: 'object', properties: { id: uuid, name: text, email: text, phone: { ...text, nullable: true }, role: { type: 'string', enum: ['patient', 'receptionist', 'doctor', 'admin'] }, branchId: { ...uuid, nullable: true }, doctorProfile: { type: 'object', nullable: true, properties: { id: uuid, specialty: text } } } },
      Session: { type: 'object', properties: { token: text, user: ref('User') } },
      Branch: { type: 'object', properties: { id: uuid, name: text, address: text, phone: { ...text, nullable: true } } },
      Availability: { type: 'object', properties: { id: uuid, branchId: uuid, weekday: { type: 'integer', description: '0 = Sunday' }, startTime: { ...text, example: '09:00' }, endTime: { ...text, example: '13:00' }, slotMinutes: { type: 'integer' } } },
      Doctor: { type: 'object', properties: { id: uuid, name: text, specialty: text, availabilities: { type: 'array', items: ref('Availability') } } },
      Slot: { type: 'object', properties: { start: time, end: time, branchId: uuid, available: { type: 'boolean' } } },
      Appointment: {
        type: 'object',
        properties: {
          id: uuid,
          scheduledStart: time,
          scheduledEnd: time,
          status,
          serialNumber: { type: 'integer', nullable: true },
          patient: { type: 'object', properties: { id: uuid, name: text, phone: { ...text, nullable: true } } },
          doctor: { type: 'object', properties: { id: uuid, specialty: text, user: { type: 'object', properties: { name: text } } } },
          branch: { type: 'object', properties: { id: uuid, name: text } },
        },
      },
      QueueSnapshot: { type: 'object', properties: { doctorId: uuid, date: { type: 'string', format: 'date' }, nowServing: { type: 'integer', nullable: true }, waiting: { type: 'array', items: { type: 'integer' } }, slotMinutes: { type: 'integer', nullable: true } }, example: { nowServing: 7, waiting: [8, 9, 11], slotMinutes: 20 } },
      Notification: { type: 'object', properties: { id: uuid, title: text, message: text, readAt: { ...time, nullable: true }, createdAt: time } },
    },
  },
};
