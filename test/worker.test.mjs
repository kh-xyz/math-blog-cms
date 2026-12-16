import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/worker.mjs';

const env = {
  SITE_URL:'https://example.github.io/notes/', REPO:'example/notes',
  OWNER_ID:'123', CLIENT_ID:'test', CLIENT_SECRET:'test-only'
};
const login = {code:'test',verifier:'a'.repeat(64)};
function call(action, input, settings=env, origin=new URL(settings.SITE_URL).origin) {
  return worker.fetch(new Request('https://worker.example.org/'+action, {
    method:'POST', headers:{Origin:origin,'Content-Type':'application/json'},
    body:JSON.stringify(input)
  }),settings);
}

test('Reject unauthenticated writes, untrusted origins and incorrect owner',async t=>{
  assert.equal((await call('write',{})).status,401);
  assert.equal((await call('read',{},env,'https://other.example')).status,403);
  assert.equal((await call('exchange',login,{...env,POSTS_PATH:'../posts.json'})).status,503);
  t.mock.method(globalThis,'fetch',async url=>Response.json(
    url.endsWith('/user') ? {id:456} : {access_token:'fake'}
  ));
  assert.equal((await call('exchange',login)).status,403);
});

for (const settings of [env,{...env,SITE_URL:'https://example.org/',REPO:'example/example.github.io',
    BRANCH:'publish',POSTS_PATH:'posts.json'}]) {
  test('Create, update, reject conflicts and delete at '+settings.SITE_URL, async t=>{
    let posts=[], version=0;
    const branch=settings.BRANCH || 'main';
    const file='https://api.github.com/repos/'+settings.REPO+'/contents/'+(settings.POSTS_PATH || 'docs/posts.json');
    t.mock.method(globalThis,'fetch',async (url,options)=>{
      if (url==='https://github.com/login/oauth/access_token') {
        const form=JSON.parse(options.body);
        assert.equal(form.redirect_uri,settings.SITE_URL+'editor.html');
        assert.equal(form.code_verifier,login.verifier);
        return Response.json({access_token:'dummy-user-token'});
      }
      assert.equal(options.headers.Authorization,'Bearer dummy-user-token');
      if (url==='https://api.github.com/user') return Response.json({id:123});
      if (options.method==='PUT') {
        assert.equal(url,file);
        const body=JSON.parse(options.body);
        assert.equal(body.branch,branch);
        assert.equal(body.sha,'sha'+version);
        posts=JSON.parse(Buffer.from(body.content,'base64'));
        return Response.json({content:{sha:'sha'+(++version)}});
      }
      assert.equal(url,file+'?ref='+branch);
      return Response.json({sha:'sha'+version,content:Buffer.from(JSON.stringify(posts)).toString('base64')});
    });
    const auth=await (await call('exchange',login,settings)).json();
    const session=auth.ticket;
    assert.ok(session && !JSON.stringify(auth).includes('dummy-user-token'));
    assert.equal((await call('read',{session},{...settings,OWNER_ID:'456'})).status,401);
    assert.equal((await call('read',{session},{...settings,BRANCH:'another'})).status,401);
    const save=(original,post)=>call('write',{session,original,post,branch:'ignored'},settings);
    const post={title:'Area of a disk',date:'2026-01-01',body:'π and \\(r^2\\)'};
    assert.equal((await save(null,post)).status,200);
    const first=posts[0];
    assert.deepEqual(first,{...post,id:'area-of-a-disk'});
    assert.equal((await save(null,post)).status,409);
    assert.equal((await save(first,{...post,title:'Renamed'})).status,200);
    assert.equal(posts[0].id,first.id);
    assert.equal((await save(first,null)).status,409);
    assert.equal((await save(posts[0],null)).status,200);
    assert.equal(version,3);
    assert.deepEqual(posts,[]);
  });
}
