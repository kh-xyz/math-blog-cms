"use strict";

const {clientId, title: blogTitle, home} = window.blogConfig;
const worker = window.blogConfig.worker.replace(/\/+$/, '');
const demo = !worker && !clientId;
const base = new URL('./', location.href);
const key = 'math-blog:' + base.pathname + ':' + (demo ? 'demo' : clientId) + ':';
const sessionKey = key + 'session';
const snapshotKey = key + 'recent';
const loginKey = key + 'login';
const feedbackKey = key + 'feedback';
const demoKey = key + 'posts';
const draftPrefix = key + 'draft:';
const draftId = id => draftPrefix + (id ? 'post:' + id : 'new');
document.title = byId('blog-title') ? blogTitle : 'Write · ' + blogTitle;
if (byId('blog-title')) {
  byId('blog-title').textContent = blogTitle;
  if (home) {
    byId('home').href = home;
    byId('home').hidden = false;
  }
}
const loginLabel = 'Sign in with GitHub';
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)),
  b => b.toString(16).padStart(2,'0')).join('');

function stored(key) {
  try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; }
}
let session = demo ? {local: true} : stored(sessionKey);
let notice = '';
if (demo) {
  const banner = document.createElement('div');
  banner.textContent = 'Demo · Changes are saved only in this browser.';
  byId('login').hidden = true;
  banner.className = 'demo';
  document.body.prepend(banner);
}
function displayAuth() {
  byId('login').textContent = session ? 'Sign out' : loginLabel;
  if (byId('new')) {
    byId('new').hidden = !session;
    if (!session) byId('tools').hidden = true;
  }
}
function clearSession() {
  session = null;
  try { sessionStorage.removeItem(sessionKey); } catch {}
  displayAuth();
}
function expire() {
  clearSession();
  notice = 'Session expired. Sign in again before publishing.';
  byId('message').textContent = notice;
}
function scheduleExpiry() {
  if (demo || !session) return;
  const left = session.expires - Date.now();
  if (left <= 0) expire();
  else setTimeout(scheduleExpiry, left);
}
scheduleExpiry();
displayAuth();
window.addEventListener('pageshow', event => {
  if (event.persisted) location.reload();
});

async function request(action, payload = {}) {
  const response = await fetch(worker + '/' + action, {
    method:'POST', cache:'no-store', credentials:'omit', redirect:'error',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ ...payload, session:session?.ticket })
  });
  const result = await response.json().catch(() => {
    throw Error('Check the Worker URL and its configuration.');
  });
  if (response.status === 401 && action !== 'exchange') expire();
  if (!response.ok) throw Error(result.error || 'Could not reach GitHub. Try again.');
  return result;
}
async function signIn(id, reader) {
  if (!clientId || !worker.startsWith('https://')) throw Error('Set both clientId and worker in config.js.');
  const state = random(), verifier = random();
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '');
  sessionStorage.setItem(loginKey, JSON.stringify({state, verifier, id, reader}));
  location.assign('https://github.com/login/oauth/authorize?' + new URLSearchParams({
    client_id: clientId, redirect_uri: new URL('editor.html', base).href, state,
    code_challenge: challenge, code_challenge_method: 'S256'
  }));
}
async function finishLogin(query, pending) {
  sessionStorage.removeItem(loginKey);
  history.replaceState(null, '', location.pathname);
  if (!pending || query.get('state') !== pending.state || !query.has('code')) {
    throw Error('GitHub login cancelled or invalid. Please try again.');
  }
  const credentials = await request('exchange', {code:query.get('code'), verifier:pending.verifier});
  if (!credentials.ticket) throw Error('Login failed. Please try again.');
  sessionStorage.setItem(sessionKey, JSON.stringify(credentials));
  session = credentials;
  scheduleExpiry();
  displayAuth();
  notice = 'Signed in. Review your draft and press Publish to commit to GitHub.';
}
function recent() {
  const copy = stored(snapshotKey);
  return copy && Date.now() - copy.time < 30 * 60 * 1000 ? copy : null;
}
async function readPosts() {
  const copy = recent();
  if (demo) {
    try {
      const saved = localStorage.getItem(demoKey);
      if (saved) return JSON.parse(saved).sort(latestFirst);
    } catch { notice = 'Local storage unavailable. Demo changes may not persist.'; }
  } else if (session) {
    try {
      const file = await request('read');
      if (copy && copy.prior.includes(file.sha) && file.sha !== copy.sha) return copy.posts;
      return file.posts.sort(latestFirst);
    } catch (error) {
      notice = error.message + ' Showing a saved copy.';
    }
  }
  try {
    const response = await fetch('posts.json?t=' + Date.now(), {cache:'no-store'});
    if (response.ok) {
      const feed = (await response.json()).sort(latestFirst);
      if (!copy || JSON.stringify(feed) === JSON.stringify(copy.posts)) return feed;
    }
  } catch {}
  if (copy) return copy.posts;
  throw Error('Could not load posts. Reload the page to retry.');
}
async function commit(original, post) {
  if (!session) throw Error('Sign in to GitHub first. No changes were published.');
  if (demo) {
    const posts = await readPosts();
    const id = original?.id || crypto.randomUUID();
    const latest = posts.find(p => p.id === id);
    if (original && JSON.stringify(original) !== JSON.stringify(latest)) {
      throw Error('Another tab changed this post. Copy your draft before reloading.');
    }
    const next = posts.filter(p => p.id !== id);
    if (post) next.unshift({ id, ...post });
    localStorage.setItem(demoKey, JSON.stringify(next.sort(latestFirst)));
    return { posts: next, id };
  }
  if (typeof blogImages === 'undefined') throw Error('Reload the editor to finish updating. Nothing was published.');
  const images = await blogImages.attachments(post, original);
  const result = await request(images.length ? 'write-images' : 'write', {original, post, images});
  const copy = recent();
  const prior = [...(copy?.prior || []), result.previous].slice(-30);
  result.posts.sort(latestFirst);
  try {
    sessionStorage.setItem(snapshotKey, JSON.stringify({...result, prior, time:Date.now()}));
  } catch {}
  return result;
}
