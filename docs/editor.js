"use strict";

const fields = ['title', 'date', 'body'];
const choose = byId('choose');
const body = byId('body');
let posts = [], original = null, timer, dirty = false, busy = false;
const message = text => { byId('message').textContent = text; };
const report = error => {
  message(error.message);
  byId('message').scrollIntoView({block:'nearest'});
};
const draftKey = () => draftId(original?.id);
function current() {
  return Object.fromEntries(fields.map(key => [key, byId(key).value]));
}
function preview() {
  const post = current();
  byId('count').textContent = (post.body.match(/\S+/g) || []).length + ' words';
  render(post);
}
function save() {
  if (!dirty) return true;
  try {
    localStorage.setItem(draftKey(), JSON.stringify({original, post: current()}));
    byId('saved').textContent = 'Draft saved in this browser';
    return true;
  } catch {
    byId('saved').textContent = 'Storage unavailable. Copy your work before leaving.';
    return false;
  }
}
function changed() {
  dirty = true;
  save();
  clearTimeout(timer);
  timer = setTimeout(preview, 280);
}
function select(id) {
  const found = posts.find(p => p.id === id);
  original = found || null;
  let draft;
  try { draft = JSON.parse(localStorage.getItem(draftKey())); } catch {}
  const now = new Date();
  const today = new Date(+now - now.getTimezoneOffset()*60000).toISOString().slice(0,10);
  const post = draft?.post || found || {title:'', date:today, body:''};
  dirty = !!draft;
  if (draft) original = draft.original;
  for (const key of fields) byId(key).value = post[key];
  choose.value = found?.id || '';
  history.replaceState(null, '', location.pathname + (found ? '?post='+encodeURIComponent(id) : ''));
  byId('saved').textContent = draft ? 'Local draft restored' : found ? (demo ? 'Demo version' : 'Published version') : 'Drafts save in this browser';
  byId('remove').hidden = !found;
  byId('publish').textContent = demo ? 'Save locally' : found ? 'Publish changes' : 'Publish';
  preview();
  body.scrollTop = byId('post').scrollTop = 0;
}
function options() {
  choose.replaceChildren(new Option('New post', ''));
  for (const post of posts.sort(latestFirst)) choose.add(new Option(post.title, post.id));
}
choose.onchange = () => {
  if (save()) select(choose.value);
  else choose.value = original?.id || '';
};
for (const key of fields) byId(key).oninput = changed;
window.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    save();
  }
});
window.onbeforeunload = e => {
  if (busy || (dirty && !save())) {
    e.preventDefault();
    e.returnValue = true;
  }
};
byId('discard').onclick = () => {
  if (dirty && !confirm('Discard this local draft?')) return;
  localStorage.removeItem(draftKey());
  select(choose.value);
};
const snippets = {
  heading: ['## ', 'Section', '\n'],
  inline: ['\\(', 'x', '\\)'],
  display: ['\\[\n', 'x', '\n\\]'],
  theorem: ['**Theorem.** *', 'Statement', '*\n'],
  proof: ['**Proof.** ', 'Argument', ' \\(\\square\\)\n'],
  footnote: ['\\footnote{', 'Note', '}'],
  link: ['[', 'text', '](https://)']
};
for (const button of document.querySelectorAll('[data-tool]')) button.onclick = () => {
  const tool = button.dataset.tool;
  const [before, fallback, after] = snippets[tool];
  const start = body.selectionStart;
  const end = body.selectionEnd;
  const selection = body.value.slice(start, end) || fallback;
  const block = !['link','inline','footnote'].includes(tool);
  const prefix = block && start && !body.value.slice(0,start).endsWith('\n\n') ? '\n\n' : '';
  const offset = start + prefix.length + before.length;
  body.focus();
  body.setRangeText(prefix + before + selection + after, start, end);
  body.setSelectionRange(offset, offset + selection.length);
  changed();
};

byId('login').onclick = () => {
  if (session) {
    clearSession();
    message('Signed out. Your drafts remain on this device.');
  } else if (save()) signIn(choose.value, false).catch(report);
};

async function publish(remove) {
  if (busy) return;
  if (!session) {
    report(Error('Sign in with GitHub first. Nothing has been published or deleted.'));
    return;
  }
  if (!remove && !fields.every(k => byId(k).reportValidity() && byId(k).value.trim())) {
    throw Error('Enter a title, date and body.');
  }
  if (remove && (!original || !confirm('Delete “' + original.title + '” from the blog and discard its local draft?'))) return;
  const post = current();
  post.title = post.title.trim();
  const controls = document.querySelectorAll('input, textarea, select, button');
  busy = true;
  controls.forEach(el => el.disabled = true);
  try {
    message(demo ? 'Saving…' : 'Checking the latest GitHub version…');
    const result = await commit(original, remove ? null : post);
    dirty = false;
    try { localStorage.removeItem(draftKey()); } catch {}
    posts = result.posts;
    options();
    select(remove ? '' : result.id);
    message(demo ? 'Saved in this browser.' : (remove ? 'Deleted' : 'Published') + ' on GitHub. Visitors will see the change after the site rebuilds.');
    byId('message').scrollIntoView({block:'nearest'});
  } finally {
    busy = false;
    controls.forEach(el => el.disabled = false);
  }
}
byId('publish').onclick = () => publish(false).catch(report);
byId('remove').onclick = () => publish(true).catch(report);

async function start() {
  const query = new URLSearchParams(location.search);
  const returning = !demo && (query.has('code') || query.has('error'));
  const pending = returning && stored(loginKey);
  const controls = document.querySelectorAll('input, textarea, select, button');
  controls.forEach(el => el.disabled = true);
  if (returning) {
    try {
      await finishLogin(query, pending);
      if (pending.reader) {
        location.replace('index.html' + (pending.id ? '?post='+encodeURIComponent(pending.id) : ''));
        return;
      }
    } catch (error) { notice = error.message; }
  }
  posts = await readPosts();
  options();
  const id = pending?.id || query.get('post') || '';
  select(id);
  if (id && !choose.value) notice = 'This post no longer exists. You are editing a new post.';
  controls.forEach(el => el.disabled = false);
  document.querySelector('main').inert = false;
  message(notice);
}
start().catch(error => {
  document.querySelector('main').inert = false;
  byId('login').disabled = false;
  report(error);
});
