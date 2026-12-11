import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const context: {TenApiValidation?:{schemaRules:(schema:unknown,schemas?:Record<string,unknown>)=>string[]}} = {};
runInNewContext(readFileSync('assets/console/validation-help.js','utf8'),context);
const rules=context.TenApiValidation!.schemaRules;
test('validation help preserves nested required fields, alternatives, bounds and date examples',()=>{
 const output=rules({type:'object',additionalProperties:false,required:['items'],properties:{date:{type:'string',format:'date'},items:{type:'array',minItems:1,maxItems:100,uniqueItems:true,items:{type:'object',required:['quantity'],properties:{quantity:{type:'integer',minimum:1,maximum:1000},amount:{anyOf:[{type:'string',pattern:'^[0-9]+$'},{type:'integer',minimum:0}]}}}},mode:{enum:['AUTO','MANUAL'],default:'AUTO'}}}).join('\n');
 for(const text of ['2026-12-11','20261211은 허용되지 않음','필수 필드 — items','정의되지 않은 추가 필드 거부','배열 최소 항목 수 — 1','배열 최대 항목 수 — 100','중복된 항목 불가','quantity [필수]','최솟값 (포함) — 1','최댓값 (포함) — 1000','하나 이상 충족','^[0-9]+$','AUTO','MANUAL','생략 시 기본값'])assert.ok(output.includes(text),text);
});
test('validation help resolves local refs and terminates recursive references',()=>{
 const text=rules({$ref:'#/components/schemas/Node'},{Node:{type:'object',properties:{next:{$ref:'#/components/schemas/Node'},name:{type:'string',minLength:2,maxLength:40}}}}).join('\n');
 assert.match(text,/반복 구조/);assert.match(text,/최소 글자 수 — 2/);assert.match(text,/최대 글자 수 — 40/);
 const choices=rules({allOf:[{minimum:1},{maximum:5}],oneOf:[{const:'A'},{const:'B'}],not:{const:'C'},if:{const:1},then:{required:['a']},else:{required:['b']}}).join('\n');
 for(const text of ['모두 충족','정확히 하나','허용되지 않는 조건','분기 조건','조건 충족 시','조건 불충족 시'])assert.ok(choices.includes(text));
});
