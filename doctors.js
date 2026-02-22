let currentPage = 1;
let totalPages = 1;

async function loadDoctors(page=1){
    try{
        const res = await fetch(`/api/doctors?page=${page}&limit=5`);
        if(!res.ok) throw new Error('Failed to fetch doctors');
        const data = await res.json();
        // Support both shapes: { doctors:[], page, totalPages } or plain array
        const doctors = Array.isArray(data) ? data : (data.doctors || []);
        currentPage = data && data.page ? data.page : page;
        totalPages = data && data.totalPages ? data.totalPages : Math.max(1, Math.ceil((data.total||doctors.length)/5));
        document.getElementById('pageNumber').innerText = `Page ${currentPage} / ${totalPages}`;
        renderDoctors(doctors, 'doctorsContainer');
    } catch(e){ console.error('loadDoctors failed', e); document.getElementById('pageNumber').innerText = `Page ${currentPage} / ${totalPages}`; }
}

function nextPage(){ if(currentPage < totalPages) loadDoctors(currentPage+1); }
function prevPage(){ if(currentPage > 1) loadDoctors(currentPage-1); }
function goHome(){ window.location.href = 'index.html'; }

window.onload = () => loadDoctors(1);
