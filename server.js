const express = require('express');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const cors = require('cors');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'bookings.json');
const doctorsPath = path.join(__dirname, 'doctors.json');

// Optional Google Generative API key (set in environment)
const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY || null;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Serve project-root logo.png (if contributor placed logo at repo root)
app.get('/logo.png', (req, res) => {
  const logoPath = path.join(__dirname, 'logo.png');
  if (fs.existsSync(logoPath)) return res.sendFile(logoPath);
  res.status(404).end();
});

// Simple in-memory doctors list
const doctors = [
  { id: 'd1', name: 'Dr. Ahmed Hassan', speciality: 'Cardiology', experience: '15 years', fee: 2500 },
  { id: 'd2', name: 'Dr. Fatima Mohamed', speciality: 'Dermatology', experience: '10 years', fee: 2000 },
  { id: 'd3', name: 'Dr. Muhammad Khan', speciality: 'Neurology', experience: '12 years', fee: 3000 },
  { id: 'd4', name: 'Dr. Aisha Patel', speciality: 'Gynecology', experience: '9 years', fee: 2200 }
];

// in-memory conversational sessions (simple, short-lived)
const sessions = new Map();

// Ollama-based intent detection helper (calls local Ollama HTTP API)
async function detectIntent(message) {
  const prompt = `
Classify this message into ONE word only:

greeting
doctor_list
book_appointment
medical_question
unknown

Message: ${message}
`;
  try {
    const response = await axios.post('http://localhost:11434/api/generate', {
      model: 'llama3',
      prompt: prompt,
      stream: false
    });
    const out = (response.data && (response.data.response || response.data.output || '')) || '';
    return out.toString().trim().toLowerCase();
  } catch (e) {
    console.error('detectIntent failed', e.message || e);
    return 'unknown';
  }
}

// Load bookings from disk
let bookings = [];
function loadBookings() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      bookings = JSON.parse(raw || '[]');
    } else {
      bookings = [];
    }
  } catch (e) {
    console.error('Failed to load bookings:', e);
    bookings = [];
  }
}
function saveBookings() {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(bookings, null, 2));
  } catch (e) {
    console.error('Failed to save bookings:', e);
  }
}
loadBookings();

// Normalize existing bookings to unified shape so frontend can read consistent fields
function normalizeBookings() {
  try {
    const rawDoctors = fs.readFileSync(doctorsPath, 'utf8') || '[]';
    const allDoctors = JSON.parse(rawDoctors);
    const doctorById = Object.fromEntries((allDoctors || []).map(d => [String(d.id), d]));

    let changed = false;
    bookings = (bookings || []).map(b => {
      const nb = Object.assign({}, b);

      // patientName
      if (!nb.patientName) {
        if (nb.name) nb.patientName = nb.name;
        else if (nb.user) nb.patientName = nb.user;
        else nb.patientName = 'Unknown';
        changed = true;
      }

      // doctorName
      if (!nb.doctorName) {
        if (nb.department) nb.doctorName = nb.department;
        else if (nb.doctor) nb.doctorName = nb.doctor;
        else if (nb.doctorId && doctorById[String(nb.doctorId)]) nb.doctorName = doctorById[String(nb.doctorId)].name;
        else nb.doctorName = 'Not assigned';
        changed = true;
      }

      // date/time
      if (!nb.date && nb.appointmentDate) { nb.date = nb.appointmentDate; changed = true; }
      if (!nb.time && nb.appointmentTime) { nb.time = nb.appointmentTime; changed = true; }

      // ensure departmentId present if doctorId exists
      if (!nb.departmentId && nb.doctorId) { nb.departmentId = nb.doctorId; changed = true; }

      return nb;
    });

    if (changed) saveBookings();
  } catch (e) {
    console.error('Failed to normalize bookings:', e);
  }
}

normalizeBookings();

// Simple persistent users store
const USERS_FILE = path.join(__dirname, 'users.json');
let users = [];
function loadUsers() {
  try {
    if (fs.existsSync(USERS_FILE)) {
      const raw = fs.readFileSync(USERS_FILE, 'utf8');
      users = JSON.parse(raw || '[]');
    } else {
      users = [];
    }
  } catch (e) {
    console.error('Failed to load users:', e);
    users = [];
  }
}
function saveUsers() {
  try {
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
  } catch (e) {
    console.error('Failed to save users:', e);
  }
}
loadUsers();

// Simple auth token map (in-memory)
const authTokens = new Map(); // token -> userId

// Signup endpoint
app.post('/api/signup', (req, res) => {
  const { name, email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'email and password required' });
  const exists = users.find(u => String(u.email).toLowerCase() === String(email).toLowerCase());
  if (exists) return res.status(409).json({ error: 'User already exists' });
  const id = `u_${Date.now().toString(36)}`;
  const user = { id, name: name || '', email, password };
  users.push(user);
  saveUsers();
  // create token
  const token = `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,8)}`;
  authTokens.set(token, id);
  return res.status(201).json({ user: { id: user.id, name: user.name, email: user.email }, token });
});

// Login endpoint
app.post('/api/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'email and password required' });
  const user = users.find(u => String(u.email).toLowerCase() === String(email).toLowerCase() && u.password === password);
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });
  const token = `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,8)}`;
  authTokens.set(token, user.id);
  return res.json({ user: { id: user.id, name: user.name, email: user.email }, token });
});

// Get current user
app.get('/api/me', (req, res) => {
  const auth = req.headers.authorization || '';
  const parts = auth.split(' ');
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') return res.status(401).json({ error: 'Unauthorized' });
  const token = parts[1];
  const userId = authTokens.get(token);
  if (!userId) return res.status(401).json({ error: 'Invalid token' });
  const user = users.find(u => u.id === userId);
  if (!user) return res.status(404).json({ error: 'User not found' });
  return res.json({ id: user.id, name: user.name, email: user.email });
});

// GET doctors (paginated). Supports query params: page, limit
app.get('/api/doctors', (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 5;
    const raw = fs.readFileSync(doctorsPath, 'utf8') || '[]';
    const all = JSON.parse(raw);
    const start = (page - 1) * limit;
    const end = start + limit;
    return res.json({
      doctors: all.slice(start, end),
      total: all.length,
      page,
      totalPages: Math.max(1, Math.ceil(all.length / limit))
    });
  } catch (e) {
    console.error('Failed to read doctors.json', e);
    return res.status(500).json({ doctors: [], total: 0, page: 1, totalPages: 1 });
  }
});

// Return all doctors without pagination
app.get('/api/doctors/all', (req, res) => {
  try {
    const raw = fs.readFileSync(doctorsPath, 'utf8') || '[]';
    const all = JSON.parse(raw);
    return res.json({ doctors: all, total: all.length });
  } catch (e) {
    console.error('Failed to read doctors.json', e);
    return res.status(500).json({ doctors: [], total: 0 });
  }
});

// NOTE: pagination is now handled by GET /api/doctors?page=&limit=

// Recommend doctors (simple filter by speciality or keyword)
app.post('/api/recommend-doctors', (req, res) => {
  const { symptoms } = req.body || {};
  const q = (symptoms || '').toString().toLowerCase();
  // map common symptom keywords to specialties
  const symptomMap = {
    cardiology: ['chest', 'chest pain', 'heart', 'cardio', 'palpitations'],
    dermatology: ['rash', 'skin', 'itch', 'acne', 'eczema'],
    neurology: ['headache', 'migraine', 'seizure', 'numb', 'neurolog'],
    gynecology: ['pregnancy', 'menstrual', 'period', 'gynaec', 'gyneco']
  };
  let matched = [];
  // check direct match by speciality or name
  matched = doctors.filter(d => d.speciality.toLowerCase().includes(q) || d.name.toLowerCase().includes(q));
  // if no direct match, try symptom mapping
  if (matched.length === 0 && q) {
    for (const [spec, keys] of Object.entries(symptomMap)) {
      if (keys.some(k => q.includes(k))) {
        matched = doctors.filter(d => d.speciality.toLowerCase().includes(spec));
        break;
      }
    }
  }
  res.json({ specialty: q || 'general', doctors: matched.length ? matched : doctors.slice(0, 3) });
});

  // Simple chat endpoint integrated with Ollama for intent detection
  app.post('/chat', async (req, res) => {
    const userMessage = (req.body && req.body.message) ? req.body.message.toString().toLowerCase().trim() : '';
    if (!userMessage) return res.status(400).json({ reply: 'No message provided' });

    try {
      const intent = await detectIntent(userMessage);
      console.log('Intent:', intent);

      if (intent === 'greeting') {
        return res.json({ reply: 'Hello! How can I help you today?' });
      }

      if (intent === 'doctor_list' || intent === 'doctorlist') {
        const list = doctors.map(d => `${d.name} - ${d.speciality}`);
        return res.json({ reply: list.join('\n') });
      }

      if (intent === 'book_appointment' || intent === 'book') {
        const id = `b_${Date.now()}`;
        const booking = { id, user: 'Guest', date: new Date().toISOString() };
        bookings.push(booking);
        saveBookings();
        return res.json({ reply: 'Appointment booked successfully.' });
      }

      if (intent === 'medical_question') {
        try {
          const aiResp = await axios.post('http://localhost:11434/api/generate', {
            model: 'llama3',
            prompt: userMessage,
            stream: false
          });
          return res.json({ reply: aiResp.data.response || aiResp.data.output || 'No answer from AI' });
        } catch (e) {
          console.error('Ollama question call failed', e.message || e);
          return res.json({ reply: 'Sorry, could not fetch AI answer.' });
        }
      }

      return res.json({ reply: "Sorry, I didn’t understand." });
    } catch (error) {
      console.error('Chat handler error', error);
      return res.json({ reply: 'Server error occurred.' });
    }
  });

// GET bookings
app.get('/api/bookings', (req, res) => {
  res.json(bookings);
});

// POST bookings (create full booking record)
app.post('/api/bookings', (req, res) => {
  const payload = req.body || {};

  // Validate required fields (support both naming variants)
  const doctorId = payload.departmentId || payload.doctorId || null;
  const date = payload.appointmentDate || payload.date || null;
  const time = payload.appointmentTime || payload.time || null;
  const name = payload.patientName || payload.name || payload.user || null;

  if (!doctorId || !date || !time || !name) {
    return res.status(400).json({ error: 'Missing required fields. Required: doctorId (or departmentId), date (or appointmentDate), time (or appointmentTime), and patient name.' });
  }

  const id = `b_${Date.now()}`;
  const booking = Object.assign({ id, created_at: new Date().toISOString() }, payload);

  // Normalize keys for consistency
  booking.doctorId = booking.doctorId || booking.departmentId;
  booking.patientName = booking.patientName || booking.name || booking.user;
  booking.date = booking.date || booking.appointmentDate;
  booking.time = booking.time || booking.appointmentTime;

  bookings.push(booking);
  saveBookings();
  res.status(201).json(booking);
});

// DELETE single booking
app.delete('/api/bookings/:id', (req, res) => {
  const id = req.params.id;
  const prevLen = bookings.length;
  bookings = bookings.filter(b => String(b.id) !== String(id) && String(b.appointmentId) !== String(id));
  if (bookings.length === prevLen) return res.status(404).json({ error: 'Booking not found' });
  saveBookings();
  res.json({ success: true });
});

// DELETE confirmed bookings (bulk) - for simplicity: delete those with status === 'confirmed'
app.delete('/api/bookings', (req, res) => {
  // if ?confirmed=true -> delete only confirmed; otherwise delete all
  const onlyConfirmed = req.query.confirmed === 'true';
  if (onlyConfirmed) {
    bookings = bookings.filter(b => b.status !== 'confirmed');
    saveBookings();
    return res.json({ success: true, deleted: 'confirmed' });
  }
  bookings = [];
  saveBookings();
  res.json({ success: true, deleted: 'all' });
});

// Simple booking endpoint that associates booking with tmp_login.json user
app.post('/api/book', (req, res) => {
  try {
    const body = req.body || {};
    const doctorId = body.doctorId || body.departmentId || null;
    const date = body.date || body.appointmentDate || null;
    const time = body.time || body.appointmentTime || null;

    if (!doctorId || !date || !time) return res.status(400).json({ success: false, message: 'doctorId, date and time required' });

    // Load doctors list to resolve names/specialty
    let allDoctors = [];
    try {
      const raw = fs.readFileSync(doctorsPath, 'utf8') || '[]';
      allDoctors = JSON.parse(raw);
    } catch (e) { allDoctors = []; }

    const doctor = allDoctors.find(d => String(d.id) === String(doctorId));
    if (!doctor) return res.status(400).json({ success: false, message: 'Doctor not found' });

    // load bookings from disk to ensure latest
    let allBookings = [];
    try {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      allBookings = JSON.parse(raw || '[]');
    } catch (e) { allBookings = []; }

    // Prevent double booking
    const alreadyBooked = allBookings.find(
      b => String(b.doctorId) === String(doctorId) && String(b.date) === String(date) && String(b.time) === String(time)
    );
    if (alreadyBooked) return res.json({ success: false, message: 'Time already booked!' });

    // read tmp login (best-effort)
    let tmpUser = null;
    try {
      const raw = fs.readFileSync(path.join(__dirname, 'tmp_login.json'), 'utf8');
      tmpUser = JSON.parse(raw || '{}');
    } catch (e) { tmpUser = null; }
    const userEmail = tmpUser && (tmpUser.user && tmpUser.user.email) ? tmpUser.user.email : (tmpUser && tmpUser.email) ? tmpUser.email : null;

    const patientName = body.patientName || body.name || userEmail || null;
    if (!patientName) return res.status(400).json({ success: false, message: 'Patient name required or user must be logged in' });

    // Build booking record with normalized, display-friendly fields
    const booking = Object.assign({
      id: `b_${Date.now()}`,
      user: userEmail || patientName,
      patientName: patientName,
      doctorId: doctor.id,
      doctorName: doctor.name,
      specialty: doctor.speciality || doctor.specialty || null,
      date,
      time,
      status: 'confirmed',
      created_at: new Date().toISOString()
    }, req.body || {});

    // Ensure core normalized keys are present
    booking.patientName = booking.patientName || booking.name || booking.user;
    booking.doctorId = booking.doctorId || booking.departmentId || doctorId;
    booking.doctorName = booking.doctorName || (doctor && doctor.name) || booking.department || null;
    booking.specialty = booking.specialty || (doctor && (doctor.speciality || doctor.specialty)) || null;
    booking.date = booking.date || booking.appointmentDate || date;
    booking.time = booking.time || booking.appointmentTime || time;

    allBookings.push(booking);
    fs.writeFileSync(DATA_FILE, JSON.stringify(allBookings, null, 2));

    // also update in-memory bookings for current runtime
    bookings.push(booking);

    return res.json({ success: true, booking });
  } catch (e) {
    console.error('Failed /api/book', e);
    return res.status(500).json({ success: false, message: 'server error' });
  }
});

// Conversation export (returns last N messages from a stored conversation file) - simple placeholder
app.get('/api/conversation/export', (req, res) => {
  const convFile = path.join(__dirname, 'conversation.json');
  if (fs.existsSync(convFile)) {
    const raw = fs.readFileSync(convFile, 'utf8');
    return res.json(JSON.parse(raw || '[]'));
  }
  return res.json([]);
});

// Doctor schedule: return doctor.available object
app.get('/api/doctor/:id/schedule', (req, res) => {
  try {
    const raw = fs.readFileSync(doctorsPath, 'utf8') || '[]';
    const all = JSON.parse(raw);
    const doctor = all.find(d => d.id == req.params.id);
    if (!doctor) return res.json([]);
    return res.json(doctor.available || {});
  } catch (e) {
    console.error('Failed to read doctor schedule', e);
    return res.status(500).json({});
  }
});

// Single doctor details
app.get('/api/doctor/:id', (req, res) => {
  try {
    const raw = fs.readFileSync(doctorsPath, 'utf8') || '[]';
    const all = JSON.parse(raw);
    const doctor = all.find(d => String(d.id) == String(req.params.id));
    return res.json(doctor || {});
  } catch (e) {
    console.error('Failed to read doctor', e);
    return res.status(500).json({});
  }
});

// My bookings for logged-in (tmp_login.json) user
app.get('/api/my-bookings', (req, res) => {
  try {
    const tmp = fs.readFileSync(path.join(__dirname, 'tmp_login.json'), 'utf8') || '{}';
    const tmpObj = JSON.parse(tmp || '{}');
    const userEmail = tmpObj && tmpObj.user && tmpObj.user.email ? tmpObj.user.email : (tmpObj && tmpObj.email) ? tmpObj.email : null;
    const allBookings = JSON.parse(fs.readFileSync(path.join(__dirname, 'bookings.json'), 'utf8') || '[]');
    const allDoctors = JSON.parse(fs.readFileSync(doctorsPath, 'utf8') || '[]');

    if (!userEmail) return res.json([]);

    const myBookings = allBookings
      .filter(b => b.user === userEmail)
      .map(b => {
        const doctor = allDoctors.find(d => d.id == b.doctorId);
        return {
          doctor: doctor ? doctor.name : 'Unknown',
          specialty: doctor ? (doctor.specialty || doctor.speciality) : '',
          date: b.date,
          time: b.time
        };
      });

    return res.json(myBookings);
  } catch (e) {
    console.error('Failed /api/my-bookings', e);
    return res.status(500).json([]);
  }
});

// Delete specific appointment by index (uses array index in bookings.json)
app.delete('/api/booking/:id', (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const file = path.join(__dirname, 'bookings.json');
    const raw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '[]';
    let arr = JSON.parse(raw || '[]');
    if (isNaN(id) || id < 0 || id >= arr.length) return res.status(404).json({ success: false, error: 'Not found' });
    arr = arr.filter((b, index) => index !== id);
    fs.writeFileSync(file, JSON.stringify(arr, null, 2));
    // also update in-memory bookings
    bookings = arr.slice();
    return res.json({ success: true });
  } catch (e) {
    console.error('Failed delete booking by index', e);
    return res.status(500).json({ success: false });
  }
});

// Delete all appointments of logged-in user (reads tmp_login.json)
app.delete('/api/bookings/clear', (req, res) => {
  try {
    const tmpFile = path.join(__dirname, 'tmp_login.json');
    const tmpRaw = fs.existsSync(tmpFile) ? fs.readFileSync(tmpFile, 'utf8') : '{}';
    const tmp = JSON.parse(tmpRaw || '{}');
    const userEmail = tmp && tmp.user && tmp.user.email ? tmp.user.email : (tmp && tmp.email) ? tmp.email : null;
    if (!userEmail) return res.status(400).json({ success: false, error: 'No logged user' });
    const file = path.join(__dirname, 'bookings.json');
    const raw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '[]';
    let arr = JSON.parse(raw || '[]');
    arr = arr.filter(b => b.user !== userEmail);
    fs.writeFileSync(file, JSON.stringify(arr, null, 2));
    bookings = arr.slice();
    return res.json({ success: true });
  } catch (e) {
    console.error('Failed clear bookings for user', e);
    return res.status(500).json({ success: false });
  }
});

// Get appointment full details by index
app.get('/api/booking/:id', (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const file = path.join(__dirname, 'bookings.json');
    const raw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '[]';
    const arr = JSON.parse(raw || '[]');
    const booking = arr[id];
    if (!booking) return res.json({});
    const docsRaw = fs.existsSync(doctorsPath) ? fs.readFileSync(doctorsPath, 'utf8') : '[]';
    const docs = JSON.parse(docsRaw || '[]');
    // support multiple booking structures: doctorId or departmentId or department name
    const doctorId = booking.doctorId || booking.departmentId || null;
    let doctor = null;
    if (doctorId) {
      doctor = docs.find(d => d.id == doctorId);
    }
    // if still not found, try to match by department string (e.g. 'Dr. Name — Specialty')
    if (!doctor && booking.department) {
      const dept = String(booking.department);
      // try to extract id-like token at end or match by name
      doctor = docs.find(d => dept.includes(d.name) || dept.includes(d.id) || (d.specialty && dept.includes(d.specialty)) || (d.speciality && dept.includes(d.speciality)));
    }
    return res.json({
      ...booking,
      doctorName: doctor ? doctor.name : null,
      specialty: doctor ? (doctor.specialty || doctor.speciality) : null,
      experience: doctor ? doctor.experience : null,
      education: doctor ? doctor.education : null,
      about: doctor ? doctor.about : null
    });
  } catch (e) {
    console.error('Failed get booking details', e);
    return res.status(500).json({});
  }
});

// Simple rule-based NOOR endpoint. Optionally you can wire an OpenAI key via OPENAI_API_KEY env var and extend.
app.post('/api/noor', async (req, res) => {
  const { message } = req.body || {};
  if (!message) return res.status(400).json({ error: 'No message provided' });

  const text = message.toString();

  // Emergency detection: high-priority immediate response
  const emergencyKeywords = [
    'chest pain', 'heart attack', 'severe chest', 'difficulty breathing', 'shortness of breath',
    'unconscious', 'not breathing', 'fainting', 'severe bleeding', 'loss of consciousness'
  ];
  const low = text.toLowerCase();
  if (emergencyKeywords.some(k => low.includes(k))) {
    const urgent = '⚠️ This sounds like a medical emergency. Please call your local emergency services immediately or go to the nearest emergency room. If you are in Pakistan, call 115 for ambulance.';
    // log and return emergency flag immediately
    (async () => {
      try {
        const convFile = path.join(__dirname, 'conversation.json');
        let conv = [];
        try { if (fs.existsSync(convFile)) conv = JSON.parse(await fs.promises.readFile(convFile, 'utf8') || '[]'); } catch(e) { conv = []; }
        conv.push({ id: `m_${Date.now()}`, user: '[REDACTED_EMERGENCY]', assistant: urgent, timestamp: new Date().toISOString(), meta: { emergency: true, raw: '[REDACTED]' } });
        await fs.promises.writeFile(convFile, JSON.stringify(conv, null, 2));
      } catch (e) { console.error('Emergency log failed', e); }
    })();
    return res.json({ assistant: { reply: urgent, intent: 'emergency', emergency: true } });
  }

  // If GOOGLE_API_KEY is provided, attempt to use Google Generative API to extract intent/entities and produce a structured reply.
  async function callGoogleGenerative(prompt) {
    if (!GOOGLE_API_KEY) throw new Error('No Google API key');
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta2/models/text-bison-001:generate?key=${GOOGLE_API_KEY}`;
      const body = {
        prompt: { text: prompt },
        temperature: 0.2,
        maxOutputTokens: 512
      };
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const j = await resp.json();
      // Try common locations for the generated text
      let out = null;
      if (j.candidates && j.candidates[0]) out = j.candidates[0].content || j.candidates[0].output || j.candidates[0].text;
      if (!out && j.output && Array.isArray(j.output) && j.output[0] && j.output[0].content) out = j.output[0].content;
      if (!out && j.result) out = typeof j.result === 'string' ? j.result : JSON.stringify(j.result);
      return out || JSON.stringify(j);
    } catch (e) {
      console.error('Google generative call failed', e);
      throw e;
    }
  }

  // helper to ask the model for structured JSON
  async function askModelForStructure(userText) {
    const system = `You are an intent and entity extractor and assistant for a hospital booking system. For the user's message, return ONLY a single valid JSON object with these fields: \n- intent: one of [book, find_doctor, view_appointments, cancel, doctor_availability, medical_records, general]\n- entities: an object with any of {name, date, time, doctor, specialty, phone, patient_id}\n- reply: a short assistant reply (1-2 sentences) suitable to send to the user.\nDo not add any explanation or surrounding text.`;
    const prompt = system + '\nUser: "' + userText.replace(/\"/g, '\\"') + '"\nJSON:';
    const raw = await callGoogleGenerative(prompt);
    // extract JSON substring
    const jsonMatch = raw && raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    try {
      return JSON.parse(jsonMatch[0]);
    } catch (e) {
      console.error('Failed to parse model JSON', e, jsonMatch[0]);
      return null;
    }
  }

  // If Google API key present, prefer model-based NLU
  let modelResult = null;
  if (GOOGLE_API_KEY) {
    try {
      modelResult = await askModelForStructure(text);
    } catch (e) {
      modelResult = null;
    }
  }

  // simple intent classifier (fallback)
  function classifyIntent(s) {
    const lower = s.toLowerCase();
    if (/\b(book|appointment|reserve)\b/.test(lower)) return 'book';
    if (/\b(find|doctor|doctors|search)\b/.test(lower)) return 'find_doctor';
    if (/\b(check|view|my appointments|appointments)\b/.test(lower)) return 'view_appointments';
    if (/\b(cancel|reschedule)\b/.test(lower)) return 'cancel';
    if (/\b(when|available|availability|time)\b/.test(lower)) return 'doctor_availability';
    if (/\b(report|medical|history)\b/.test(lower)) return 'medical_records';
    return 'general';
  }

  function extractEntities(s) {
    const out = {};
    const lower = s.toLowerCase();
    // date (very permissive)
    const dateMatch = s.match(/(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})|(\d{4}-\d{2}-\d{2})/);
    if (dateMatch) out.date = dateMatch[0];
    // time
    const timeMatch = s.match(/(\d{1,2}:\d{2}\s?(am|pm)?)|(\d{1,2}\s?(am|pm))/i);
    if (timeMatch) out.time = timeMatch[0];
    // doctor name fuzzy match
    for (const d of doctors) {
      if (lower.includes(d.name.toLowerCase()) || lower.includes(d.name.split(' ')[1].toLowerCase())) {
        out.doctor = d.name;
        out.specialty = d.speciality;
        break;
      }
    }
    // simple name heuristic (two words, capitalized) if not doctor
    const nameMatch = s.match(/([A-Z][a-z]+\s[A-Z][a-z]+)/);
    if (nameMatch && !out.name) out.name = nameMatch[0];
    // symptoms -> specialty mapping (reuse symptomMap from recommend)
    const symptomMap = {
      cardiology: ['chest', 'chest pain', 'heart', 'palpitations'],
      dermatology: ['rash', 'skin', 'itch', 'acne', 'eczema'],
      neurology: ['headache', 'migraine', 'seizure', 'numb'],
      gynecology: ['pregnancy', 'menstrual', 'period']
    };
    for (const [spec, keys] of Object.entries(symptomMap)) {
      if (keys.some(k => lower.includes(k))) {
        out.specialty = out.specialty || spec.charAt(0).toUpperCase() + spec.slice(1);
        break;
      }
    }
    return out;
  }

  let intent = classifyIntent(text);
  let entities = extractEntities(text);

  // if model returned structured result, use it
  if (modelResult && modelResult.intent) {
    intent = modelResult.intent || intent;
    if (modelResult.entities && typeof modelResult.entities === 'object') {
      entities = Object.assign({}, entities, modelResult.entities);
    }
    if (modelResult.reply) {
      // prefer model reply later when composing response
      /* We'll pick this up below via responsePayload.assistant.reply if applicable */
    }
  }

  // session-aware slot merging (client may provide sessionId to continue)
  const incomingSessionId = req.body.sessionId;
  if (incomingSessionId && sessions.has(incomingSessionId)) {
    const stored = sessions.get(incomingSessionId);
    entities = Object.assign({}, stored.entities || {}, entities);
  }

  // merge explicit slot fields from request body (client-side slot form may submit these)
  const slotFields = ['name','date','time','doctor','specialty','phone','patient_id','patientName','patient_name'];
  for (const f of slotFields) {
    if (req.body && req.body[f]) {
      // normalize keys to simple names
      const key = f === 'patientName' ? 'name' : (f === 'patient_name' ? 'name' : f);
      entities[key] = req.body[f];
    }
  }

  // prepare structured response
  let assistantReply = 'I can help with appointments, doctors, records, and prescriptions. How can I help?';
  const responsePayload = { assistant: { intent, reply: assistantReply, entities, requiredSlots: [], sessionId: incomingSessionId || null } };

  // If model provided a reply, use it as the base assistant reply
  if (modelResult && modelResult.reply) {
    responsePayload.assistant.reply = modelResult.reply;
  }

  if (intent === 'book') {
    // check required slots
    const required = ['name', 'date', 'specialty'];
    const missing = required.filter(s => !entities[s]);

    if (missing.length > 0) {
      // create or update session
      const sessionId = incomingSessionId || `s_${Date.now()}_${Math.random().toString(36).slice(2,8)}`;
      sessions.set(sessionId, { intent: 'book', entities });
      responsePayload.assistant.reply = `I can help you book. I need: ${missing.join(', ')}.`;
      responsePayload.assistant.requiredSlots = missing;
      responsePayload.assistant.sessionId = sessionId;
    } else {
      // all slots present: create booking
      const bookingPayload = {
        name: entities.name || 'Patient',
        phone: req.body.phone || '',
        age: req.body.age || '',
        department: entities.specialty || entities.doctor || '',
        appointmentDate: entities.date,
        appointmentTime: entities.time || '09:00',
        symptoms: req.body.symptoms || '',
        status: 'confirmed'
      };
      const id = `b_${Date.now()}`;
      const booking = Object.assign({ id, created_at: new Date().toISOString() }, bookingPayload);
      bookings.push(booking);
      saveBookings();
      // clear session if any
      if (incomingSessionId) sessions.delete(incomingSessionId);
      responsePayload.assistant.reply = `✓ Appointment confirmed for ${booking.name} on ${booking.appointmentDate}. Booking ID: ${booking.id}`;
      responsePayload.assistant.booking = booking;
    }
  } else if (intent === 'find_doctor') {
    const list = doctors.map(d => ({ name: d.name, specialty: d.speciality, id: d.id }));
    responsePayload.assistant.reply = 'Here are some doctors I can recommend.';
    responsePayload.assistant.doctors = list;
  } else if (intent === 'view_appointments') {
    responsePayload.assistant.reply = 'Please provide patient name or phone to look up appointments.';
  } else if (intent === 'doctor_availability') {
    if (entities.doctor) {
      responsePayload.assistant.reply = `${entities.doctor} is generally available on weekdays. Please provide a preferred date to check exact availability.`;
    } else {
      responsePayload.assistant.reply = 'Which doctor are you asking about?';
    }
  } else if (intent === 'medical_records') {
    responsePayload.assistant.reply = 'I can fetch your reports — please provide your patient ID or email.';
  }

  // async, non-blocking conversation logging with simple PII redaction
  (async () => {
    try {
      const convFile = path.join(__dirname, 'conversation.json');
      let conv = [];
      try {
        if (fs.existsSync(convFile)) {
          const parsed = JSON.parse(await fs.promises.readFile(convFile, 'utf8') || '[]');
          conv = Array.isArray(parsed) ? parsed : [];
        }
      } catch (e) { conv = []; }
      // redact emails and phone-like numbers from user message for logs
      let safeMsg = text.replace(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '[REDACTED_EMAIL]');
      safeMsg = safeMsg.replace(/(\+?\d[\d\-\s]{6,}\d)/g, '[REDACTED_PHONE]');
      conv.push({ id: `m_${Date.now()}`, user: safeMsg, assistant: responsePayload.assistant.reply, timestamp: new Date().toISOString(), meta: { intent, entities } });
      await fs.promises.writeFile(convFile, JSON.stringify(conv, null, 2));
    } catch (e) {
      console.error('Conversation logging failed', e);
    }
  })();

  res.json(responsePayload);
});

// Basic health check
app.get('/api/health', (req, res) => res.json({ ok: true }));

// fallback to index
app.get('*', (req, res) => {
  const idx = path.join(__dirname, 'public', 'index.html');
  if (fs.existsSync(idx)) return res.sendFile(idx);
  res.status(404).send('Not found');
});

app.listen(PORT, () => {
  console.log(`MedAI server running on http://localhost:${PORT}`);
});
