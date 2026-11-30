'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');

let tempDir;
let child;
let baseUrl;

async function freePort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('Test server did not start.');
}

async function request(endpoint, { method = 'GET', body, cookie = '' } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const payload = (response.headers.get('content-type') || '').includes('application/json')
    ? await response.json()
    : await response.arrayBuffer();
  return { response, payload };
}

test('Healix patient, admin, doctor provisioning, access control and SQLite persistence work', async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'healix-test-'));
  await fs.mkdir(path.join(tempDir, 'data'), { recursive: true });
  await fs.cp(path.join(__dirname, '..', 'server.js'), path.join(tempDir, 'server.js'));
  await fs.cp(path.join(__dirname, '..', 'public'), path.join(tempDir, 'public'), { recursive: true });

  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', TZ: 'Asia/Kolkata', ADMIN_SETUP_KEY: 'test-only-bootstrap-secret-very-long' };
  child = spawn(process.execPath, ['server.js'], { cwd: tempDir, env, stdio: 'ignore' });
  await waitForServer();

  const health = await request('/api/health');
  assert.equal(health.payload.database, 'sqlite');
  assert.ok((await fs.stat(path.join(tempDir, 'data', 'healix.sqlite'))).isFile());

  const register = await request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Test Patient', email: 'test.patient@example.com', password: 'secure-test-password-123' }
  });
  assert.equal(register.response.status, 201);
  const cookie = register.response.headers.get('set-cookie').split(';')[0];

  const me = await request('/api/me', { cookie });
  assert.equal(me.payload.user.email, 'test.patient@example.com');

  const profile = await request('/api/profile', {
    method: 'PATCH',
    cookie,
    body: { city: 'New Delhi', allergies: 'Pollen' }
  });
  assert.equal(profile.response.status, 200);
  assert.equal(profile.payload.profile.city, 'New Delhi');

  const medication = await request('/api/medications', {
    method: 'POST',
    cookie,
    body: { name: 'Prescribed medicine', dose: '1 tablet', times: ['08:00'] }
  });
  assert.equal(medication.response.status, 201);

  const taken = await request(`/api/medications/${medication.payload.medication.id}/taken`, {
    method: 'POST',
    cookie,
    body: { time: '08:00' }
  });
  assert.equal(taken.response.status, 201);

  const unauthorised = await request('/api/profile');
  assert.equal(unauthorised.response.status, 401);
  const bootstrap = await request('/api/admin/bootstrap', { method: 'POST', body: { setupKey: env.ADMIN_SETUP_KEY, name: 'Test Admin', email: 'admin@example.com', password: 'admin-test-password-12345' } });
  assert.equal(bootstrap.response.status, 201);
  const adminCookie = bootstrap.response.headers.get('set-cookie').split(';')[0];
  const adminDenied = await request('/api/admin/doctors', { cookie });
  assert.equal(adminDenied.response.status, 403);
  const pendingDoctor = await request('/api/admin/doctors', { method: 'POST', cookie: adminCookie, body: { name: 'Dr Test', email: 'doctor@example.com', temporaryPassword: 'doctor-temp-password-123', specialty: 'Cardiology', city: 'Delhi', qualification: 'MBBS, MD', experience: 5, consultationFee: 500, licenseNumber: 'REG-TEST-123', verificationNote: 'Test verification record' } });
  assert.equal(pendingDoctor.response.status, 201);
  const pendingLogin = await request('/api/auth/login', { method: 'POST', body: { email: 'doctor@example.com', password: 'doctor-temp-password-123' } });
  assert.equal(pendingLogin.response.status, 403);
  const doctorId = pendingDoctor.payload.doctor.id;
  const approved = await request(`/api/admin/doctors/${doctorId}/approve`, { method: 'PATCH', cookie: adminCookie, body: {} });
  assert.equal(approved.response.status, 200);
  const doctorLogin = await request('/api/auth/login', { method: 'POST', body: { email: 'doctor@example.com', password: 'doctor-temp-password-123' } });
  assert.equal(doctorLogin.response.status, 200);
  const doctorCookie = doctorLogin.response.headers.get('set-cookie').split(';')[0];
  const appointmentDate = new Date(Date.now() + 2 * 86400000);
  const appointment = await request('/api/appointments', { method: 'POST', cookie, body: { doctorId, date: `${appointmentDate.getFullYear()}-${String(appointmentDate.getMonth()+1).padStart(2,'0')}-${String(appointmentDate.getDate()).padStart(2,'0')}`, time: '11:00', reason: 'Test consultation' } });
  assert.equal(appointment.response.status, 201);
  const doctorAppointments = await request('/api/doctor/appointments', { cookie: doctorCookie });
  assert.equal(doctorAppointments.response.status, 200);
  assert.equal(doctorAppointments.payload.appointments.length, 1);
  const doctorAdminDenied = await request('/api/admin/doctors', { cookie: doctorCookie });
  assert.equal(doctorAdminDenied.response.status, 403);
  const publicDoctors = await request('/api/doctors', { cookie });
  assert.equal(publicDoctors.response.status, 200);
  assert.ok(publicDoctors.payload.doctors.length >= 1);
  assert.ok(publicDoctors.payload.doctors.some(d => d.id === doctorId));
  const disabled = await request(`/api/admin/doctors/${doctorId}/disable`, { method: 'PATCH', cookie: adminCookie, body: {} });
  assert.equal(disabled.response.status, 200);
  const disabledLogin = await request('/api/auth/login', { method: 'POST', body: { email: 'doctor@example.com', password: 'doctor-temp-password-123' } });
  assert.equal(disabledLogin.response.status, 403);
  const secondBootstrap = await request('/api/admin/bootstrap', { method: 'POST', body: { setupKey: env.ADMIN_SETUP_KEY, name: 'Another Admin', email: 'admin2@example.com', password: 'another-admin-password-12345' } });
  assert.equal(secondBootstrap.response.status, 404);


  child.kill('SIGTERM');
  await new Promise(resolve => child.once('exit', resolve));
  child = spawn(process.execPath, ['server.js'], { cwd: tempDir, env, stdio: 'ignore' });
  await waitForServer();

  const persistedLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'test.patient@example.com', password: 'secure-test-password-123' }
  });
  assert.equal(persistedLogin.response.status, 200);
});

test.after(async () => {
  if (child && !child.killed) child.kill('SIGTERM');
  if (tempDir) await fs.rm(tempDir, { recursive: true, force: true });
});
