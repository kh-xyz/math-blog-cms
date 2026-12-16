"use strict";

// Uploaded images use ordinary Markdown links. The fragment stores a percentage
// of the text column. Only the width changes, never the natural height ratio.
const blogImages = (() => {
  const pattern = /^(media\/[a-f0-9]{32}\.(?:webp|png))(?:#width=(\d{1,3})(&align=left)?)?$/;
  const column = byId('post');
  const source = byId('body');
  const clamp = n => Math.max(10, Math.min(100, Math.round(n)));
  const namespace = 'blog-images:' + new URL('.', location.href).pathname;
  let database;
  function open() {
    if (!database) database = new Promise((resolve, reject) => {
      const req = indexedDB.open(namespace, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('images');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
    return database;
  }
  async function local(path, blob) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('images', blob ? 'readwrite' : 'readonly');
      const store = tx.objectStore('images');
      const req = blob ? store.put(blob, path) : store.get(path);
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  }

  // Delay network loading until we have checked for a local draft or demo copy.
  if (md) {
    const image = md.renderer.rules.image;
    md.renderer.rules.image = (tokens, i, options, env, self) => {
      const token = tokens[i];
      const url = token.attrGet('src');
      if (pattern.test(url)) {
        token.attrs = token.attrs.filter(([name]) => name !== 'src');
        token.attrSet('data-media', url);
      }
      return image(tokens, i, options, env, self);
    };
  }

  function enlarge(img) {
    const dialog = document.createElement('dialog');
    dialog.className = 'lightbox';
    dialog.setAttribute('aria-label', img.alt || 'Enlarged image');
    const close = document.createElement('button');
    close.textContent = 'Close ×';
    close.onclick = () => dialog.close();
    const area = document.createElement('div');
    const full = new Image();
    full.src = img.src;
    full.alt = img.alt;
    const zoom = document.createElement('button');
    zoom.textContent = 'Actual size';
    zoom.onclick = () => {
      zoom.textContent = full.classList.toggle('actual') ? 'Fit to screen' : 'Actual size';
    };
    area.append(full);
    dialog.append(close, zoom, area);
    document.body.append(dialog);
    dialog.onclose = () => dialog.remove();
    dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
    dialog.showModal();
  }

  function resizeBox(box, path, index, width, caption) {
    const handle = document.createElement('span');
    handle.className = 'resize-grip';
    handle.tabIndex = 0;
    handle.setAttribute('role','slider');
    handle.setAttribute('aria-label','Image width, percent of text');
    handle.setAttribute('aria-valuemin','10');
    handle.setAttribute('aria-valuemax','100');
    handle.title = 'Drag to resize or use the arrow keys';
    box.append(handle);

    const tools = document.createElement('span');
    tools.className = 'figure-tools';
    const align = document.createElement('select');
    align.setAttribute('aria-label', 'Image alignment');
    align.add(new Option('Center', 'center'));
    align.add(new Option('Left', 'left'));
    align.value = box.classList.contains('align-left') ? 'left' : 'center';
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'Add a caption…';
    input.setAttribute('aria-label', 'Image caption');
    input.value = caption.textContent;
    tools.append(align, input);
    caption.after(tools);
    align.onchange = input.oninput = () => apply(width);
    let drag;
    function paint(value) {
      box.style.width = value + '%';
      box.dataset.size = value + '%';
      handle.setAttribute('aria-valuenow', value);
    }
    function apply(value) {
      if (source.disabled || busy) return paint(width);

      const positions = [...source.value.matchAll(/\]\((media\/[a-f0-9]{32}\.(?:webp|png))(?:#width=\d{1,3}(?:&align=left)?)?(?: "(?:\\.|[^"\\])*")?\)/g)]
        .filter(m => m[1] === path);
      const match = positions[index];
      if (!match) {
        report(Error('Cannot locate this image in Markdown. Check the image syntax.'));
        return paint(width);
      }
      const left = align.value === 'left';
      const title = input.value.replace(/[\\"]/g, '\\$&').replace(/&/g, '&amp;');
      const suffix = '#width=' + value + (left ? '&align=left' : '') + (title ? ' "' + title + '"' : '');
      const pos = match.index + 2 + path.length;
      source.setRangeText(suffix, pos, match.index + match[0].length - 1, 'preserve');
      box.classList.toggle('align-left', left);
      caption.textContent = input.value;
      width = value;
      paint(value);
      dirty = true;
      save();
    }
    paint(width);
    handle.onpointerdown = e => {
      if (!e.isPrimary || e.button !== 0 || busy || source.disabled) return;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      handle.focus({preventScroll:true});
      drag = {x:e.clientX, start:width, pixels:box.getBoundingClientRect().width, value:width};
      box.classList.add('resizing');
    };
    handle.onpointermove = e => {
      if (!drag || !handle.hasPointerCapture(e.pointerId)) return;
      drag.value = clamp(drag.start * (1 + (align.value === 'left' ? 1 : 2) * (e.clientX - drag.x) / drag.pixels));
      paint(drag.value);
    };
    handle.onpointerup = () => {
      if (drag) apply(drag.value);
      drag = null;
      box.classList.remove('resizing');
    };
    handle.onlostpointercapture = () => {
      drag = null;
      paint(width);
      box.classList.remove('resizing');
    };
    handle.onkeydown = e => {
      const change = {ArrowLeft:-1, ArrowDown:-1, ArrowRight:1, ArrowUp:1}[e.key];
      if (!change) return;
      e.preventDefault();
      apply(clamp(width + change * (e.shiftKey ? 10 : 1)));
    };
  }

  const activeUrls = new Set();
  function display(content) {
    for (const url of activeUrls) URL.revokeObjectURL(url);
    activeUrls.clear();
    const seen = new Map();
    for (const img of content.querySelectorAll('img[data-media]')) {
      const [,path,size,left] = img.dataset.media.match(pattern);
      const width = clamp(Number(size || 100));
      const box = document.createElement('span');
      box.className = 'post-image';
      box.style.width = width + '%';
      if (width >= 60) box.classList.add('wide-image');
      img.replaceWith(box);
      box.append(img);
      if (left) box.classList.add('align-left');
      const caption = document.createElement('span');
      caption.className = 'figure-caption';
      caption.textContent = img.title;
      img.removeAttribute('title');
      box.after(caption);
      img.draggable = false;
      if (source) {
        const index = seen.get(path) || 0;
        seen.set(path, index + 1);
        resizeBox(box, path, index, width, caption);
      } else {
        img.tabIndex = 0;
        img.setAttribute('role','button');
        img.title = 'Enlarge image';
        img.onclick = () => enlarge(img);
        img.onkeydown = e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            enlarge(img);
          }
        };
      }
      local(path).catch(() => null).then(blob => {
        if (!img.isConnected) return;
        if (!blob) { img.src = path; return; }
        const url = URL.createObjectURL(blob);
        activeUrls.add(url);
        img.src = url;
      });
    }
  }

  async function prepare(file) {
    if (!['image/png','image/jpeg','image/webp'].includes(file.type)) {
      throw Error('Use a PNG, JPEG or WebP image.');
    }
    if (file.size > 20 * 1024 * 1024) throw Error('Choose an image under 20 MB.');
    const input = new Image();
    const url = URL.createObjectURL(file);
    try {
      input.src = url;
      await input.decode();
    } finally { URL.revokeObjectURL(url); }
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 2560 / Math.max(input.naturalWidth, input.naturalHeight));
    canvas.width = Math.max(1, Math.round(input.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(input.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(input, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.94));
    if (!blob || !['image/webp','image/png'].includes(blob.type)) throw Error('Image conversion failed.');
    if (blob.size > 3000000) throw Error('This image is too large after compression. Crop it and try again.');
    const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    const id = Array.from(new Uint8Array(hash,0,16), byte => byte.toString(16).padStart(2,'0')).join('');
    const path = 'media/' + id + (blob.type === 'image/png' ? '.png' : '.webp');
    await local(path, blob);
    const width = clamp(Math.min(100, canvas.width / 6.8));
    return '![Image](' + path + '#width=' + width + ')';
  }

  async function insert(files) {
    if (busy || !files.length) return;
    const start = source.selectionStart, end = source.selectionEnd;
    const controls = document.querySelectorAll('input:enabled,textarea:enabled,select:enabled,button:enabled');
    busy = true;
    controls.forEach(el => el.disabled = true);
    try {
      const tags = [];
      for (const file of files) tags.push(await prepare(file));
      const prefix = start && !source.value.slice(0,start).endsWith('\n\n') ? '\n\n' : '';
      source.setRangeText(prefix + tags.join('\n\n') + '\n\n',start,end,'end');
      clearTimeout(timer);
      dirty = true;
      save();
      preview();
      message('');
      const images = column.querySelectorAll('.post-image img');
      const target = images[[...source.value.slice(0,start).matchAll(/\(media\/[a-f0-9]{32}\.(?:webp|png)/g)].length];
      if (target) target.addEventListener('load', () => {
        if (column.scrollHeight > column.clientHeight) {
          column.scrollTop += target.getBoundingClientRect().bottom - column.getBoundingClientRect().bottom + 24;
        }
      }, {once:true});
    } catch (error) {
      report(Error('Cannot insert image. ' + error.message));
    } finally {
      controls.forEach(el => el.disabled = false);
      busy = false;
      source.focus({preventScroll:true});
    }
  }
  if (source) {
    const picker = byId('image-files');
    byId('image-add').onclick = () => picker.click();
    picker.onchange = () => {
      const files = Array.from(picker.files);
      picker.value = '';
      insert(files);
    };
    source.addEventListener('paste', e => {
      const files = Array.from(e.clipboardData?.files || []).filter(file => file.type.startsWith('image/'));
      if (!files.length) return;
      e.preventDefault();
      insert(files);
    });
  }

  async function attachments(post, original) {
    const images = [];
    if (!post) return images;
    const paths = new Set(post.body.match(/media\/[a-f0-9]{32}\.(?:webp|png)/g));
    let total = 0;
    for (const path of paths) {
      if (original?.body.includes(path)) continue;
      const blob = await local(path);
      if (!blob) {
        if (!(await fetch(path,{method:'HEAD'})).ok) throw Error('Missing local image. Insert the image again.');
        continue;
      }
      total += blob.size;
      if (total > 8000000 || images.length >= 12) throw Error('Publish up to 12 new images (8 MB combined) at a time.');
      const data = await new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
      images.push({path, data});
    }
    return images;
  }
  return {display, attachments};
})();
