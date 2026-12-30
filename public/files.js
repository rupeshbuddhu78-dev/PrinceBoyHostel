'use strict';
// Shrinks phone photos before upload, so the form also works on a slow connection. Rare photo
// types become JPG where the browser can read them; the server deals with the rest.
async function shrink(file) {
  const usual = /^image\/(jpeg|png|webp)$/.test(file.type);
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name) || (usual && file.size < 400e3)) return file;
  try {
    const img = await createImageBitmap(file), k = Math.min(1, 1800 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    return b && (!usual || b.size < file.size) ? new File([b], 'photo.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}
async function formWithFiles(el) {
  const fd = new FormData(el);
  for (const [k, v] of [...fd]) if (v instanceof File) { if (v.size) fd.set(k, await shrink(v)); else fd.delete(k); }
  return fd;
}
async function api(method, url, body) {
  const o = { method };
  if (body instanceof FormData) o.body = body;
  else if (body) { o.body = JSON.stringify(body); o.headers = { 'Content-Type': 'application/json' }; }
  let r; try { r = await fetch(url, o); } catch { throw new Error('Could not reach the server. Check your internet and try again.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong. Please try again'), { status: r.status });
  return d;
}
