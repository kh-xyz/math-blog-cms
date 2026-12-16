import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/worker.mjs';

const env = {SITE_URL:'https://demo.example/blog/',REPO:'demo/site',BRANCH:'demo',
  POSTS_PATH:'docs/blog/posts.json',CLIENT_ID:'demo',CLIENT_SECRET:'dummy',OWNER_ID:'123'};
async function call(action, input) {
  return worker.fetch(new Request('https://worker.example/'+action, {
    method:'POST', headers:{Origin:'https://demo.example','Content-Type':'application/json'},
    body:JSON.stringify(input)
  }),env);
}

test('Images and archive are committed together, under the configured directory',async t=>{
  const data = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256',Buffer.from(data,'base64'))).toString('hex').slice(0,32);
  const path = 'media/'+hash+'.png';
  const post = {title:'Example',date:'2026-01-01',body:'![Pixel]('+path+'#width=75)'};
  let updates=0, blobs=0, reject=false;
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    const payload = options.body && JSON.parse(options.body);
    const route = url.replace('https://api.github.com/repos/demo/site/','');
    switch(route) {
      case 'https://github.com/login/oauth/access_token': return Response.json({access_token:'dummy'});
      case 'https://api.github.com/user': return Response.json({id:123});
      case 'git/ref/heads/demo': return Response.json({object:{sha:'parent'}});
      case 'contents/docs/blog/posts.json?ref=parent': return Response.json({sha:'old',content:'W10='});
      case 'git/commits/parent': return Response.json({tree:{sha:'base-tree'}});
      case 'git/blobs':
        assert.equal(options.method,'POST');
        blobs++;
        if (payload.content===data) return Response.json({sha:'picture'});
        assert.deepEqual(JSON.parse(Buffer.from(payload.content,'base64')),[{...post,id:'example'}]);
        return Response.json({sha:'archive'});
      case 'git/trees':
        assert.equal(payload.base_tree,'base-tree');
        assert.deepEqual(payload.tree.map(f=>[f.path,f.sha]),[['docs/blog/'+path,'picture'],['docs/blog/posts.json','archive']]);
        return Response.json({sha:'tree'});
      case 'git/commits':
        assert.deepEqual(payload.parents,['parent']);
        assert.equal(payload.tree,'tree');
        return Response.json({sha:'commit'});
      case 'git/refs/heads/demo':
        assert.equal(options.method,'PATCH');
        assert.deepEqual(payload,{sha:'commit',force:false});
        if(reject) return new Response(null,{status:409});
        updates++;
        return Response.json({});
      default: throw Error('Unexpected request');
    }
  });
  const session=(await (await call('exchange',{code:'test',verifier:'a'.repeat(64)})).json()).ticket;
  const submit=images=>call('write-images',{session,post,images});
  assert.equal((await call('write-images',{post,images:[{path,data}]})).status,401);
  assert.equal((await submit([{path:'../unexpected.png',data}])).status,400);
  assert.equal((await submit([{path,data:data.slice(0,-8)}])).status,400);
  assert.equal(blobs,0);
  const saved=await submit([{path,data}]);
  assert.equal(saved.status,200);
  assert.equal((await saved.json()).sha,'archive');
  assert.equal(blobs,2);
  reject=true;
  assert.equal((await submit([{path,data}])).status,409);
  assert.equal(updates,1);
});
