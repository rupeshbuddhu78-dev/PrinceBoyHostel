'use strict';
/* ---------- helpers ---------- */
const $ = (s) => document.querySelector(s), app = $('#app'), dlg = $('#dlg');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const rs = (n) => '₹' + Number(n).toLocaleString('en-IN');
const MON = ['Jan', 'Feb', 'March', 'Apr', 'May', 'June', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const mName = (m) => (m === 'deposit' ? 'Security deposit' : `${MONTH[m.slice(5) - 1]} ${m.slice(0, 4)}`);
const dmy = (d) => (d ? d.slice(0, 10).split('-').reverse().join('-') : '');
const addM = (m, n) => { const t = m.slice(0, 4) * 12 + +m.slice(5) - 1 + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; };
const docName = (d) => esc(d.label || D.doc_types.find((t) => t.id === d.kind)?.name || 'Document');
const docPick = (t) => `<label class="pick">${esc(t.name)}<input type="file" name="${t.id}" accept="image/*,.heic,.heif,application/pdf"></label>`;
const docPicks = () => `<div class="grid" id="picks">${D.doc_types.map(docPick).join('')}</div><div><label for="docname">Need another document?</label><div class="row"><input class="grow" id="docname" maxlength="60" placeholder="Document name, for example College ID"><button type="button" class="btn" data-a="add-doc">Add</button></div><p class="soft small">It is also added to the student registration form.</p></div>`;
const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
const byId = (list, id) => list.find((x) => x.id === +id);
const tag = (s) => (s.room ? `<span class="tag">${esc(s.room)}</span>` : '<span class="soft">-</span>');
const rName = (t) => esc(D.room_types.find((x) => x.id === t)?.name || '');
const nBeds = (n) => `${n} ${n === 1 ? 'bed' : 'beds'}`;
const opts = (list, val, first) => (first ? `<option value="">${first}</option>` : '') + list.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(val ?? '') ? ' selected' : ''}>${esc(t)}</option>`).join('');
const wa = (n, t) => `https://wa.me/91${n}?text=${encodeURIComponent(t)}`;
let toastT; const toast = (t) => { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { e.hidden = true; }, 3000); };

let D, last = '', page = 'home', arg = null;
const F = { month: '', branch: '', status: '', q: '', sbranch: '', stype: '', sstatus: 'active', year: '' };
const month = () => D.today.slice(0, 7);
const branch = (s) => byId(D.branches, s.branch_id)?.name || '';
const rOpts = () => D.room_types.map((t) => [t.id, t.name]);
const bOpts = () => D.branches.map((b) => [b.id, b.name]);
const left = (c) => c.amount - c.paid;
const late = (c) => left(c) > 0 && (c.month === 'deposit' || c.month < month() || (c.month === month() && +D.today.slice(8) > D.settings.due_day));
const cState = (c) => (!c.amount ? ['', 'Waived'] : left(c) <= 0 ? ['paid', 'Paid'] : c.paid ? ['part', 'Part paid'] : late(c) ? ['due', 'Due'] : ['', 'Pending']);
const st = ([c, t]) => `<span class="st ${c}">${t}</span>`;
const SS = { pending: 'New form', active: 'Staying', left: 'Left' };
const dueOf = (s) => sum(D.charges.filter((c) => c.student_id === s.id && (c.month === 'deposit' || c.month <= month())), left);
// Rooms of one branch, by type. Only students who are staying take up a bed.
const inBranch = (b) => D.students.filter((s) => s.branch_id === b.id && s.status === 'active');
const roomsOf = (b) => D.room_types.filter((x) => b[x.id]).map(({ id: t, name, beds: size }) => { const beds = b[t] * size, used = inBranch(b).filter((s) => s.room_type === t).length; return { t, name, rooms: b[t], beds, used, free: Math.max(0, beds - used) }; });
const freeBeds = (b) => Math.max(0, b.beds - inBranch(b).length);
const roomBars = (b) => {
  const l = roomsOf(b); if (!l.length) return `<p class="soft">Room numbers are not added yet. <button class="btn s" data-a="branch" data-id="${b.id}">Add rooms</button></p>`;
  const unset = inBranch(b).filter((s) => !s.room_type).length;
  return l.map((r) => `<button class="room" data-a="room-students" data-id="${b.id}" data-type="${r.t}"><span class="row"><b class="grow">${esc(r.name)}</b>${st(r.free ? (r.used ? ['part', `${r.free} free`] : ['paid', 'All free']) : ['due', 'Full'])}</span><span class="t"><i style="width:${Math.min(100, r.used / r.beds * 100)}%"></i></span><span class="small soft">${r.used} of ${r.beds} beds occupied, ${r.rooms} ${r.rooms === 1 ? 'room' : 'rooms'}</span></button>`).join('')
    + (unset ? `<p class="warn small">${unset} ${unset === 1 ? 'student has' : 'students have'} no room type. Set it with Edit on the student page.</p>` : '');
};
const joinUrl = () => `${location.origin}/join/${D.settings.join_token}`;
const joinText = () => `${D.settings.hostel}: please fill in this admission form\n${joinUrl()}`;

/* ---------- pages ---------- */
const linkBox = () => `<div class="link"><h2>Student registration link</h2><p>Send this link to a student. They appear on your dashboard as soon as they submit the form.</p><div class="row"><input class="grow" id="joinlink" readonly aria-label="Registration link" value="${esc(joinUrl())}"><button class="btn brass" data-a="copy">Copy link</button><a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(joinText())}">Send on WhatsApp</a></div>${/^(localhost|127\.|\[::1)/.test(location.hostname) ? '<p class="warn">The website is running only on this computer, so this link will not open on other phones. The real link will show here once the website is hosted online.</p>' : ''}${D.branches.length ? '' : '<p class="warn">Create a branch first. The form opens only after that.</p>'}</div>`;
const V = {
  home() {
    const m = month(), cs = D.charges.filter((c) => c.month === m), tot = sum(cs, (c) => c.amount), paid = sum(cs, (c) => c.paid);
    const act = D.students.filter((s) => s.status === 'active'), pend = D.students.filter((s) => s.status === 'pending').sort((a, b) => b.id - a.id);
    const dues = D.students.map((s) => [s, sum(D.charges.filter((c) => c.student_id === s.id && late(c)), left)]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]);
    const beds = sum(D.branches, (b) => b.beds);
    if (!D.branches.length) return `<div class="head"><h1>Dashboard</h1></div><div class="empty"><h2>Start by creating a branch</h2><p>After that you can add students and send the registration link.</p><button class="btn main" data-a="branch">Create branch</button></div>`;
    return `<div class="head"><h1>Dashboard</h1><div class="row"><button class="btn" data-a="copy">Copy link</button><button class="btn main" data-a="student">Add student</button></div></div>
    <div class="wall"><div class="top"><div><span>Collected in ${mName(m)}</span><br><strong class="num">${rs(paid)}</strong></div><span class="num">of ${rs(tot)}</span></div>
    <div class="meter"><i style="width:${tot ? paid / tot * 100 : 0}%"></i></div>
    <div class="facts"><a href="#students"><b>${act.length}</b><span>Students staying</span></a><a href="#branches"><b>${beds ? sum(D.branches, freeBeds) : '-'}</b><span>Beds free</span></a><div><b>${pend.length}</b><span>New forms</span></div><a href="#fees"><b class="num">${rs(sum(dues, (d) => d[1]))}</b><span>Total overdue</span></a></div></div>
    <section><h2>Rooms</h2><div class="cards">${D.branches.map((b) => `<div class="card"><h3>${esc(b.name)}</h3>${roomBars(b)}</div>`).join('')}</div></section>
    <section><h2>New registrations</h2>${pend.length ? `<table class="stack"><thead><tr><th>Name</th><th>Branch</th><th>Room wanted</th><th>WhatsApp</th><th>Submitted</th><th></th></tr></thead><tbody>${pend.map((s) => `<tr><td><a class="who" href="#student-${s.id}">${esc(s.name)}</a>${D.students.some((o) => o.id !== s.id && o.whatsapp === s.whatsapp) ? ' <span class="st pending">Number already exists</span>' : ''}</td><td data-l="Branch">${esc(branch(s))}</td><td data-l="Room wanted">${rName(s.room_type) || '-'}</td><td data-l="WhatsApp" class="num">${s.whatsapp}</td><td data-l="Submitted" class="num">${new Date(s.created).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</td><td><span class="row"><a class="btn s" href="#student-${s.id}">View details</a><button class="btn main s" data-a="activate" data-id="${s.id}">Admit</button><button class="btn red s" data-a="del-student" data-id="${s.id}">Delete</button></span></td></tr>`).join('')}</tbody></table>` : '<p class="soft">No new forms yet. Send the link, and submitted forms will show here.</p>'}</section>
    <section>${linkBox()}</section>
    <section class="two"><div><h2>This month by branch</h2>${D.branches.map((b) => { const x = cs.filter((c) => byId(D.students, c.student_id).branch_id === b.id), t = sum(x, (c) => c.amount), p = sum(x, (c) => c.paid); return `<div class="bar"><span>${esc(b.name)}</span><span class="t"><i style="width:${t ? p / t * 100 : 0}%"></i></span><span class="num">${rs(p)} / ${rs(t)}</span></div>`; }).join('')}</div>
    <div><h2>Who has overdue fees</h2>${dues.length ? dues.slice(0, 8).map(([s, d]) => `<div class="row" style="padding:8px 0;border-bottom:1px solid var(--line)"><a class="grow" href="#student-${s.id}">${esc(s.name)}</a>${tag(s)}<b class="num">${rs(d)}</b></div>`).join('') + (dues.length > 8 ? `<p style="margin-top:10px"><a href="#fees">See ${dues.length - 8} more</a></p>` : '') : '<p class="soft">No one has overdue fees.</p>'}</div></section>`;
  },
  students() {
    return `<div class="head"><h1>Students</h1><div class="row"><button class="btn" data-a="csv-students">Excel (CSV)</button><button class="btn main" data-a="student">Add student</button></div></div>
    <div class="filters"><input type="search" data-f="q" aria-label="Search" placeholder="Search name, room or number" value="${esc(F.q)}"><select data-f="sbranch" aria-label="Branch">${opts(bOpts(), F.sbranch, 'All branches')}</select><select data-f="sstatus" aria-label="Status">${opts(Object.entries(SS), F.sstatus, 'All students')}</select><select data-f="stype" aria-label="Room type">${opts(rOpts(), F.stype, 'All room types')}</select></div><div id="list"></div>`;
  },
  student() {
    const s = byId(D.students, arg); if (!s) return '<div class="empty"><h2>Student not found</h2><a class="btn" href="#students">All students</a></div>';
    const cs = D.charges.filter((c) => c.student_id === s.id).sort((a, b) => (b.month === 'deposit') - (a.month === 'deposit') || b.month.localeCompare(a.month));
    const ids = new Set(cs.map((c) => c.id)), ps = D.payments.filter((p) => ids.has(p.charge_id)), docs = D.documents.filter((d) => d.student_id === s.id), due = dueOf(s);
    const i = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
    return `<div class="head"><div><a href="#students">All students</a><h1>${esc(s.name)}</h1><div class="row">${tag(s)} <span>${esc(branch(s))}</span>${st([s.status, SS[s.status]])}</div></div><div class="row">
    ${s.status !== 'active' ? `<button class="btn main" data-a="activate" data-id="${s.id}">${s.status === 'pending' ? 'Admit' : 'Make active again'}</button>` : ''}<a class="btn" target="_blank" rel="noopener" href="https://wa.me/91${s.whatsapp}">WhatsApp</a><button class="btn" data-a="student" data-id="${s.id}">Edit</button>${s.status === 'active' ? `<button class="btn" data-a="leave" data-id="${s.id}">Mark as left</button>` : ''}<button class="btn red" data-a="del-student" data-id="${s.id}">${s.status === 'pending' ? 'Delete form' : 'Delete'}</button></div></div>
    <div class="two"><div><h2>Details</h2><dl class="info">${i(s.status === 'pending' ? 'Room wanted' : 'Room type', rName(s.room_type))}${i('WhatsApp', s.whatsapp)}${i('Aadhaar', s.aadhaar && `<span id="aadhaar">XXXX XXXX ${s.aadhaar}</span> <button class="btn s" data-a="aadhaar" data-id="${s.id}">Show full</button>`)}${i('Guardian', esc([s.guardian, s.guardian_phone].filter(Boolean).join(', ')))}${i('Address', esc(s.address))}${i('College / work', esc(s.institute))}${i('Email', esc(s.email))}${i('Date of birth', dmy(s.dob))}${i('Gender', esc(s.gender))}${i('Joining date', dmy(s.join_date))}${i('Leaving date', dmy(s.leave_date))}${s.status === 'pending' ? '' : i('Fee plan', esc(byId(D.plans, s.plan_id)?.name || 'Custom fee')) + i('Monthly fee', rs(s.monthly_fee))}</dl></div>
    <div><h2>Documents</h2><div class="docs">${docs.map((d) => `<div class="doc"><a href="/documents/${d.id}" target="_blank">${/jpeg|png|webp|gif|avif|bmp/.test(d.mime) ? `<img loading="lazy" src="/documents/${d.id}" alt="${docName(d)}">` : d.mime === 'application/pdf' ? 'Open PDF' : 'Open file'}</a>${docName(d)}<br><button data-a="del-doc" data-id="${d.id}">Remove</button></div>`).join('')}</div>${docs.length ? '' : '<p class="soft">No documents.</p>'}<p style="margin-top:10px"><button class="btn s" data-a="doc" data-id="${s.id}">Add document</button></p></div></div>
    ${s.status === 'pending' ? '<section><p class="warn">You set the room and fee plan when you admit the student. After that, the fee is added automatically every month.</p></section>' : `<section><div class="head"><h2>Monthly fees${due > 0 ? `: ${rs(due)} due` : ''}</h2>${s.status === 'active' ? `<button class="btn s" data-a="advance" data-id="${s.id}">Add next month (advance)</button>` : ''}</div>
    ${cs.length ? `<table class="stack"><thead><tr><th>Month</th><th class="r">Fee</th><th class="r">Paid</th><th class="r">Due</th><th>Status</th><th></th></tr></thead><tbody>${cs.map((c) => `<tr><td><b>${mName(c.month)}</b></td>${money(c)}<td><span class="row">${left(c) > 0 ? `<button class="btn main s" data-a="pay" data-id="${c.id}">Collect fee</button>` : ''}<button class="btn s" data-a="charge" data-id="${c.id}">Change amount</button></span></td></tr>`).join('')}</tbody></table>` : `<p class="soft">Fees start from ${mName(s.fee_start)}.</p>`}</section>
    <section><h2>Payments and receipts</h2>${ps.length ? `<table class="stack"><thead><tr><th>Date</th><th>For</th><th class="r">Amount</th><th>Method</th><th></th></tr></thead><tbody>${ps.map((p) => { const c = byId(cs, p.charge_id); return `<tr><td data-l="Date" class="num">${dmy(p.date)}</td><td data-l="For">${mName(c.month)}</td><td data-l="Amount" class="r num"><b>${rs(p.amount)}</b></td><td data-l="Method">${p.mode}${p.note ? ', ' + esc(p.note) : ''}</td><td><span class="row"><a class="btn s" target="_blank" href="/receipt/${p.id}">Receipt</a><a class="btn s" target="_blank" rel="noopener" href="${esc(wa(s.whatsapp, `Hello ${s.name}, we received ${rs(p.amount)} for ${mName(c.month)} (${p.mode}, ${dmy(p.date)}). Receipt no. ${p.id}. ${left(c) ? 'Balance due: ' + rs(left(c)) + '. ' : ''}Thank you, ${D.settings.hostel}`))}">WhatsApp</a><button class="btn red s" data-a="del-pay" data-id="${p.id}">Remove</button></span></td></tr>`; }).join('')}</tbody></table>` : '<p class="soft">No payments yet.</p>'}</section>`}`;
  },
  fees() {
    const ms = [...new Set([month(), ...D.charges.map((c) => c.month).filter((m) => m !== 'deposit')])].sort().reverse(); if (!ms.includes(F.month)) F.month = month();
    const ys = [...new Set(ms.map((m) => m.slice(0, 4)))];
    return `<div class="head"><h1>Fees</h1><div class="row"><button class="btn" data-a="year">${F.year ? 'View one month' : 'View full year'}</button><button class="btn" data-a="csv-fees">Excel (CSV)</button></div></div>
    <div class="filters">${F.year ? `<select data-f="year" aria-label="Year">${opts(ys.map((y) => [y, y]), F.year)}</select>` : `<select data-f="month" aria-label="Month">${opts([...ms, 'deposit'].map((m) => [m, mName(m)]), F.month)}</select>`}<select data-f="branch" aria-label="Branch">${opts(bOpts(), F.branch, 'All branches')}</select>${F.year ? '' : `<select data-f="status" aria-label="Status">${opts([['due', 'Due only'], ['paid', 'Paid only']], F.status, 'All')}</select>`}</div><div id="list"></div>`;
  },
  branches() {
    return `<div class="head"><h1>Branches</h1><button class="btn main" data-a="branch">Create branch</button></div>${D.branches.length ? `<div class="cards">${D.branches.map((b) => { const a = inBranch(b); return `<div class="card"><h2>${esc(b.name)}</h2><p class="soft">${esc(b.address || 'No address added')}</p><dl><dt>Students</dt><dd><b>${a.length}</b></dd>${b.beds ? `<dt>Free beds</dt><dd><b>${freeBeds(b)}</b> / ${b.beds}</dd>` : ''}<dt>Total monthly fees</dt><dd class="num">${rs(sum(a, (s) => s.monthly_fee))}</dd>${b.phone ? `<dt>Phone</dt><dd>${b.phone}</dd>` : ''}</dl>${roomBars(b)}<div class="row"><button class="btn s" data-a="branch-students" data-id="${b.id}">View students</button><button class="btn s" data-a="branch" data-id="${b.id}">Edit</button><button class="btn red s" data-a="del-branch" data-id="${b.id}">Delete</button></div></div>`; }).join('')}</div>` : '<div class="empty"><h2>No branches yet</h2><button class="btn main" data-a="branch">Create first branch</button></div>'}
    <section><div class="head"><div><h2>Room types</h2><p class="soft">These can be used in every branch.</p></div><button class="btn" data-a="room-type">Add room type</button></div><table class="stack"><thead><tr><th>Type</th><th>Beds in one room</th><th>Rooms in all branches</th><th></th></tr></thead><tbody>${D.room_types.map((t) => `<tr><td><b>${esc(t.name)}</b></td><td data-l="Beds in one room">${t.beds}</td><td data-l="Rooms in all branches">${sum(D.branches, (b) => b[t.id] || 0)}</td><td>${t.own ? `<span class="row"><button class="btn s" data-a="room-type" data-id="${t.id.slice(1)}">Edit</button><button class="btn red s" data-a="del-type" data-id="${t.id.slice(1)}">Delete</button></span>` : '<span class="soft small">Built in</span>'}</td></tr>`).join('')}</tbody></table></section>`;
  },
  plans() {
    return `<div class="head"><div><h1>Fee plans</h1><p class="soft">Make one plan for each room type, with or without mess. The fee then fills in when you pick the room.</p></div><button class="btn main" data-a="plan">Create plan</button></div>${D.plans.length ? `<div class="cards">${D.plans.map((p) => `<div class="card"><h2>${esc(p.name)}</h2><p class="soft">${rName(p.room_type) || 'Any room'}, ${p.branch_id ? esc(byId(D.branches, p.branch_id)?.name) : 'all branches'}</p><dl><dt>Room rent</dt><dd class="num">${rs(p.rent)}</dd><dt>Mess</dt><dd class="num">${rs(p.mess)}</dd><dt>Other (electricity, WiFi)</dt><dd class="num">${rs(p.other)}</dd><dt><b>Per month</b></dt><dd class="num"><b>${rs(p.amount)}</b></dd><dt>Deposit (one time)</dt><dd class="num">${rs(p.deposit)}</dd></dl><p class="small soft">Students on this plan: ${D.students.filter((s) => s.plan_id === p.id && s.status === 'active').length}</p><div class="row"><button class="btn s" data-a="plan" data-id="${p.id}">Edit</button><button class="btn red s" data-a="del-plan" data-id="${p.id}">Delete</button></div></div>`).join('')}</div>` : '<div class="empty"><h2>No fee plans yet</h2><p>With a plan, the fee fills in by itself when you add a student.</p><button class="btn main" data-a="plan">Create first plan</button></div>'}`;
  },
  settings() {
    return `<div class="head"><h1>Link and settings</h1></div>${linkBox()}<p style="margin-top:12px"><button class="btn s" data-a="new-link">Turn off this link and create a new one</button></p>
    <section class="two"><form data-s="settings" class="card"><h2>Hostel</h2><label>Hostel name<input name="hostel" required maxlength="80" value="${esc(D.settings.hostel)}"></label><label>Monthly fee due day (1 to 28)<input name="due_day" type="number" min="1" max="28" required value="${D.settings.due_day}"></label><p class="err" hidden></p><button class="btn main">Save</button></form>
    <form data-s="password" class="card"><h2>Change password</h2><label>Old password<input name="old" type="password" autocomplete="current-password" required></label><label>New password (at least 8 characters)<input name="password" type="password" autocomplete="new-password" minlength="8" required></label><label>New password again<input name="again" type="password" autocomplete="new-password" required></label><p class="soft small">Only the new password works after this. Other devices are logged out.</p><p class="err" hidden></p><button class="btn main">Change password</button></form></section>
    <section><h2>Documents to upload</h2><p class="soft">Students see these in the registration form, and you see them when you add a student. Files are saved in ${D.settings.storage}.</p>${D.settings.storage === 'Cloudinary' ? '<p style="margin-top:8px"><button class="btn s" data-a="storage">Check storage</button> <span id="storage" role="status"></span></p>' : ''}
    <table class="stack"><tbody>${D.doc_types.map((t) => `<tr><td><b>${esc(t.name)}</b></td><td>${t.own ? `<button class="btn red s" data-a="del-doctype" data-id="${t.id.slice(1)}">Delete</button>` : `<span class="soft small">Built in${t.id === 'aadhaar_front' ? ', required' : ''}</span>`}</td></tr>`).join('')}</tbody></table>
    <form data-s="doc-types" class="adddoc" novalidate><label>Document name<input name="name" required maxlength="60" placeholder="For example: College ID, Police verification"></label><button class="btn main">Add</button><p class="err" role="alert" hidden></p></form></section>`;
  },
};
const money = (c) => `<td data-l="Fee" class="r num">${rs(c.amount)}</td><td data-l="Paid" class="r num">${rs(c.paid)}</td><td data-l="Due" class="r num"><b>${rs(left(c))}</b></td><td data-l="Status">${st(cState(c))}</td>`;
const studentRows = () => { const x = F.q.trim().toLowerCase(); return D.students.filter((s) => (!F.sbranch || s.branch_id === +F.sbranch) && (!F.sstatus || s.status === F.sstatus) && (!F.stype || s.room_type === F.stype) && (!x || [s.name, s.room, s.whatsapp, s.guardian_phone].some((v) => v.toLowerCase().includes(x)))); };
const feeRows = () => D.charges.filter((c) => c.month === F.month).map((c) => [c, byId(D.students, c.student_id)]).filter(([c, s]) => (!F.branch || s.branch_id === +F.branch) && (!F.status || (F.status === 'due') === (left(c) > 0))).sort((a, b) => a[1].name.localeCompare(b[1].name, 'en'));
function fill() {
  const el = $('#list'); if (!el) return;
  if (page === 'students') {
    const l = studentRows();
    el.innerHTML = l.length ? `<table class="stack"><thead><tr><th>Name</th><th>Room</th><th>Branch</th><th>WhatsApp</th><th class="r">Monthly fee</th><th class="r">Due</th><th>Status</th><th></th></tr></thead><tbody>${l.map((s) => { const d = dueOf(s); return `<tr><td><a class="who" href="#student-${s.id}">${esc(s.name)}</a></td><td data-l="Room"><span>${s.room || !s.room_type ? tag(s) : ''} ${s.room_type ? `<span class="small">${rName(s.room_type)}</span>` : ''}</span></td><td data-l="Branch">${esc(branch(s))}</td><td data-l="WhatsApp" class="num">${s.whatsapp}</td><td data-l="Monthly fee" class="r num">${rs(s.monthly_fee)}</td><td data-l="Due" class="r num">${d > 0 ? `<b style="color:var(--red)">${rs(d)}</b>` : rs(0)}</td><td data-l="Status">${st([s.status, SS[s.status]])}</td><td><button class="btn red s" data-a="del-student" data-id="${s.id}" aria-label="Delete ${esc(s.name)}">Delete</button></td></tr>`; }).join('')}</tbody></table>` : '<div class="empty"><p>No students match this search.</p></div>';
  } else if (page === 'fees' && F.year) {
    const ids = new Set(D.charges.filter((c) => c.month.startsWith(F.year)).map((c) => c.student_id)), l = D.students.filter((s) => ids.has(s.id) && (!F.branch || s.branch_id === +F.branch));
    el.innerHTML = l.length ? `<div class="scroll"><table class="year"><thead><tr><th>Name</th>${MON.map((m) => `<th>${m}</th>`).join('')}</tr></thead><tbody>${l.map((s) => `<tr><td><a href="#student-${s.id}">${esc(s.name)}</a></td>${MON.map((_, i) => { const c = D.charges.find((x) => x.student_id === s.id && x.month === `${F.year}-${String(i + 1).padStart(2, '0')}`); if (!c) return '<td class="soft">-</td>'; const [k, t] = cState(c); return `<td>${left(c) > 0 ? `<button class="cell st ${k}" data-a="pay" data-id="${c.id}" aria-label="${esc(s.name)}, ${mName(c.month)}, due ${rs(left(c))}">${rs(left(c))}</button>` : `<span class="st ${k}">${t}</span>`}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div><p class="small soft" style="margin-top:10px">An amount in a cell is still due. Click it to collect the fee.</p>` : '<div class="empty"><p>No fees for this year.</p></div>';
    const box = el.querySelector('.scroll'); if (box && F.year === D.today.slice(0, 4)) box.scrollLeft = Math.max(0, box.querySelectorAll('th')[+D.today.slice(5, 7)].offsetLeft - 220);
  } else if (page === 'fees') {
    const l = feeRows(), t = sum(l, ([c]) => c.amount), p = sum(l, ([c]) => c.paid);
    el.innerHTML = l.length ? `<p style="margin-bottom:10px">Total <b class="num">${rs(t)}</b>, paid <b class="num">${rs(p)}</b>, due <b class="num">${rs(t - p)}</b></p><table class="stack"><thead><tr><th>Name</th><th>Room</th><th class="r">Fee</th><th class="r">Paid</th><th class="r">Due</th><th>Status</th><th></th></tr></thead><tbody>${l.map(([c, s]) => `<tr><td><a class="who" href="#student-${s.id}">${esc(s.name)}</a></td><td data-l="Room">${tag(s)}</td>${money(c)}<td><span class="row">${left(c) > 0 ? `<button class="btn main s" data-a="pay" data-id="${c.id}">Collect fee</button><a class="btn s" target="_blank" rel="noopener" href="${esc(wa(s.whatsapp, `Hello ${s.name}, ${rs(left(c))} is due for your ${c.month === 'deposit' ? 'security deposit' : mName(c.month) + ' hostel fee'}. Please pay it soon. Thank you, ${D.settings.hostel}`))}">Send reminder</a>` : ''}</span></td></tr>`).join('')}</tbody></table>` : '<div class="empty"><p>No fees to show here.</p></div>';
  }
}
function render() {
  const pend = D.students.filter((s) => s.status === 'pending').length;
  const N = [['home', 'Home'], ['students', 'Students'], ['fees', 'Fees'], ['plans', 'Plans'], ['branches', 'Branches'], ['settings', 'Settings']];
  app.innerHTML = `<div id="shell"><nav><b>${esc(D.settings.hostel)}</b>${N.map(([k, t]) => `<a href="#${k}"${k === page || (k === 'students' && page === 'student') ? ' class="on" aria-current="page"' : ''}>${t}${k === 'home' && pend ? `<span class="count">${pend}</span>` : ''}</a>`).join('')}<button class="out" data-a="logout">Log out</button></nav><header class="top-m"><b>${esc(D.settings.hostel)}</b><button class="btn s" data-a="logout">Log out</button></header><main id="view">${V[page]()}</main></div>`;
  fill();
}
function route() {
  const h = location.hash.slice(1), m = /^student-(\d+)$/.exec(h);
  if (m) { page = 'student'; arg = +m[1]; } else page = V[h] && h !== 'student' ? h : 'home';
  if (dlg.open) dlg.close();
  if (D) { render(); scrollTo(0, 0); }
}
async function load() { const d = await api('GET', '/api/all'); last = JSON.stringify(d); D = d; render(); }
// New registrations appear on their own: check every 15 seconds, but never while the admin is typing.
setInterval(async () => {
  if (!D || document.hidden) return;
  try {
    const d = await api('GET', '/api/all'), s = JSON.stringify(d); if (s === last || !D || dlg.open || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
    const seen = new Set(D.students.map((x) => x.id)), fresh = d.students.find((x) => x.status === 'pending' && !seen.has(x.id));
    last = s; D = d; render(); if (fresh) toast(`New form received: ${fresh.name}`);
  } catch (e) { if (e.status === 401) boot(); }
}, 15000);

/* ---------- dialogs ---------- */
function ask(title, body, okText, save, red) {
  dlg.innerHTML = `<form novalidate><h2>${title}</h2>${body}<p class="err" role="alert" hidden></p><div class="foot"><button type="button" class="btn" data-a="close">Cancel</button><button class="btn ${red ? 'red' : 'main'}">${okText}</button></div></form>`;
  const f = dlg.querySelector('form'); f.onsubmit = (e) => submit(e, f, async () => { const r = await save(f); dlg.close(); await load(); return r; });
  dlg.showModal(); return f;
}
async function submit(e, f, go) {
  e.preventDefault(); const err = f.querySelector('.err'), b = f.querySelector('button:not([type=button])'); err.hidden = true;
  const bad = f.querySelector(':invalid');
  if (bad) { err.textContent = 'Please check: ' + (bad.closest('label')?.firstChild.textContent.trim() || ''); err.hidden = false; bad.focus(); return; }
  b.disabled = true;
  try { await go(); } catch (x) { err.textContent = x.message; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); if (x.status === 401 && D) boot(); } finally { b.disabled = false; }
}
const obj = (f) => Object.fromEntries(new FormData(f));
const inp = (l, n, v = '', extra = '') => `<label>${l}<input name="${n}" value="${esc(v)}" ${extra}></label>`;
const num = (l, n, v) => inp(l, n, v, 'type="number" inputmode="numeric" min="0" step="1"');
const plansFor = (b, t) => D.plans.filter((p) => (!p.branch_id || p.branch_id === +b) && (!t || !p.room_type || p.room_type === t));
// Room types of a branch with the free beds. A full type cannot be picked, except by the student who is already in it.
const typeOpts = (b, s, v) => {
  const br = byId(D.branches, b), l = br ? roomsOf(br) : [], mine = s.status === 'active' && s.branch_id === +b ? s.room_type : '';
  return `<option value="">${!br ? 'Select a branch first' : l.length ? 'Not set' : 'No rooms added in this branch'}</option>` + l.map((r) => { const shut = !r.free && r.t !== mine; return `<option value="${r.t}"${shut ? ' disabled' : r.t === v ? ' selected' : ''}>${esc(r.name)} (${r.free ? `${r.free} of ${r.beds} beds free` : 'full'})</option>`; }).join('');
};
const planOpts = (b, t, v) => opts(plansFor(b, t).map((p) => [p.id, `${p.name} (${rs(p.amount)})`]), v, 'Custom fee');
const stayFields = (s) => `<div class="grid"><label>Room type<select name="room_type">${typeOpts(s.branch_id, s, s.room_type)}</select></label>${inp('Room / bed number', 'room', s.room, 'maxlength="20"')}<label>Fee plan<select name="plan_id">${planOpts(s.branch_id, s.room_type, s.plan_id)}</select></label>${inp('Monthly fee (₹) *', 'monthly_fee', s.status === 'active' || s.monthly_fee ? s.monthly_fee : '', 'type="number" inputmode="numeric" min="0" step="1" required')}${num('Security deposit (₹)', 'deposit', s.deposit || '')}${inp('Joining date', 'join_date', s.join_date || D.today, 'type="date"')}<label>Charge fees from<select name="fee_start">${opts([...new Set([s.fee_start || month(), ...Array.from({ length: 16 }, (_, i) => addM(month(), 3 - i))])].sort().reverse().map((m) => [m, mName(m)]), s.fee_start || month())}</select></label></div>`;
function wire(f, s) { // choosing a room type picks its fee plan, and a plan fills in the fee
  const plan = f.plan_id, type = f.room_type, br = f.branch_id; if (!plan) return;
  const fee = () => { const p = byId(D.plans, plan.value); if (p) { f.monthly_fee.value = p.amount; f.deposit.value = p.deposit; } };
  const plans = () => {
    const was = plan.value; plan.innerHTML = planOpts(br.value, type.value, was);
    if (plan.value && plan.value === was) return;
    const fit = type.value ? plansFor(br.value, type.value).filter((p) => p.room_type) : [];
    if (fit.length === 1) { plan.value = fit[0].id; fee(); } else if (was) { f.monthly_fee.value = f.deposit.value = ''; }
  };
  plan.onchange = fee; type.onchange = plans;
  br.onchange = () => { type.innerHTML = typeOpts(br.value, s, type.value); plans(); };
  if (s.status === 'pending') plans();
}
const bSel = (v) => `<label>Branch *<select name="branch_id" required>${opts(bOpts(), v, D.branches.length > 1 ? 'Select' : '')}</select></label>`;
function csv(name, rows) {
  const cell = (v) => { v = String(v ?? ''); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9e3);
}
const sure = (title, text, okText, method, url, done, after) => ask(title, `<p>${text}</p>`, okText, async () => { await api(method, url); toast(done); after?.(); }, true);
const A = {
  close: () => dlg.close(),
  async copy() { const t = joinUrl(); try { await navigator.clipboard.writeText(t); toast('Link copied'); } catch { const i = $('#joinlink'); if (i) { i.select(); document.execCommand('copy'); toast('Link copied'); } else location.hash = 'settings'; } },
  branch(id) { const b = byId(D.branches, id) || {}; ask(id ? 'Edit branch' : 'New branch', `<div class="grid">${inp('Branch name *', 'name', b.name, 'required maxlength="80"')}${inp('Phone', 'phone', b.phone, 'type="tel"')}<div class="wide">${inp('Address', 'address', b.address, 'maxlength="300"')}</div></div><h3>How many rooms of each type?</h3><div class="grid three">${D.room_types.map((t) => num(`${esc(t.name)} (${nBeds(t.beds)})`, t.id, b[t.id] || '')).join('')}</div><div id="newtypes"></div><p><button type="button" class="btn s" data-a="more-type">Add another room type</button></p>`, 'Save', async (f) => { const d = obj(f); d.new_types = [...f.querySelectorAll('.newtype')].map((r) => Object.fromEntries([...r.querySelectorAll('input')].map((i) => [i.name.slice(4), i.value]))); await api(id ? 'PUT' : 'POST', '/api/branches' + (id ? '/' + id : ''), d); toast('Branch saved'); }); },
  'more-type'() {
    const d = document.createElement('div'); d.className = 'newtype';
    d.innerHTML = `<div class="grid three">${inp('Type name *', 'new_name', '', 'required maxlength="40" placeholder="5 seater room"')}${inp('Beds in one room *', 'new_beds', '', 'type="number" inputmode="numeric" min="1" max="50" step="1" required')}${num('How many rooms', 'new_rooms', '')}</div><button type="button" class="btn red s" data-a="drop-type">Remove</button>`;
    $('#newtypes').append(d); d.querySelector('input').focus();
  },
  'drop-type': (id, b) => b.closest('.newtype').remove(),
  'room-type'(id) { const t = D.room_types.find((x) => x.id === 'r' + id) || {}; ask(id ? 'Edit room type' : 'New room type', `<div class="grid">${inp('Type name *', 'name', t.name, 'required maxlength="40" placeholder="5 seater room"')}${inp('Beds in one room *', 'beds', t.beds, 'type="number" inputmode="numeric" min="1" max="50" step="1" required')}</div>${id ? '' : '<p class="soft">After saving, use Edit on a branch to enter how many of these rooms it has.</p>'}`, 'Save', async (f) => { await api(id ? 'PUT' : 'POST', '/api/room-types' + (id ? '/' + id : ''), obj(f)); toast('Room type saved'); }); },
  'del-type': (id) => sure('Delete this room type?', `${rName('r' + id)} will no longer show in any branch.`, 'Delete', 'DELETE', '/api/room-types/' + id, 'Room type deleted'),
  'del-branch': (id) => sure('Delete this branch?', `${esc(byId(D.branches, id).name)} and the fee plans made only for it will be removed.`, 'Delete', 'DELETE', '/api/branches/' + id, 'Branch deleted'),
  'branch-students'(id) { F.sbranch = String(id); F.sstatus = 'active'; F.stype = F.q = ''; location.hash = 'students'; },
  'room-students'(id, b) { A['branch-students'](id); F.stype = b.dataset.type; },
  plan(id) { const p = byId(D.plans, id) || {}; ask(id ? 'Edit fee plan' : 'New fee plan', `<div class="grid">${inp('Plan name *', 'name', p.name, 'required maxlength="80"')}<label>For which branch<select name="branch_id">${opts(bOpts(), p.branch_id, 'All branches')}</select></label><label>Room type<select name="room_type">${opts(rOpts(), p.room_type, 'Any room')}</select></label>${num('Room rent (₹)', 'rent', p.rent || '')}${num('Mess (₹)', 'mess', p.mess || '')}${num('Other: electricity, WiFi (₹)', 'other', p.other || '')}${num('Deposit, one time (₹)', 'deposit', p.deposit || '')}</div>${id ? '<p class="soft small">Fees of existing students will not change. Edit those on the student page.</p>' : ''}`, 'Save', async (f) => { await api(id ? 'PUT' : 'POST', '/api/plans' + (id ? '/' + id : ''), obj(f)); toast('Plan saved'); }); },
  'del-plan': (id) => sure('Delete this plan?', 'Students on this plan keep their current fee.', 'Delete', 'DELETE', '/api/plans/' + id, 'Plan deleted'),
  student(id) {
    if (!D.branches.length) return A.branch();
    const s = byId(D.students, id) || { branch_id: D.branches.length === 1 ? D.branches[0].id : '' };
    const f = ask(id ? 'Edit details' : 'New student', `<div class="grid">${inp('Full name *', 'name', s.name, 'required maxlength="80"')}${inp('WhatsApp number *', 'whatsapp', s.whatsapp, 'required type="tel" inputmode="numeric"')}${bSel(s.branch_id)}${inp(id && s.aadhaar ? `Aadhaar number (now ...${s.aadhaar}, fill in only to change it)` : 'Aadhaar number', 'aadhaar', '', 'inputmode="numeric" maxlength="14" autocomplete="off"')}</div>
    ${s.status === 'pending' ? '' : `<h3>Room and fee</h3>${stayFields(s)}`}<h3>Other details</h3><div class="grid">${inp('Guardian name', 'guardian', s.guardian, 'maxlength="80"')}${inp('Guardian number', 'guardian_phone', s.guardian_phone, 'type="tel"')}<div class="wide">${inp('Home address', 'address', s.address, 'maxlength="300"')}</div>${inp('College / work', 'institute', s.institute, 'maxlength="120"')}${inp('Email', 'email', s.email, 'type="email"')}${inp('Date of birth', 'dob', s.dob, 'type="date"')}<label>Gender<select name="gender">${opts(['Male', 'Female', 'Other'].map((g) => [g, g]), s.gender, 'Select')}</select></label></div>
    ${id ? '<p class="soft small">A new fee applies from this month. Months that already have a payment do not change.</p>' : `<h3>Documents</h3>${docPicks()}`}`, 'Save', async (fm) => {
      if (id) await api('PUT', '/api/students/' + id, obj(fm)); else { const r = await api('POST', '/api/students', await formWithFiles(fm)); location.hash = 'student-' + r.id; }
      toast(id ? 'Details saved' : 'Student added');
    }); wire(f, s);
  },
  activate(id) { const s = byId(D.students, id); wire(ask(s.status === 'pending' ? `Admit ${esc(s.name)}` : `Make ${esc(s.name)} active again`, bSel(s.branch_id) + stayFields({ ...s, fee_start: '', join_date: '' }), s.status === 'pending' ? 'Admit' : 'Make active', async (f) => { await api('POST', `/api/students/${id}/activate`, obj(f)); toast('Student admitted, fees added'); }), s); },
  leave: (id) => ask('Date of leaving the hostel', `${inp('Date', 'leave_date', D.today, 'type="date" required')}<p class="soft">No fees are added for later months. Past records stay.</p>`, 'Save', async (f) => { await api('POST', `/api/students/${id}/leave`, obj(f)); toast('Saved'); }),
  'del-student': (id) => sure('Delete permanently?', `All details, documents, fees and payment records of <b>${esc(byId(D.students, id).name)}</b> will be deleted from the database and from the file storage. This cannot be undone.`, 'Delete', 'DELETE', '/api/students/' + id, 'Student and all records deleted', () => { if (page === 'student') location.hash = 'students'; }),
  async aadhaar(id, b) { const r = await api('GET', `/api/students/${id}/aadhaar`); $('#aadhaar').textContent = r.aadhaar.replace(/(.{4})(?=.)/g, '$1 '); b.remove(); },
  doc: (id) => ask('Add document', `${docPicks()}`, 'Upload', async (f) => { await api('POST', `/api/students/${id}/documents`, await formWithFiles(f)); toast('Document added'); }),
  async storage(id, b) {
    const s = $('#storage'); b.disabled = true; s.textContent = 'Checking…';
    try { await api('POST', '/api/storage-test'); s.textContent = 'Working: a test photo and PDF were uploaded, opened and deleted.'; } catch (e) { s.textContent = e.message; } finally { b.disabled = false; }
  },
  async 'add-doc'() {
    const i = $('#docname'), name = i.value.trim(); if (!name) return i.focus();
    const t = await api('POST', '/api/doc-types', { name }); D.doc_types.push(t); i.value = '';
    $('#picks').insertAdjacentHTML('beforeend', docPick(t)); $('#picks').lastElementChild.querySelector('input').focus();
  },
  'del-doctype': (id) => sure('Stop asking for this document?', `${esc(D.doc_types.find((t) => t.id === 'd' + id).name)} will no longer show in the forms. Files already uploaded stay.`, 'Delete', 'DELETE', '/api/doc-types/' + id, 'Deleted'),
  'del-doc': (id) => sure('Remove this document?', 'This file will be deleted permanently.', 'Remove', 'DELETE', '/api/documents/' + id, 'Document removed'),
  async advance(id) { await api('POST', `/api/students/${id}/advance`); await load(); toast('Next month added'); },
  charge(id) { const c = byId(D.charges, id); ask(`${mName(c.month)}: change amount`, `${num('Amount (₹)', 'amount', c.amount)}<p class="soft">Enter a lower amount for a discount, or 0 to waive the fee.</p>`, 'Save', async (f) => { await api('PUT', '/api/charges/' + id, obj(f)); toast('Amount changed'); }); },
  pay(id) { const c = byId(D.charges, id), s = byId(D.students, c.student_id); ask(`${esc(s.name)}: ${mName(c.month)}`, `<p>Fee ${rs(c.amount)}, due <b>${rs(left(c))}</b></p><div class="grid">${num('Amount received (₹) *', 'amount', left(c))}<label>Method<select name="mode">${opts([['Cash', 'Cash'], ['UPI', 'UPI'], ['Bank', 'Bank transfer'], ['Card', 'Card']], 'Cash')}</select></label>${inp('Date', 'date', D.today, 'type="date" required')}${inp('Note / UPI reference', 'note', '', 'maxlength="120"')}</div>`, 'Save payment', async (f) => { await api('POST', '/api/payments', { ...obj(f), charge_id: id }); toast('Payment saved'); }); },
  'del-pay': (id) => sure('Remove this payment?', 'The amount will show as due again.', 'Remove', 'DELETE', '/api/payments/' + id, 'Payment removed'),
  year() { F.year = F.year ? '' : D.today.slice(0, 4); render(); },
  'new-link': () => sure('Create a new link?', 'The old link stops working right away. Anyone who has it will need the new one.', 'Create new link', 'POST', '/api/new-link', 'New link created'),
  async logout() { await api('POST', '/api/logout'); D = null; boot(); },
  'csv-students': () => csv('students.csv', [['Name', 'WhatsApp', 'Branch', 'Room', 'Room type', 'Monthly fee', 'Due', 'Guardian', 'Guardian number', 'Address', 'Joining date', 'Status'], ...studentRows().map((s) => [s.name, s.whatsapp, branch(s), s.room, D.room_types.find((t) => t.id === s.room_type)?.name, s.monthly_fee, dueOf(s), s.guardian, s.guardian_phone, s.address, dmy(s.join_date), SS[s.status]])]),
  'csv-fees': () => csv(`fees-${F.year || F.month}.csv`, [['Name', 'Branch', 'Room', 'Month', 'Fee', 'Paid', 'Due', 'Status'], ...(F.year ? D.charges.filter((c) => c.month.startsWith(F.year)).map((c) => [c, byId(D.students, c.student_id)]).filter(([, s]) => !F.branch || s.branch_id === +F.branch) : feeRows()).map(([c, s]) => [s.name, branch(s), s.room, mName(c.month), c.amount, c.paid, left(c), cState(c)[1]])]),
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) Promise.resolve(A[b.dataset.a](b.dataset.id && +b.dataset.id, b)).catch((x) => { toast(x.message); if (x.status === 401) boot(); }); });
document.addEventListener('input', (e) => { const k = e.target.dataset?.f; if (k) { F[k] = e.target.value; fill(); } });
document.addEventListener('submit', (e) => {
  const f = e.target, k = f.dataset.s; if (!k) return;
  submit(e, f, async () => {
    if (k === 'password' && f.again.value !== f.password.value) throw new Error('The two new passwords do not match');
    await api(k === 'settings' ? 'PUT' : 'POST', '/api/' + k, obj(f));
    if (k === 'setup' || k === 'login') return load();
    toast(k === 'password' ? 'Password changed. Use the new one from now on' : 'Saved'); await load();
  });
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'docname') { e.preventDefault(); $('[data-a=add-doc]').click(); } });
addEventListener('hashchange', route);
async function boot() {
  let me; try { me = await api('GET', '/api/me'); } catch (e) { app.innerHTML = `<div class="gate"><p class="err">${esc(e.message)}</p></div>`; return; }
  if (dlg.open) dlg.close();
  if (me.in) return load();
  D = null;
  app.innerHTML = me.setup
    ? `<div class="gate"><form data-s="setup" novalidate><h1>Set up your hostel</h1><p class="soft">You only do this once.</p>${inp('Hostel name', 'hostel', '', 'required maxlength="80"')}${inp('Admin username', 'username', '', 'required autocomplete="username" maxlength="40"')}${inp('Password (at least 8 characters)', 'password', '', 'type="password" required minlength="8" autocomplete="new-password"')}<p class="err" role="alert" hidden></p><button class="btn main">Get started</button></form></div>`
    : `<div class="gate"><form data-s="login" novalidate><h1>${esc(me.hostel)}</h1><p class="soft">Admin login</p>${inp('Username', 'username', '', 'required autocomplete="username"')}${inp('Password', 'password', '', 'type="password" required autocomplete="current-password"')}<p class="err" role="alert" hidden></p><button class="btn main">Log in</button></form></div>`;
}
route(); boot();
