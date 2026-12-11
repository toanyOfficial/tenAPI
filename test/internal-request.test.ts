import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Reflector } from '@nestjs/core';
import { ExecutionContext } from '@nestjs/common';
import { InternalRequest, isLoopback, LocalRequestGuard, requestCaller, writeCaller } from '../src/internal/request-context';
const req=(headers:Record<string,string|string[]|undefined>={}):InternalRequest=>({headers}) as InternalRequest;
test('local metadata uses a system context and requires a namespace for writes',()=>{
  assert.deepEqual(requestCaller(req()),{clientId:'internal',actorId:'system',role:'ADMIN',clientProvided:false});
  assert.throws(()=>writeCaller(req()));
  assert.deepEqual(writeCaller(req({'x-internal-client':'new-project'})),{clientId:'new-project',actorId:'system',role:'ADMIN',clientProvided:true});
});
test('caller-supplied customer metadata is validated without a registry or secret',()=>{
  const input=req({'x-internal-client':'new-project','x-actor-id':'customer-1','x-actor-role':'CUSTOMER','x-actor-phone':'01011112222'});
  assert.equal(requestCaller(input).role,'CUSTOMER');assert.equal(requestCaller(input).phone,'01011112222');
  for(const headers of [
    {'x-actor-role':'CUSTOMER'},
    {'x-actor-id':'user','x-actor-role':'CUSTOMER'},
    {'x-actor-id':'user'},
    {'x-actor-id':'user','x-actor-role':'SUPER_ADMIN'},
    {'x-internal-client':'bad/name'},
    {'x-internal-client':['one','two']},
    {'x-actor-id':'user','x-actor-role':'CUSTOMER','x-actor-phone':'letters'}
  ])assert.throws(()=>requestCaller(req(headers)));
});
test('network policy uses socket addresses and refuses forwarded requests',()=>{
  for(const ip of ['127.0.0.1','127.0.0.2','::1','::ffff:127.0.0.1'])assert.equal(isLoopback(ip),true);
  for(const ip of [undefined,'0.0.0.0','192.0.2.1','::ffff:192.0.2.1','localhost','127.not-an-ip'])assert.equal(isLoopback(ip),false);
  const guard=new LocalRequestGuard(new Reflector());
  const context=(remoteAddress:string,headers:Record<string,string>={})=>({switchToHttp:()=>({getRequest:()=>({socket:{remoteAddress},headers,path:'/health/live'})}),getHandler:()=>()=>{},getClass:()=>class{}}) as unknown as ExecutionContext;
  assert.equal(guard.canActivate(context('127.0.0.1')),true);
  assert.throws(()=>guard.canActivate(context('192.0.2.1',{'x-forwarded-for':'127.0.0.1'})));
  for(const name of ['forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-proto'])assert.throws(()=>guard.canActivate(context('127.0.0.1',{[name]:'192.0.2.1'})));
});
