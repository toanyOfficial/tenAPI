import 'reflect-metadata';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Controller,Get,HttpCode,INestApplication,Post,Req} from '@nestjs/common';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {AppModule} from '../src/app.module';
import {configureApp,openApi} from '../src/application';
import {DatabaseReadiness} from '../src/database/database';
import {InternalRequest,requestCaller,RequiresAdministrator,writeCaller} from '../src/internal/request-context';
@Controller('dandorak/test-internal')
class InternalController {
 @Get() read(@Req() r:InternalRequest){return requestCaller(r);}
 @Get('admin') @RequiresAdministrator() admin(){return {ok:true};}
 @Post() @HttpCode(200) write(@Req() r:InternalRequest){return writeCaller(r);}
}
async function fixture(probe:()=>Promise<boolean>):Promise<INestApplication>{
 const module=await Test.createTestingModule({imports:[AppModule],controllers:[InternalController]}).overrideProvider(DatabaseReadiness).useValue({check:probe}).compile();
 const app=module.createNestApplication({logger:false});configureApp(app);await app.init();return app;
}
test('DB-only readiness and root transition together; liveness stays independent',async()=>{
 let healthy=true;const app=await fixture(async()=>{if(!healthy)throw new Error('private-db-error');return true;});
 try{
  for(const path of ['/','/health/ready','/health/live']){const response=await request(app.getHttpServer()).get(path).expect(200);assert.deepEqual(response.body,{status:'ok'});assert.ok(response.headers['x-request-id']);}
  healthy=false;for(const path of ['/','/health/ready']){const response=await request(app.getHttpServer()).get(path).expect(503);assert.equal(response.body.error.code,'NOT_READY');assert.equal(response.body.requestId,response.headers['x-request-id']);assert.ok(!JSON.stringify(response.body).includes('private-db-error'));}
  await request(app.getHttpServer()).get('/health/live').expect(200);
 }finally{await app.close();}
});
test('local calls need no registered key; caller metadata and business role checks remain explicit',async()=>{
 const app=await fixture(async()=>true);
 try{
  const plain=await request(app.getHttpServer()).get('/api/v1/dandorak/test-internal').expect(200);assert.equal(plain.body.data.actorId,'system');
  const headers={'X-Internal-Client':'unregistered-project','X-Actor-Id':'customer-1','X-Actor-Role':'CUSTOMER','X-Actor-Phone':'01011112222'};
  const read=await request(app.getHttpServer()).get('/api/v1/dandorak/test-internal').set(headers).expect(200);assert.equal(read.body.data.clientId,'unregistered-project');
  await request(app.getHttpServer()).get('/api/v1/dandorak/test-internal/admin').set(headers).expect(403);
  await request(app.getHttpServer()).get('/api/v1/dandorak/test-internal/admin').expect(200);
  await request(app.getHttpServer()).post('/api/v1/dandorak/test-internal').send({}).expect(400);
  await request(app.getHttpServer()).post('/api/v1/dandorak/test-internal').set('X-Internal-Client','new-project').send({}).expect(200);
  await request(app.getHttpServer()).get('/api/v1/dandorak/test-internal').set('X-Actor-Id','incomplete').expect(400);
  await request(app.getHttpServer()).get('/api/v1/dandorak/test-internal').set('X-Forwarded-For','127.0.0.1').expect(403);
  const api=openApi(app);assert.equal(api.components?.securitySchemes,undefined);assert.ok(api.paths['/health/ready']);
  for(const path of Object.values(api.paths))for(const operation of Object.values(path??{}))if(operation&&typeof operation==='object'&&'responses'in operation){assert.ok(!('401'in operation.responses));assert.ok(!('security'in operation));}
 }finally{await app.close();}
});

test('browser home navigation redirects through the proxy while curl/JSON readiness stays unchanged',async()=>{
 let healthy=true;const app=await fixture(async()=>healthy);
 try{
  for(const ready of [true,false]){
   healthy=ready;
   for(const accept of [undefined,'*/*','application/json','text/*','text/html;q=0, application/json','application/json, text/html;q=0.5']){
    let probe=request(app.getHttpServer()).get('/');if(accept!==undefined)probe=probe.set('Accept',accept);
    const response=await probe.expect(ready?200:503);assert.equal(response.headers.location,undefined);assert.match(response.headers['content-type']!,/application\/json/);assert.match(response.headers.vary!,/Accept/);
   }
   for(const accept of ['text/html','text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8']){
    await request(app.getHttpServer()).get('/').set('Accept',accept).expect(302).expect('Location','/console');
    await request(app.getHttpServer()).get('/').set('Accept',accept).set('X-Forwarded-Proto','https').expect(302).expect('Location','/console').expect('Cache-Control','no-store');
   }
   await request(app.getHttpServer()).get('/health/ready').set('Accept','text/html').expect(ready?200:503);
  }
  assert.ok(openApi(app).paths['/']?.get?.responses['302']);
  await request(app.getHttpServer()).head('/').set('Accept','text/html').expect(503);
  await request(app.getHttpServer()).get('/health/live').set('Accept','text/html').expect(200);
  await request(app.getHttpServer()).get('/api/v1/dandorak/public/menu').set('Accept','text/html').set('X-Forwarded-Proto','https').expect(403);
  await request(app.getHttpServer()).get('/').set('Accept','application/json').set('X-Forwarded-Proto','https').expect(403);
 }finally{await app.close();}
});
