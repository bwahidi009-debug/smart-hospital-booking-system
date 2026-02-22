const API_URL = '/api';

// Load and display bookings
async function loadAndDisplayBookings() {
    try {
        const response = await fetch(API_URL + '/bookings');
        const bookings = await response.json();
        displayBookings(bookings);
    } catch (error) {
        console.error('Error loading bookings:', error);
    }
}

function displayBookings(bookings) {
    const grid = document.querySelector('.appointments-grid');
    if (!bookings || bookings.length === 0) {
        grid.innerHTML = '<div style="grid-column: 1/-1; text-align: center; padding: 2rem; color: #999;">No bookings yet. Book an appointment to get started!</div>';
        return;
    }
    grid.innerHTML = bookings.map(booking => {
        const patient = booking.name || 'Unknown';
        const doctor = booking.department || 'Not assigned';
        const dateStr = booking.appointmentDate ? new Date(booking.appointmentDate).toLocaleDateString() : 'Unknown Date';
        const timeStr = booking.appointmentTime || 'Not specified';
        const avatar = (patient || '--').split(' ').slice(0, 2).map(n => n[0] || '').join('').toUpperCase();
        return `
        <div class="appointment-card">
            <div class="doctor-info">
                <div class="doctor-avatar">${avatar}</div>
                <div class="doctor-details">
                    <h4>${doctor}</h4>
                    <p>${patient}</p>
                </div>
            </div>
            <div style="padding: 0 1.5rem;">
                <p>📅 ${dateStr}, ${timeStr}</p>
            </div>
            <span class="appointment-status status-confirmed">Confirmed</span>
        </div>
        `;
    }).join('');
}

// Legacy Bootstrap booking modal removed — use openBooking() in index.html

// Handle booking form submission
document.addEventListener('DOMContentLoaded', function() {
    const bookingForm = document.getElementById('bookingForm');
    if (bookingForm) {
        bookingForm.addEventListener('submit', async function(e) {
            e.preventDefault();
            try {
                const payload = {
                    name: document.getElementById('bookName').value,
                    phone: document.getElementById('bookPhone').value,
                    age: document.getElementById('bookAge').value,
                    departmentId: document.getElementById('bookDoctorId').value,
                    department: document.getElementById('bookDept').selectedOptions[0]?.text || '',
                    appointmentDate: document.getElementById('bookDate').value,
                    appointmentTime: document.getElementById('bookTime').value || '10:00 AM',
                    symptoms: document.getElementById('bookNotes').value,
                    status: 'confirmed'
                };
                const response = await fetch(API_URL + '/bookings', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                if (!response.ok) throw new Error('Failed to book');
                const booking = await response.json();
                alert(`✓ Appointment confirmed!\n\nBooking ID: ${booking.id}`);
                // hide booking modal in a safe, backward-compatible way
                if (typeof closeBooking === 'function') {
                    try { closeBooking(); } catch(e){}
                } else if (window.bootstrap) {
                    const modal = bootstrap.Modal.getInstance(document.getElementById('bookModal'));
                    if (modal) modal.hide();
                }
                if (document.getElementById('bookingForm')) document.getElementById('bookingForm').reset();
                loadAndDisplayBookings();
            } catch (error) {
                console.error('Booking error:', error);
                alert('Error booking appointment.');
            }
        });
    }

    loadAndDisplayBookings();

    // Smooth scrolling for navigation links
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', function (e) {
            e.preventDefault();
            const target = document.querySelector(this.getAttribute('href'));
            if (target) {
                target.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });
            }
        });
    });
});

// Simple chat sender that posts to /chat (if chat UI exists on page)
async function sendMessage() {
    const input = document.getElementById('messageInput');
    if (!input) return; // chat UI not present on this page
    const message = input.value;
    if (!message) return;

    try {
        const resp = await fetch('/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message })
        });
        const data = await resp.json();
        const chatBox = document.getElementById('chatBox');
        if (chatBox) {
            chatBox.innerHTML += `<div><strong>You:</strong> ${message}</div><div><strong>Bot:</strong> ${data.reply}</div>`;
            chatBox.scrollTop = chatBox.scrollHeight;
        }
        input.value = '';
    } catch (e) {
        console.error('Chat send failed', e);
        alert('Failed to send message');
    }
}

// New: search against real backend and render results
async function searchDoctorsBackend(){
    const name = (document.getElementById('searchQuery') && document.getElementById('searchQuery').value) || '';
    const specialty = (document.getElementById('specialty') && document.getElementById('specialty').value) || '';
    const date = (document.getElementById('searchDate') && document.getElementById('searchDate').value) || '';
    const time = (document.getElementById('searchTime') && document.getElementById('searchTime').value) || '';

    try {
        // fetch a large page and filter client-side (server supports pagination only)
        const resp = await fetch('/api/doctors?page=1&limit=100');
        if (!resp.ok) throw new Error('Failed');
        const data = await resp.json();
        const all = data.doctors || [];
        const filtered = all.filter(d => {
            const qName = (d.name || '').toLowerCase();
            const qSpec = (d.speciality || d.specialty || '').toLowerCase();
            if (name && !qName.includes(name.toLowerCase())) return false;
            if (specialty && !qSpec.includes(specialty.toLowerCase())) return false;
            return true;
        });
        const results = document.getElementById('results');
        results.innerHTML = '';
        if (!filtered || filtered.length === 0) {
            results.innerHTML = '<h3 style="grid-column:1/-1; text-align:center;">No doctors available</h3>';
            return;
        }
                filtered.forEach((doc, idx) => {
                        const div = document.createElement('div');
                        div.className = 'doctor-card horizontal fade-in';
                        const emoji = (idx % 2 === 0) ? '👨‍⚕️' : '👩‍⚕️';
                        div.innerHTML = `
                                <div class="doc-photo emoji">${emoji}</div>
                                <div class="doctor-body">
                                    <h3>${doc.name}</h3>
                                    <p class="specialty">${doc.specialty || doc.speciality || ''}</p>
                                    <p class="about">${(doc.about || '').substring(0,140)}</p>
                                    <div class="meta">⭐ <strong>${doc.rating ?? 4.5}</strong> · Fee: PKR ${doc.fee || '—'}</div>
                                    <div class="actions">
                                        <button class="btn btn-primary" onclick="bookDoctor('${doc.id}')">Book</button>
                                        <button class="btn btn-secondary" onclick="viewDoctor('${doc.id}')">View Info</button>
                                    </div>
                                </div>
                        `;
                        results.appendChild(div);
                });
    } catch (e) {
        console.error(e);
        alert('Search failed');
    }
}

// Universal renderer used by home and directory
function renderDoctors(doctors, containerId){
    const container = document.getElementById(containerId);
    if(!container) return;
    container.innerHTML = '';
    doctors.forEach((doc, idx) => {
        const div = document.createElement('div');
        div.className = 'doctor-card horizontal fade-in';
        const emoji = (idx % 2 === 0) ? '👨‍⚕️' : '👩‍⚕️';
        div.innerHTML = `
            <div class="doc-photo emoji">${emoji}</div>
            <div class="doctor-body">
              <h3>${doc.name}</h3>
              <p class="specialty">${doc.specialty || doc.speciality || ''}</p>
              <p class="about">${(doc.about || '').substring(0,140)}</p>
              <div class="meta">⭐ <strong>${doc.rating ?? 4.5}</strong></div>
              <div class="actions"><button class="btn btn-secondary" onclick="viewDoctor('${doc.id}')">View Info</button></div>
            </div>
        `;
        container.appendChild(div);
    });
}

// Backwards-compatibility alias
const displayDoctors = renderDoctors;

// Load first page and show 4 doctors on home
async function loadHomeDoctors(){
    try{
        const resp = await fetch('/api/doctors?page=1&limit=4');
        if(!resp.ok) return;
        const data = await resp.json();
        renderDoctors(data.doctors || [], 'homeDoctors');
    } catch(e){ console.error('loadHomeDoctors failed', e); }
}

function openDoctorsPage(){ window.location.href = 'doctors.html'; }

// Navigate to doctor profile
function viewDoctor(id){ window.location.href = `doctor.html?id=${id}`; }

// run on load (safe when container missing)
document.addEventListener('DOMContentLoaded', ()=>{ loadHomeDoctors(); });

// Book doctor (calls /api/book)
async function bookDoctor(id){
    const date = (document.getElementById('searchDate') && document.getElementById('searchDate').value) || '';
    const time = (document.getElementById('searchTime') && document.getElementById('searchTime').value) || '';
    if (!date || !time) { alert('Select date and time first'); return; }
    try {
        const r = await fetch('/api/book', {
            method: 'POST',
            headers: {'Content-Type':'application/json'},
            body: JSON.stringify({ doctorId: id, date, time })
        });
        if (!r.ok) throw new Error('Failed to book');
        const data = await r.json();
        if (!data.success) {
            alert(data.message || 'Could not book appointment');
        } else {
            alert('Appointment booked successfully!');
            loadAndDisplayBookings();
        }
    } catch (e) {
        console.error(e);
        alert('Booking failed');
    }
}

// View doctor schedule (simple alert)
async function viewSchedule(id){
    try{
        const r = await fetch(`/api/doctor/${encodeURIComponent(id)}/schedule`);
        if (!r.ok) throw new Error('Failed');
        const schedule = await r.json();
        let output = 'Doctor Schedule:\n\n';
        for (let date in schedule) {
            output += date + ':\n';
            (schedule[date] || []).forEach(time => { output += '  - ' + time + '\n'; });
            output += '\n';
        }
        alert(output);
    } catch (e){
        console.error(e);
        alert('Could not load schedule');
    }
}

    // ===============================
    // CUSTOM BOOKING MODAL CONTROLLER + DOCTOR/TIME LOADER
    // ===============================

    // Global doctors cache
    let allDoctors = [];

    async function loadDoctorsIntoSelect(){
        try{
            const resp = await fetch('/api/doctors');
            if (!resp.ok) throw new Error('Failed to load doctors');
            const data = await resp.json();
            // API may return { doctors: [...] } or an array directly
            allDoctors = Array.isArray(data) ? data : (data.doctors || []);

            // populate known select ids (support both variants)
            const selects = [];
            const s1 = document.getElementById('bookDept'); if (s1) selects.push(s1);
            const s2 = document.getElementById('doctor'); if (s2) selects.push(s2);
            const s3 = document.getElementById('bookDoctorId'); if (s3) selects.push(s3);

            selects.forEach(select => {
                select.innerHTML = '<option value="">Select Doctor</option>';
                allDoctors.forEach(doc => {
                    const opt = document.createElement('option');
                    opt.value = doc.id || doc._id || doc.uuid || '';
                    opt.textContent = doc.name || doc.fullName || doc.title || 'Doctor';
                    if (doc.fee) opt.dataset.fee = doc.fee;
                    select.appendChild(opt);
                });
            });

        }catch(e){ console.error('Doctor load error:', e); }
    }

    async function openBooking() {
        const modal = document.getElementById('bookingModal');
        if (!modal) return;

        modal.style.display = 'flex';
        document.body.classList.add('modal-open');

        // ensure doctor list is loaded for the modal
        await loadDoctorsIntoSelect();
    }

    function closeBooking() {
        const modal = document.getElementById('bookingModal');
        if (!modal) return;

        modal.style.display = 'none';
        document.body.classList.remove('modal-open');
    }

    // When doctor or date changes, update fee and available times
    document.addEventListener('change', function(e){
        const targetId = e.target && e.target.id;

        // doctor changed (support multiple ids)
        if (targetId === 'bookDept' || targetId === 'doctor' || targetId === 'bookDoctorId'){
            const doctorId = e.target.value;
            const doctor = allDoctors.find(d => String(d.id || d._id || d.uuid) === String(doctorId));
            const feeEl = document.getElementById('fee');
            const timeEl = document.getElementById('bookTime') || document.getElementById('time');

            if (doctor && feeEl) {
                feeEl.value = doctor.fee || '';
            }
            if (timeEl) {
                timeEl.innerHTML = '<option value="">Select Time</option>';
            }
        }

        // date changed (support both ids)
        if (targetId === 'bookDate' || targetId === 'date'){
            loadAvailableTimes();
        }
    });

    function loadAvailableTimes(){
        const doctorId = (document.getElementById('bookDept') || document.getElementById('doctor') || document.getElementById('bookDoctorId'))?.value;
        const date = (document.getElementById('bookDate') || document.getElementById('date'))?.value;
        const timeSelect = document.getElementById('bookTime') || document.getElementById('time');
        if (!doctorId || !date || !timeSelect) return;

        const doctor = allDoctors.find(d => String(d.id || d._id || d.uuid) === String(doctorId));
        if (!doctor) return;

        // doctor.available expected as { 'YYYY-MM-DD': ['10:00','11:00'] }
        const available = doctor.available || {};
        const slots = available[date] || [];

        timeSelect.innerHTML = '<option value="">Select Time</option>';
        if (!slots || slots.length === 0){
            timeSelect.innerHTML += '<option disabled>No slots available</option>';
            return;
        }
        slots.forEach(t => {
            const o = document.createElement('option'); o.value = t; o.textContent = t; timeSelect.appendChild(o);
        });
    }
