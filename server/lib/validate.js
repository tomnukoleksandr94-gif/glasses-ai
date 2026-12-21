/* GLASSES AI — explicit request validation shared by API routes. */
'use strict';

function fail(message, code = 400) { return Object.assign(new Error(message), { code }); }
function text(value, name, max, { required = false } = {}) {
  if (value == null) { if (required) throw fail(name + ' is required'); return ''; }
  if (typeof value !== 'string') throw fail(name + ' must be a string');
  if (required && !value.trim()) throw fail(name + ' is required');
  if (value.length > max) throw fail(name + ' is too long (max ' + max + ' characters)', 413);
  return value;
}
function int(value, name, min, max, fallback) {
  if (value == null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || Math.floor(n) !== n || n < min || n > max) throw fail(name + ' must be an integer from ' + min + ' to ' + max);
  return n;
}
function messages(value, { max = 30, chars = 20000 } = {}) {
  if (!Array.isArray(value) || !value.length) throw fail('messages must be a non-empty array');
  return value.slice(-max).map((m, i) => {
    if (!m || typeof m !== 'object') throw fail('messages[' + i + '] must be an object');
    const role = m.role === 'assistant' ? 'assistant' : m.role === 'system' ? 'system' : 'user';
    return { role, content: text(m.content, 'messages[' + i + '].content', chars, { required: true }) };
  });
}
function files(value, { max = 30, chars = 200000 } = {}) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw fail('files must be an array');
  if (value.length > max) throw fail('Too many files (max ' + max + ')', 413);
  const seen = new Set();
  return value.map((f, i) => {
    if (!f || typeof f !== 'object') throw fail('files[' + i + '] must be an object');
    const name = text(f.name, 'files[' + i + '].name', 160, { required: true });
    if (!/^[\w.\- /]+$/.test(name) || name.includes('..') || name.startsWith('/')) throw fail('files[' + i + '].name is not a safe relative path');
    if (seen.has(name)) throw fail('Duplicate file name: ' + name);
    seen.add(name);
    return { name, content: text(f.content, 'files[' + i + '].content', chars, { required: true }) };
  });
}
function images(value) {
  if (!Array.isArray(value) || !value.length) throw fail('No images');
  if (value.length > 4) throw fail('At most 4 images are allowed', 413);
  let total = 0;
  return value.map((img, i) => {
    if (!img || typeof img !== 'object') throw fail('images[' + i + '] must be an object');
    const data = text(img.data, 'images[' + i + '].data', 9 * 1024 * 1024, { required: true });
    if (!/^[a-z0-9+/=\r\n]+$/i.test(data)) throw fail('images[' + i + '].data must be base64');
    total += data.length;
    if (total > 12 * 1024 * 1024) throw fail('Images are too large', 413);
    const type = text(img.type, 'images[' + i + '].type', 40) || 'image/jpeg';
    if (!/^image\/(png|jpe?g|webp|gif)$/i.test(type)) throw fail('Unsupported image type');
    return { data, type };
  });
}
module.exports = { fail, text, int, messages, files, images };
