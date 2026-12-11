import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {connect,createServer} from 'node:net';
import {networkInterfaces,tmpdir} from 'node:os';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
test('compiled server ignores external host overrides and project-file runtime settings', {timeout:20000},async()=>{
 const reservation=createServer();reservation.listen(0,'127.0.0.1');await once(reservation,'listening');const address=reservation.address();assert.ok(address&&typeof address!=='string');const port=address.port;await new Promise<void>(r=>reservation.close(()=>r()));
 const cwd=await mkdtemp(join(tmpdir(),'platform-api-test-'));
 await writeFile(join(cwd,'.env'),'PORT=1\nHOST=0.0.0.0\nHOSTNAME=0.0.0.0\nNODE_ENV=invalid\nDB_ENABLED=false\n');
 const child=spawn(process.execPath,[resolve('dist/main.js')],{cwd,env:{PATH:process.env.PATH,PORT:String(port),HOST:'0.0.0.0',HOSTNAME:'0.0.0.0'},stdio:['ignore','pipe','pipe']});
 const exit=once(child,'exit');let output='';child.stdout.on('data',chunk=>output+=String(chunk));
 try{
  for(let i=0;i<100&&!output.includes('listening');i++){if(child.exitCode!==null)throw new Error('Server exited');await new Promise(r=>setTimeout(r,50));}
  const event=output.split('\n').filter(Boolean).map(line=>JSON.parse(line)).find(x=>x.event==='listening');assert.equal(event.host,'127.0.0.1');assert.equal(event.port,port);
  for(const [path,status] of [['/health/live',200],['/health/ready',503],['/',503],['/api/v1/dandorak/public/menu',503]] as const){const response=await fetch(`http://127.0.0.1:${port}${path}`);assert.equal(response.status,status);await response.arrayBuffer();}
  const publicAddress=Object.values(networkInterfaces()).flat().find(i=>i?.family==='IPv4'&&!i.internal)?.address;
  if(publicAddress){const connected=await new Promise<boolean>(r=>{const s=connect({host:publicAddress,port});s.setTimeout(700);s.once('connect',()=>{s.destroy();r(true);});s.once('error',()=>r(false));s.once('timeout',()=>{s.destroy();r(false);});});assert.equal(connected,false);}
  const started=Date.now();child.kill('SIGTERM');const [code,signal]=await exit;assert.equal(code,0);assert.equal(signal,null);assert.ok(Date.now()-started<30000);
 }finally{if(child.exitCode===null)child.kill('SIGKILL');await rm(cwd,{recursive:true,force:true});}
});
