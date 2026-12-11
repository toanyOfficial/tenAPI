'use strict';
// Read the original schema, preserving alternatives and nested rules that form rendering may simplify.
(() => {
  function schemaRules(schema, schemas = {}) {
    const lines = [];
    const visit = (value, path, active) => {
      if (value === true) { lines.push(path + ': 별도 형식 제한 없음'); return; }
      if (value === false) { lines.push(path + ': 허용되지 않는 값'); return; }
      if (!value || typeof value !== 'object') return;
      if (value.$ref) {
        const name = value.$ref.startsWith('#/components/schemas/') ? value.$ref.slice(21).replace(/~1/g,'/').replace(/~0/g,'~') : undefined;
        if (name && schemas[name] && !active.has(name)) visit(schemas[name], path, new Set([...active,name]));
        else lines.push(path + ': 참조 규칙 ' + value.$ref + (active.has(name) ? ' (반복 구조)' : ''));
      }
      const add = text => lines.push(path + ': ' + text);
      const types = { string:'문자열', number:'숫자', integer:'정수', boolean:'참/거짓', object:'JSON 객체', array:'JSON 배열', null:'null' };
      if (value.type) add('자료형 — ' + (Array.isArray(value.type) ? value.type : [value.type]).map(type => types[type] || type).join(' 또는 '));
      if (value.nullable) add('null 허용');
      if (value.description) add(value.description);
      if (value.format) {
        const formats = {date:'YYYY-MM-DD 형식의 실제 날짜. 예: 2026-12-11 (20261211은 허용되지 않음)', 'date-time':'날짜·시간 형식. 시간대 포함 예: 2026-12-11T12:00:00+09:00', email:'이메일 주소 형식', uuid:'UUID 형식', uri:'URI 형식', binary:'파일 데이터', int64:'64비트 정수 형식'};
        add('형식 — ' + (formats[value.format] || value.format));
      }
      if (Object.hasOwn(value,'const')) add('허용값 — ' + JSON.stringify(value.const));
      if (value.enum) add('허용값 — ' + value.enum.map(item=>JSON.stringify(item)).join(', '));
      for (const [key,label] of [['minLength','최소 글자 수'],['maxLength','최대 글자 수'],['minimum','최솟값 (포함)'],['maximum','최댓값 (포함)'],['minItems','배열 최소 항목 수'],['maxItems','배열 최대 항목 수'],['minProperties','객체 최소 필드 수'],['maxProperties','객체 최대 필드 수'],['minContains','조건에 맞는 최소 항목 수'],['maxContains','조건에 맞는 최대 항목 수']]) if(value[key]!==undefined)add(label+' — '+value[key]);
      if(typeof value.exclusiveMinimum==='number'||value.exclusiveMinimum===true)add('최솟값 (미포함) — '+(value.exclusiveMinimum===true?value.minimum:value.exclusiveMinimum));
      if(typeof value.exclusiveMaximum==='number'||value.exclusiveMaximum===true)add('최댓값 (미포함) — '+(value.exclusiveMaximum===true?value.maximum:value.exclusiveMaximum));
      if(value.multipleOf!==undefined)add(value.multipleOf+'의 배수');
      if(value.pattern)add('정규식 — '+value.pattern);
      if(value.uniqueItems)add('배열 안에 중복된 항목 불가');
      if(Object.hasOwn(value,'default'))add('생략 시 기본값 — '+JSON.stringify(value.default));
      if(value.additionalProperties===false)add('정의되지 않은 추가 필드 거부');
      if(value.additionalProperties&&typeof value.additionalProperties==='object')visit(value.additionalProperties,path+'.<추가 필드>',active);
      if(value.required?.length)add('필수 필드 — '+value.required.join(', '));
      if(value.properties)for(const [key,child]of Object.entries(value.properties))visit(child,path+'.'+key+(value.required?.includes(key)?' [필수]':' [선택]'),active);
      if(value.items)visit(value.items,path+'[]',active);
      if(value.prefixItems)value.prefixItems.forEach((item,index)=>visit(item,path+'['+index+']',active));
      for(const [key,label]of [['allOf','다음 조건을 모두 충족'],['anyOf','다음 조건 중 하나 이상 충족'],['oneOf','다음 조건 중 정확히 하나 충족']])if(value[key]){add(label);value[key].forEach((item,index)=>visit(item,path+' / '+label+' '+(index+1),active));}
      for(const [key,label]of [['not','허용되지 않는 조건'],['if','분기 조건'],['then','조건 충족 시'],['else','조건 불충족 시'],['contains','배열에 필요한 항목 조건'],['propertyNames','필드 이름 조건']])if(value[key]!==undefined)visit(value[key],path+' / '+label,active);
      for(const [key,required]of Object.entries(value.dependentRequired||{}))add(key+'가 있으면 필수 — '+required.join(', '));
      for(const [key,child]of Object.entries(value.dependentSchemas||{}))visit(child,path+' / '+key+'가 있을 때',active);
      for(const [pattern,child]of Object.entries(value.patternProperties||{}))visit(child,path+' / 필드 이름 정규식 '+pattern,active);
    };
    visit(schema, '값', new Set());
    return [...new Set(lines)];
  }
  globalThis.TenApiValidation = { schemaRules };
})();
