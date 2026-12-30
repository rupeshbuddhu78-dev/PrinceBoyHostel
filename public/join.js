'use strict';
const $ = (i) => document.getElementById(i), f = $('f'), url = '/api/join/' + location.pathname.split('/').pop();
const fail = (m) => { $('err').textContent = m; $('err').hidden = !m; };
let branches = [];
function rooms() { // room types of the chosen branch
  const l = branches.find((b) => b.id === +$('branch').value)?.rooms || [], free = l.some((r) => !r.full);
  $('room').replaceChildren(new Option('Select room type', ''), ...l.map((r) => { const o = new Option(`${r.name} (${r.beds} ${r.beds === 1 ? 'person' : 'people'})` + (r.full ? ': full' : ''), r.type); o.disabled = r.full; return o; }));
  $('room').required = free; $('roombox').hidden = !free; $('allfull').hidden = !l.length || free;
}
$('branch').onchange = rooms;
api('GET', url).then((d) => {
  branches = d.branches;
  $('hostel').textContent = d.hostel; document.title = d.hostel;
  if (!d.branches.length) throw new Error('No branches have been added yet. Please contact the hostel.');
  for (const t of d.docs) { // documents the hostel has added itself
    const l = document.createElement('label'), n = document.createElement('span'), i = document.createElement('input');
    l.className = 'pick'; n.textContent = t.name; i.type = 'file'; i.name = t.id; i.accept = 'image/*,.heic,.heif,application/pdf'; l.append(n, i); $('docs').append(l);
  }
  $('branch').append(new Option('Select branch', ''), ...d.branches.map((b) => new Option(b.name + (b.address ? ', ' + b.address : ''), b.id)));
  if (d.branches.length === 1) $('branch').value = d.branches[0].id;
  rooms();
  f.hidden = false;
}).catch((e) => { $('closed').textContent = e.message; $('closed').hidden = false; });
f.addEventListener('change', (e) => {
  if (e.target.type !== 'file') return;
  const box = e.target.closest('label'), file = e.target.files[0]; box.querySelector('img')?.remove();
  if (file?.type.startsWith('image/')) { const i = new Image(); i.alt = ''; i.onerror = () => i.remove(); i.src = URL.createObjectURL(file); box.append(i); }
});
f.onsubmit = async (e) => {
  e.preventDefault(); fail('');
  const bad = f.querySelector(':invalid:not(fieldset)');
  if (bad) {
    const name = bad.closest('label').querySelector('span').textContent.replace(' *', '');
    fail(bad.type === 'checkbox' ? 'Please tick the consent box' : 'Please check: ' + name); bad.focus(); return;
  }
  const b = $('send'); b.disabled = true; b.textContent = 'Sending…';
  try { await api('POST', url, await formWithFiles(f)); f.remove(); $('done').hidden = false; scrollTo(0, 0); }
  catch (x) { fail(x.message); b.disabled = false; b.textContent = 'Submit form'; }
};
