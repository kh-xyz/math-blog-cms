"use strict";

const selectedId = new URLSearchParams(location.search).get('post');
const inform = text => { byId('message').textContent = text; };
byId('login').onclick = () => {
  if (session) {
    clearSession();
    inform('Signed out.');
  } else signIn(selectedId, true).catch(error => inform(error.message));
};
readPosts().then(posts => {
  inform(notice || stored(feedbackKey) || '');
  try { sessionStorage.removeItem(feedbackKey); } catch {}
  const status = byId('status');
  if (!posts.length) {
    status.textContent = 'No posts yet.';
    return;
  }
  for (const post of posts) {
    const row = document.createElement('li');
    const date = document.createElement('time');
    date.dateTime = post.date;
    date.textContent = formatDate(post.date);
    const link = document.createElement('a');
    link.href = '?post=' + encodeURIComponent(post.id);
    link.textContent = post.title;
    row.append(date, link);
    byId('archive').append(row);
  }
  const id = selectedId;
  const post = id ? posts.find(p => p.id === id) : posts[0];
  if (!post) {
    status.textContent = 'Post not found. Choose an entry above.';
    return;
  }
  byId('archive').children[posts.indexOf(post)].lastChild.setAttribute('aria-current', 'page');
  document.title = post.title + ' · ' + blogTitle;
  byId('edit').href = 'editor.html?post=' + encodeURIComponent(post.id);
  byId('tools').hidden = !session;
  byId('remove').onclick = async () => {
    if (!confirm('Delete “' + post.title + '” from the blog and discard its local draft?')) return;
    byId('remove').disabled = byId('login').disabled = true;
    try {
      inform(demo ? 'Saving…' : 'Checking GitHub…');
      await commit(post, null);
      try { localStorage.removeItem(draftId(post.id)); } catch {}
      sessionStorage.setItem(feedbackKey, JSON.stringify('Deleted “' + post.title + '”' + (demo ? ' locally.' : ' on GitHub.')));
      location.replace('index.html');
    } catch (error) {
      inform(error.message);
      byId('remove').disabled = byId('login').disabled = false;
    }
  };
  status.hidden = true;
  render(post);
}).catch(error => { byId('status').textContent = error.message; });
