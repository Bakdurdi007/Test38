const SUPABASE_URL = 'https://sqgdmanmnvioijducopi.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNxZ2RtYW5tbnZpb2lqZHVjb3BpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzA4Nzk1ODUsImV4cCI6MjA4NjQ1NTU4NX0.CmP9-bQaxQDAOKnVAlU4tkpRHmFlfXVEW2-tYJ52R90';

const _supabase = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let currentStudent = null;
let isScanning = true;
let activeTimer = null;

document.addEventListener('DOMContentLoaded', () => {
    checkSession();
    updateInstStats();
    initScanner();
    loadClientList();
    syncActiveLesson();
});

function checkSession() {
    const sessionStr = localStorage.getItem('inst_session');
    if (!sessionStr) {
        window.location.replace('index.html');
        return;
    }
    const session = JSON.parse(sessionStr);
    const nameEl = document.getElementById('inst-name');
    if (nameEl) nameEl.innerText = session.full_name;
    watchStatusChanges();
}

function playSound(type) {
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        if (type === 'warning') {
            osc.frequency.value = 440;
            gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.8);
            osc.start();
            osc.stop(ctx.currentTime + 0.8);
        } else if (type === 'finish') {
            osc.frequency.value = 580;
            gain.gain.setValueAtTime(0.1, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 3);
            osc.start();
            osc.stop(ctx.currentTime + 3);
        }
    } catch (e) { console.error("Audio xatosi:", e); }
}

async function syncActiveLesson() {
    const sessionStr = localStorage.getItem('inst_session');
    if (!sessionStr) return;
    const session = JSON.parse(sessionStr);

    const { data: inst } = await _supabase.from('instructors')
        .select('status, current_lesson_start')
        .eq('id', session.id).single();

    if (inst && inst.status === 'busy' && inst.current_lesson_start) {
        // Dars qachon boshlangan?
        const startTime = new Date(inst.current_lesson_start).getTime();

        // Bu yerda chek soatini olishimiz kerak (Masalan 1 soat)
        const { data: service } = await _supabase.from('school_services')
            .select('hours')
            .eq('instructor_id', session.id)
            .eq('is_active', true)
            .maybeSingle();

        if (service) {
            const durationMs = service.hours * 3600000;
            const elapsed = Date.now() - startTime;
            const remaining = durationMs - elapsed;

            if (remaining > 0) {
                startTimerDisplay(remaining);
            } else {
                await finalizeWorkTime(session.id);
            }
        }
    }
}

const html5QrCode = new Html5Qrcode("reader");

function initScanner() {
    html5QrCode.start({ facingMode: "environment" }, { fps: 10, qrbox: 250 }, onScanSuccess)
        .catch(err => console.error("Skaner xatosi:", err));
}

async function onScanSuccess(decodedText) {
    if (!isScanning) return;
    const session = JSON.parse(localStorage.getItem('inst_session'));

    // 1. Instruktor bandligini tekshirish
    const { data: inst } = await _supabase.from('instructors').select('status').eq('id', session.id).single();
    if (inst && inst.status === 'busy') {
        alert("Siz hozir bandsiz! Avvalgi darsni tugatmasdan yangisini boshlay olmaysiz.");
        return;
    }

    isScanning = false;
    // 2. Chekni tekshirish (Bandlik va aktivlik boyicha)
    const { data: service } = await _supabase.from('school_services')
        .select('*')
        .eq('unique_id', decodedText)
        .maybeSingle();

    if (service) {
        // Agar dars hozirda AKTIV bo'lsa (ya'ni boshqa instruktor hozir dars o'tayotgan bo'lsa)
        if (service.is_active === true) {
            alert("⚠️ BU CHEK BAND!\nHozirda boshqa instruktor ushbu mijoz bilan dars o'tmoqda.");
            isScanning = true;
            return;
        }

        // Agar chek oldin ishlatilgan bo'lsa (ixtiyoriy: agar chek 1 martalik bo'lsa)
        // if (service.service_start_time !== null && service.is_active === false) {
        //    alert("Bu chekdan foydalanib bo'lingan!");
        //    isScanning = true;
        //    return;
        // }

        currentStudent = service;
        showStudentModal(service);
    } else {
        alert("Chek topilmadi!");
        isScanning = true;
    }
}

function showStudentModal(service) {
    const modal = document.getElementById('studentModal');
    const dataArea = document.getElementById('modal-data');
    const footerArea = document.getElementById('modal-footer-btns');

    if (service.is_active === false) {
        dataArea.innerHTML = `<div style="text-align:center; padding: 20px;"><h2 style="color:#ef4444;">⚠️ YAROQSIZ CHEK</h2><p style="color:#94a3b8;">Bu chek ishlatilgan!</p></div>`;
        footerArea.innerHTML = `<button onclick="closeModal()" class="btn-cancel" style="width:100%">YOPISH</button>`;
    } else {
        dataArea.innerHTML = `
            <div class="mashgulot-info" style="text-align:left; line-height:1.8;">
                <h3 style="color:var(--accent); text-align:center;">Dars ma'lumotlari:</h3>
                <p>👤 <b>Ism:</b> ${service.full_name}</p>
                <p>🏢 <b>Markaz:</b> ${service.center_name}</p>
                <p>⌛ <b>Vaqt:</b> ${service.hours} soat</p>
                <p>💰 <b>Summa:</b> ${Number(service.payment_amount).toLocaleString()} UZS</p>
            </div>`;
        footerArea.innerHTML = `<button id="start-btn" onclick="confirmService()" class="btn-confirm" style="background:#10b981; color:white; width:100%; padding:14px; border-radius:10px; border:none; font-weight:bold; cursor:pointer;">BOSHLASH</button>`;
    }
    modal.style.display = 'flex';
}

async function confirmService() {
    if (!currentStudent) return;
    const session = JSON.parse(localStorage.getItem('inst_session'));
    const now = new Date().toISOString();

    try {
        // TRIGGER ishlashi uchun is_active: true va instructor_id yuboramiz
        const { error } = await _supabase.from('school_services').update({
            is_active: true,
            instructor_id: session.id,
            service_start_time: now
        }).eq('unique_id', currentStudent.unique_id);

        if (error) throw error;

        const hours = Number(currentStudent.hours) || 1;
        startTimerDisplay(hours * 3600000);
        closeModal();

        // 1 soniyadan keyin statistikani yangilaymiz (Trigger ulgurishi uchun)
        setTimeout(() => updateInstStats(), 1000);

    } catch (err) {
        alert("Xatolik: " + err.message);
    }
}

function executeLogout() {
    localStorage.clear();
    window.location.replace('index.html');
}

async function finalizeWorkTime(instructorId) {
    try {
        // 1. Shu instruktorning aktiv darsini topamiz
        const { data: lesson } = await _supabase
            .from('school_services')
            .select('unique_id')
            .eq('instructor_id', instructorId)
            .eq('is_active', true)
            .maybeSingle();

        if (lesson) {
            // 2. Uni FALSE qilamiz -> TRIGGER avtomatik pulni va vaqtni hisoblaydi
            await _supabase.from('school_services')
                .update({ is_active: false })
                .eq('unique_id', lesson.unique_id);
        }

        // UI-ni tozalash
        if (activeTimer) clearInterval(activeTimer);
        activeTimer = null;
        isScanning = true;

        await updateInstStats();
        await loadClientList();

        document.getElementById('reader').innerHTML = "";
        initScanner();

    } catch (e) {
        console.error("Vaqtni yakunlashda xato:", e);
    }
}

function startTimerDisplay(durationMs) {
    const readerDiv = document.getElementById('reader');
    if (!readerDiv) return;

    isScanning = false;
    if (activeTimer) clearInterval(activeTimer);

    // Sessiyadan instruktor ma'lumotlarini olish
    const sessionStr = localStorage.getItem('inst_session');
    const session = sessionStr ? JSON.parse(sessionStr) : {};

    // Agar car_number bo'lmasa, bo'sh joy qoldirmaslik uchun default qiymat
    const carNumber = session.car_number || "--- | --- ---";

    const endTime = Date.now() + durationMs;

    activeTimer = setInterval(async () => {
        const now = Date.now();
        const remaining = endTime - now;

        if (remaining <= 0) {
            clearInterval(activeTimer);
            activeTimer = null;
            playSound('finish');
            await finalizeWorkTime(session.id);
            return;
        }

        const h = Math.floor(remaining / 3600000);
        const m = Math.floor((remaining % 3600000) / 60000);
        const s = Math.floor((remaining % 60000) / 1000);

        // UI ni yangilash
        readerDiv.innerHTML = `
            <div class="timer-container" style="text-align:center; padding:30px; background:#1e293b; color:white; border-radius:15px; border:2px solid #22c55e; display: flex; flex-direction: column; align-items: center; gap: 15px;">
                <h3 style="color:#22c55e; margin:0; font-size: 16px; letter-spacing: 1px;">MASHG'ULOT KETMOQDA</h3>
                
                <div style="font-size:48px; font-weight:bold; font-family: 'Courier New', monospace; color: #ffffff; text-shadow: 0 0 10px rgba(34, 197, 94, 0.3);">
                    ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}
                </div>

                <div style="display: inline-flex; align-items: center; background: white; border: 2px solid #22c55e; border-radius: 6px; padding: 4px 15px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
                    <span style="font-size: 22px; font-weight: 800; color: #1a1a1a; font-family: Arial, sans-serif; letter-spacing: 1px; text-transform: uppercase;">
                        ${carNumber}
                    </span>
                </div>
            </div>`;

        if (h === 0 && s === 0 && (m === 10 || m === 5)) playSound('warning');

    }, 1000);
}

async function updateInstStats() {
    const sessionStr = localStorage.getItem('inst_session');
    if(!sessionStr) return;
    let session = JSON.parse(sessionStr);

    // Bazadan eng so'nggi ma'lumotlarni olish
    const { data: inst, error } = await _supabase
        .from('instructors')
        .select('*')
        .eq('id', session.id)
        .single();

    if (error) {
        console.error("Ma'lumot yangilashda xatolik:", error.message);
        return;
    }

    if (inst) {
        // 1. LocalStorage-dagi mashina raqamini har doim bazadagisi bilan sinxronlash
        if (inst.car_number !== session.car_number) {
            session.car_number = inst.car_number;
            localStorage.setItem('inst_session', JSON.stringify(session));
            console.log("Mashina raqami yangilandi:", inst.car_number);
        }

        // 2. Ishlagan soat (daily_hours minutda keladi, soatga o'tkazamiz)
        if(document.getElementById('total-hours')) {
            const hours = (Number(inst.daily_hours || 0) / 60).toFixed(1);
            document.getElementById('total-hours').innerText = hours;
        }

        // 3. Mijozlar soni
        if(document.getElementById('total-clients')) {
            document.getElementById('total-clients').innerText = inst.total_clients || 0;
        }

        // 4. Daromad (earned_money formatlash: 120000 -> 120,000 UZS)
        if(document.getElementById('estimated-salary')) {
            const salary = Number(inst.earned_money || 0).toLocaleString();
            document.getElementById('estimated-salary').innerText = salary + " UZS";
        }

        // 5. Interfeysdagi ism-sharif (agar headerda bo'lsa)
        if(document.getElementById('inst-name')) {
            document.getElementById('inst-name').innerText = inst.full_name;
        }
    }
}

async function loadClientList() {
    const sessionStr = localStorage.getItem('inst_session');
    if(!sessionStr) return;
    const session = JSON.parse(sessionStr);

    const { data } = await _supabase.from('services_history')
        .select('*')
        .eq('instructor_id', session.id)
        .order('created_at', {ascending: false})
        .limit(10);

    const listDiv = document.getElementById('client-list');
    if (listDiv && data) {
        listDiv.innerHTML = data.length > 0 ? data.map(s => `
            <div class="stat-card" style="text-align:left; margin-bottom:10px; border-left:4px solid var(--accent)">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div><b>${s.student_name}</b><br><small>${new Date(s.created_at).toLocaleString()}</small></div>
                    <span style="color:var(--accent); font-weight:bold;">${s.actual_hours > 0 ? '+' + s.actual_hours + ' s' : 'Jarayonda'}</span>
                </div>
            </div>`).join('') : `<p style="color:#94a3b8; text-align:center;">Hozircha mijozlar yo'q</p>`;
    }
}

function closeModal() {
    const modal = document.getElementById('studentModal');
    if (modal) modal.style.display = 'none';
    if (!activeTimer) isScanning = true;
    currentStudent = null;
}

function confirmLogout() {
    const modal = document.getElementById('studentModal');
    const dataArea = document.getElementById('modal-data');
    const footerArea = document.getElementById('modal-footer-btns');

    dataArea.innerHTML = `
        <div style="text-align:center; padding: 20px;">
            <h2 style="color:#ffffff; margin-bottom:10px;">Chiqish</h2>
            <p style="color:#94a3b8;">Haqiqatan ham tizimdan chiqmoqchimisiz?</p>
        </div>`;

    footerArea.innerHTML = `
        <div style="display:flex; gap:10px; width:100%;">
            <button onclick="executeLogout()" style="flex:1; background:#ef4444; color:white; border:none; padding:12px; border-radius:8px; font-weight:bold; cursor:pointer;">HA, CHIQISH</button>
            <button onclick="closeModal()" style="flex:1; background:#64748b; color:white; border:none; padding:12px; border-radius:8px; font-weight:bold; cursor:pointer;">YO'Q</button>
        </div>`;

    modal.style.display = 'flex';
}

function watchStatusChanges() {
    const sessionStr = localStorage.getItem('inst_session');
    if (!sessionStr) return;
    const session = JSON.parse(sessionStr);

    _supabase.removeAllChannels();

    const channel = _supabase.channel('status-changes')
        .on('postgres_changes', {
            event: 'UPDATE',
            schema: 'public',
            table: 'instructors',
            filter: `id=eq.${session.id}`
        }, async (payload) => {
            console.log("Status o'zgardi:", payload.new.status);

            // Muhim: Agar admin to'xtatsa status 'active'ga o'tadi
            if (payload.new.status === 'active' && payload.old.status === 'busy') {
                if (activeTimer) {
                    clearInterval(activeTimer);
                    activeTimer = null;
                }

                isScanning = true;

                // Ma'lumotlarni yangilash
                await updateInstStats();
                await loadClientList();

                // Skanerni qayta tiklash
                const readerDiv = document.getElementById('reader');
                if (readerDiv) {
                    readerDiv.innerHTML = "";
                    try { await html5QrCode.stop(); } catch(e) {}
                    initScanner();
                }

                alert("Dars admin tomonidan to'xtatildi!");
            }
        })
        .subscribe((status) => {
            console.log("Realtime holati:", status);
        });
}