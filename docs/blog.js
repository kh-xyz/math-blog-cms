"use strict";

window.MathJax = {
  startup: { typeset: false },
  chtml: { adaptiveCSS: false },
  loader: { load: ['ui/safe', '[tex]/amscd'] },
  tex: {
    packages: { '[+]': ['amscd'], '[-]': ['autoload', 'require'] },
    macros: { RR: '\\mathbb{R}', NN: '\\mathbb{N}', ZZ: '\\mathbb{Z}', CC: '\\mathbb{C}' }
  }
};

const byId = id => document.getElementById(id);
const formatDate = date => new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
}).format(new Date(date));
const latestFirst = (a,b) => b.date.localeCompare(a.date);
const md = window.markdownit?.({ html: false, linkify: false });
// Capture TeX before Markdown interprets backslashes, underscores or asterisks.
const pairs = [['\\(', '\\)'], ['\\[', '\\]'], ['$$', '$$'], ['$', '$']];
md?.inline.ruler.before('escape', 'tex', (state, silent) => {
  const {src, pos, posMax} = state;
  const pair = pairs.find(([open]) => src.startsWith(open, pos));
  if (!pair) return false;
  const [open, close] = pair;
  const start = pos + open.length;
  if (open === '$' && /\s/.test(src[start])) return false;
  let end = start;
  while (end < posMax && !src.startsWith(close, end)) {
    end += src[end] === '\\' ? 2 : 1;
  }
  if (end === start || end + close.length > posMax) return false;
  if (open === '$' && (/\s/.test(src[end-1]) || /\d/.test(src[end+1]))) return false;
  if (!silent) {
    const token = state.push('tex', '', 0);
    token.content = src.slice(start, end);
    token.block = open === '\\[' || open === '$$';
  }
  state.pos = end + close.length;
  return true;
});
if (md) {
  md.renderer.rules.tex = (tokens, i) => {
    const t = tokens[i];
    return '<span class="formula" data-display="' + t.block + '">' +
      md.utils.escapeHtml(t.content) + '</span>';
  };
  // The article title already occupies level two.
  for (const type of ['heading_open', 'heading_close']) {
    md.renderer.rules[type] = (tokens, i) => {
      const n = Math.min(6, Math.max(3, Number(tokens[i].tag[1]) + 1));
      return type.endsWith('open') ? '<h' + n + '>' : '</h' + n + '>';
    };
  }
}
let typesetting = Promise.resolve();
function render(post) {
  const article = byId('post');
  const title = document.createElement('h2');
  const date = document.createElement('time');
  date.dateTime = post.date;
  date.textContent = post.date ? formatDate(post.date) : '';
  const content = document.createElement('div');
  if (md) {
    title.innerHTML = md.renderInline(post.title || 'Untitled');
    content.innerHTML = md.render(post.body);
  } else {
    title.textContent = post.title;
    content.style.whiteSpace = 'pre-wrap';
    content.textContent = post.body;
  }
  article.replaceChildren(date, title, content);
  if (typeof blogImages !== 'undefined') blogImages.display(content);
  const formulas = article.querySelectorAll('.formula');
  if (!formulas.length) return;
  typesetting = typesetting.then(async () => {
    await MathJax.startup.promise;
    if (!content.isConnected) return;
    MathJax.texReset();
    for (const el of formulas) {
      if (!el.isConnected) return;
      const display = el.dataset.display === 'true';
      el.replaceChildren(await MathJax.tex2chtmlPromise(el.textContent, { display }));
    }
    MathJax.startup.document.updateDocument();
  }).catch(() => {
    if (content.isConnected) content.prepend('MathJax could not finish rendering. Reload to try again.');
  });
}
