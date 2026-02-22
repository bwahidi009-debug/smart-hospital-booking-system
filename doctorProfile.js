const params = new URLSearchParams(window.location.search);
const id = params.get('id');

async function loadDoctor(){
    try{
        const res = await fetch(`/api/doctor/${encodeURIComponent(id)}`);
        if(!res.ok) throw new Error('Failed');
        const doc = await res.json();
        document.getElementById('doctorProfile').innerHTML = `
            <h2>${doc.name || 'Unknown'}</h2>
            <h4>${doc.specialty || doc.speciality || ''}</h4>
            <p><b>Experience:</b> ${doc.experience || ''}</p>
            <p><b>Education:</b> ${doc.education || ''}</p>
            <p>${doc.about || ''}</p>
            <h3>⭐ ${doc.rating || 4.5}</h3>
        `;
    } catch(e){ console.error('loadDoctor failed', e); document.getElementById('doctorProfile').innerText = 'Failed to load doctor.'; }
}

function goBack(){ window.location.href = 'doctors.html'; }

loadDoctor();
