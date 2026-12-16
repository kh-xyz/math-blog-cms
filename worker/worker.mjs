// Configure these bindings in Cloudflare. See README.md.
const utf8 = new TextEncoder();
const decode = new TextDecoder();
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
function base64(data) {
  let binary = '';
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary);
}
// Encrypted bearer tickets only work at this API, for their original origin.
async function keyFor(secret) {
  const digest = await crypto.subtle.digest('SHA-256',utf8.encode('math-blog-v1:' + secret));
  return crypto.subtle.importKey('raw',digest,'AES-GCM',false,['encrypt','decrypt']);
}
async function seal(key,origin,token,expires) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf8.encode(origin)},
    key,utf8.encode(JSON.stringify({token,expires})));
  return base64([...iv,...new Uint8Array(cipher)]);
}
async function openTicket(key,origin,ticket) {
  try {
    if (!ticket || ticket.length > 4096) return;
    const value = bytes(ticket);
    const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:value.slice(0,12),additionalData:utf8.encode(origin)},
      key,value.slice(12));
    const {token,expires} = JSON.parse(decode.decode(plain));
    if (expires > Date.now()) return token;
  } catch {}
}
function github(token,path,data) {
  const headers = {Authorization:'Bearer '+token,'User-Agent':'math-blog-cms'};
  const options = {headers};
  if (data) {
    headers['Content-Type'] = 'application/json';
    options.method = 'PUT';
    options.body = JSON.stringify(data);
  }
  return fetch('https://api.github.com' + path,options);
}
// Pin both files and the parent tree to the same commit. A non-fast-forward
// update fails without changing the branch if another author wins the race.
async function git(token, repo, path, body, method = 'POST') {
  const options = {headers:{Authorization:'Bearer '+token,'User-Agent':'math-blog-cms'}};
  if (body) {
    options.headers['Content-Type'] = 'application/json';
    options.method = method;
    options.body = JSON.stringify(body);
  }
  const response = await fetch('https://api.github.com/repos/'+repo+'/git/'+path, options);
  if (!response.ok) throw Object.assign(Error('Git request failed'), {gitStatus:response.status});
  return response.json();
}

async function validateImages(images, post) {
  if (!Array.isArray(images) || !images.length || images.length > 12 || typeof post?.body !== 'string') return false;
  let total = 0;
  const seen = new Set();
  for (const {path,data} of images) {
    if (typeof path !== 'string' || typeof data !== 'string' || data.length > 4000000 ||
        !/^media\/[a-f0-9]{32}\.(webp|png)$/.test(path) || !post.body.includes(path) || seen.has(path)) return false;
    seen.add(path);
    let binary;
    try { binary = bytes(data); } catch { return false; }
    total += binary.length;
    if (total > 8000000 || binary.length < 24) return false;
    if (path.endsWith('.webp')) {
      if (decode.decode(binary.slice(0,4)) !== 'RIFF' || decode.decode(binary.slice(8,12)) !== 'WEBP') return false;
    } else if (binary.slice(0,8).join() !== '137,80,78,71,13,10,26,10') return false;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',binary));
    const hash = Array.from(digest.slice(0,16), b => b.toString(16).padStart(2,'0')).join('');
    if (path.slice(6,38) !== hash) return false;
  }
  return true;
}

async function publishImages(token,repo,ref,parent,file,data,images,message) {
  const tree = [];
  const folder = file.slice(0,file.lastIndexOf('/')+1);
  const base = await git(token,repo,'commits/'+parent);
  for (const image of images) {
    const blob = await git(token,repo,'blobs',{content:image.data,encoding:'base64'});
    tree.push({path:folder+image.path,type:'blob',mode:'100644',sha:blob.sha});
  }
  const archive = await git(token,repo,'blobs',{content:base64(data),encoding:'base64'});
  tree.push({path:file,type:'blob',mode:'100644',sha:archive.sha});
  const result = await git(token,repo,'trees',{base_tree:base.tree.sha,tree});
  const commit = await git(token,repo,'commits',{tree:result.sha,parents:[parent],message});
  await git(token,repo,'refs/'+ref,{sha:commit.sha,force:false},'PATCH');
  return archive.sha;
}

export default {
  async fetch(request,env) {
    const {pathname} = new URL(request.url);
    const {REPO:repo, OWNER_ID:owner, SITE_URL:site, CLIENT_ID:client} = env;
    const branch = env.BRANCH || 'main';
    const file = env.POSTS_PATH || 'docs/posts.json';
    if (!env.CLIENT_SECRET || !client || !/^\d+$/.test(owner) ||
        !/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^https:\/\/[^?#]+\/$/.test(site) ||
        !/^(?:[\w.-]+\/)*posts\.json$/.test(file) || file.split('/').some(s => s === '.' || s === '..')) {
      return new Response('Check the Worker settings in README.md.', {status:503});
    }
    const callback = new URL('editor.html', site);
    const audience = JSON.stringify([callback.href, repo, file, branch, owner, client]);
    const origin = request.headers.get('Origin');
    if (origin !== callback.origin) return new Response(null,{status:403});
    const headers = {'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST',
      'Access-Control-Allow-Headers':'Content-Type','Cache-Control':'no-store','Vary':'Origin'};
    const reply = (data,status=200) => Response.json(data,{headers,status});
    const fail = (error,status=400) => reply({error},status);
    if (request.method === 'OPTIONS') return new Response(null,{status:204,headers});
    if (request.method !== 'POST' || request.headers.get('Content-Type') !== 'application/json' ||
        !['/exchange','/read','/write','/write-images'].includes(pathname)) return fail('Invalid request.');
    let step = 'validating the request';
    try {
      const key = await keyFor(env.CLIENT_SECRET);
      const input = await request.json();
      if (pathname === '/exchange') {
        const {code,verifier} = input;
        if (typeof code !== 'string' || !code || code.length > 256 ||
            typeof verifier !== 'string' || !/^[0-9a-f]{64}$/.test(verifier)) return fail('Invalid login.');
        step = 'exchanging the login code';
        const exchange = await fetch('https://github.com/login/oauth/access_token',{
          method:'POST', headers:{Accept:'application/json','Content-Type':'application/json'},
          body:JSON.stringify({client_id:env.CLIENT_ID,client_secret:env.CLIENT_SECRET,
            redirect_uri:callback.href,code,code_verifier:verifier})
        });
        const {access_token,expires_in} = await exchange.json();
        if (!exchange.ok || !access_token) return fail('GitHub login failed. Try signing in again.',403);
        step = 'checking your GitHub account';
        const user = await github(access_token,'/user');
        if (!user.ok) return fail('Account check returned HTTP '+user.status,403);
        step = 'reading the GitHub identity';
        const account = await user.json();
        if (String(account.id) !== String(owner)) return fail('Only the configured author can publish.',403);
        step = 'starting your session';
        const expires = Date.now()+1000*Math.min(28800,expires_in || 28800);
        return reply({ticket:await seal(key,audience,access_token,expires),expires});
      }
      const token = await openTicket(key,audience,input.session);
      const expired = () => fail('Session expired. Sign in again before publishing.',401);
      if (!token) return expired();
      const path = '/repos/'+repo+'/contents/'+file;
      const withImages = pathname === '/write-images';
      const ref = 'heads/' + branch.split('/').map(encodeURIComponent).join('/');
      let revision = branch;
      if (withImages) {
        step = 'checking the image attachments';
        if (!await validateImages(input.images,input.post)) return fail('Invalid image, filename or attachment size.');
        revision = (await git(token,repo,'ref/'+ref)).object.sha;
      }
      step = 'reading the archive';
      const source = await github(token,path+'?ref='+encodeURIComponent(revision));
      if (source.status === 401) return expired();
      if (!source.ok) return fail('GitHub could not load posts ('+source.status+').',source.status);
      const {content,sha} = await source.json();
      if (!content || !sha) return fail('Could not read the full archive. Check the GitHub file size limit.',422);
      const posts = JSON.parse(decode.decode(bytes(content)));
      if (pathname === '/read') return reply({posts,sha});
      const {original,post} = input;
      if (!original && !post) return fail('Choose a post first.');
      if (post && (!['title','date','body'].every(k => typeof post[k] === 'string' && post[k].trim()) ||
          !/^\d{4}-\d\d-\d\d$/.test(post.date) || !Number.isFinite(Date.parse(post.date)))) return fail('Check title, date and body.');
      const id = original ? original.id : post.title.toLowerCase().normalize('NFKD')
        .replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,90) || crypto.randomUUID();
      const latest = posts.find(p => p.id === id);
      if (!original && latest) return fail('This post link already exists. Choose a different title.',409);
      if (original && (!latest || ['title','date','body'].some(k => latest[k] !== original[k]))) {
        return fail('Post changed on GitHub. Copy your draft before reloading and discarding the old draft.',409);
      }
      const next = posts.filter(p => p.id !== id);
      if (post) next.unshift({id,date:post.date,title:post.title.trim(),body:post.body});
      next.sort((a,b) => b.date.localeCompare(a.date));
      const data = utf8.encode(JSON.stringify(next,null,2)+'\n');
      if (data.length > 1000000) return fail('Archive too large. Split the file before publishing.');
      const action = !post ? 'Delete' : original ? 'Update' : 'Publish';
      step = 'committing to GitHub';
      const message = action+' blog post: '+(post || original).title;
      if (withImages) {
        step = 'publishing images with the post';
        const updated = await publishImages(token,repo,ref,revision,file,data,input.images,message);
        return reply({posts:next,id,previous:sha,sha:updated});
      }
      const saved = await github(token,path,{branch,sha,content:base64(data),message});
      if (saved.status === 401) return expired();
      if (saved.status === 409) return fail('Newer commit detected. Reload and review before retrying.',409);
      if (!saved.ok) return fail('GitHub rejected the change ('+saved.status+'). Check repository access.',saved.status);
      const result = await saved.json();
      return reply({posts:next,id,previous:sha,sha:result.content.sha});
    } catch (error) {
      if (error.gitStatus === 401) return fail('Session expired. Sign in again.',401);
      if (error.gitStatus) return fail('GitHub rejected the image commit ('+error.gitStatus+'). Check for newer edits or branch restrictions.',error.gitStatus);
      const kind = error instanceof TypeError ? 'Type error' : error instanceof ReferenceError ? 'Reference error' : 'Worker error';
      return fail(kind+' while '+step+'. Check GitHub before retrying.',502);
    }
  }
};
