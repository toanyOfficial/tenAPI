'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const csrf = document.querySelector('.workspace').dataset.csrf;
  let catalog = [], schemas = {}, selected, busy = false, lastEditor = 'form', responseText = '', downloadUrl;
  const names = { province:'시·도', district:'시·군·구', phone:'전화번호', date:'날짜', startDate:'시작일', endDate:'종료일', month:'조회 월', startMonth:'시작 월', endMonth:'종료 월', keyword:'검색어', page:'페이지', pageSize:'한 페이지 개수', id:'데이터 ID', orderId:'주문 ID', quoteId:'견적 ID', clientId:'거래처 ID', businessId:'사업장 ID', requestId:'작업 ID', title:'제목', name:'이름', quantity:'수량', amount:'금액', items:'주문 품목', orderDateTime:'주문 일시', fulfillmentMethod:'수령 방법', address:'주소', roadAddress:'도로명 주소', detailedAddress:'상세 주소', receiver:'받는 분', sender:'보내는 분', version:'데이터 버전', fileName:'파일 이름', base64:'파일 데이터 (Base64)', fileBase64:'엑셀 파일', data:'데이터', time:'시간', phoneNumber:'전화번호', scheduledAt:'예약 시각', results:'처리 결과' };
  function el(tag, text, className) { const node=document.createElement(tag); if(text!==undefined)node.textContent=text; if(className)node.className=className; return node; }
  let validationFields = [], helpOpener;
  const helpDialog = el('dialog',undefined,'validation-dialog');
  helpDialog.id='validation-dialog';helpDialog.setAttribute('aria-labelledby','validation-title');helpDialog.setAttribute('aria-describedby','validation-note');
  const dialogHeader=el('div',undefined,'validation-dialog-header');
  const dialogTitle=el('h2','입력 검증 조건');dialogTitle.id='validation-title';
  const closeHelp=el('button','×','validation-close');closeHelp.type='button';closeHelp.setAttribute('aria-label','검증 조건 닫기');
  dialogHeader.append(dialogTitle,closeHelp);
  const dialogNote=el('p','현재 화면의 입력 조건을 모두 표시합니다. OpenAPI의 형식·필수·범위 조건이며, 실제 DB 상태·권한·업무 규칙은 실행 시 서버에서 추가 검증합니다.','validation-note');dialogNote.id='validation-note';
  const dialogSections=el('div',undefined,'validation-sections');
  helpDialog.append(dialogHeader,dialogNote,dialogSections);document.body.append(helpDialog);
  closeHelp.addEventListener('click',()=>helpDialog.close());
  helpDialog.addEventListener('close',()=>{document.documentElement.classList.remove('validation-modal-open');if(helpOpener?.isConnected)helpOpener.focus();});
  helpDialog.addEventListener('click',event=>{if(event.target!==helpDialog)return;const box=helpDialog.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)helpDialog.close();});
  function showValidation(key,opener) {
    helpOpener=opener;dialogSections.replaceChildren();dialogTitle.textContent='입력 검증 조건 · '+(selected?.id||'API');
    let target;
    for(const field of validationFields){
      const section=el('details',undefined,'validation-section');section.dataset.field=field.key;
      const heading=el('summary');heading.append(el('span',field.title),el('small',field.location));
      section.append(heading);const list=el('ul');
      list.append(el('li',field.required?'필수 입력':'선택 입력'));
      for(const line of [...window.TenApiValidation.schemaRules(field.schema,schemas),...(field.notes||[])])list.append(el('li',line));
      section.append(list);section.open=field.key===key;
      if(section.open)target=heading;
      dialogSections.append(section);
    }
    document.documentElement.classList.add('validation-modal-open');helpDialog.showModal();
    requestAnimationFrame(()=>{if(target&&helpDialog.open){target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});}});
  }
  function helpButton(key,title) {
    const button=el('button','?','validation-help');button.type='button';button.dataset.validationFor=key;button.setAttribute('aria-label',title+' 검증 조건');button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','validation-dialog');
    button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();showValidation(key,button);});return button;
  }
  function registerInlineHelp(input,host,field) {
    validationFields.push({...field,key:input.id});host.querySelector('.validation-help')?.remove();host.append(helpButton(input.id,field.title));
  }
  function registerHelp(input,field) {
    validationFields.push({...field,key:input.id});
    let row=input.parentElement;
    if(!row.classList.contains('input-help-row')){row=el('div',undefined,'input-help-row');input.before(row);row.append(input);}
    row.querySelector('.validation-help')?.remove();
    row.append(helpButton(input.id,field.title));
  }
  function resolve(schema) {
    let result=schema||{};
    if(result.$ref)result=schemas[result.$ref.split('/').pop()]||{};
    const choices=result.anyOf||result.oneOf;
    if(choices)result={...result,...resolve(choices.find(x=>x.type==='string')||choices.find(x=>x.type!=='null')||choices[0])};
    if(result.allOf)result={...result,...result.allOf.map(resolve).reduce((a,b)=>({...a,...b}),{})};
    return result;
  }
  function description(schema) {
    const value=resolve(schema);
    if(value.description)return value.description;
    if(value.type==='array'){const item=resolve(value.items);return item.properties?'JSON 배열 · 항목 필드: '+Object.keys(item.properties).join(', '):'JSON 배열로 입력하세요. 예: ["값"]';}
    if(value.type==='object')return 'JSON 객체로 입력하세요.'+(value.properties?' 필드: '+Object.keys(value.properties).join(', '):'');
    if(value.format==='date')return '날짜 형식: YYYY-MM-DD';
    if(value.format==='date-time')return '시간대 포함 일시. 예: 2030-01-10T12:00:00+09:00';
    if(value.pattern)return '정해진 형식의 값입니다. 큰 정수와 금액은 문자열을 사용하세요.';
    return '';
  }
  function control(name, schema, required, location) {
    const validationSchema=schema;
    schema=resolve(schema);
    const wrapper=el('div');
    if(['object','array'].includes(schema.type))wrapper.className='full';
    const label=el('label',names[name]||name);if(required)label.append(el('span','필수','required'));label.append(el('span',name,'field-location'));
    const id='field-'+location+'-'+name;
    label.htmlFor=id;
    let input;
    if(schema.enum||schema.type==='boolean'){
      input=el('select');input.append(new Option('선택하세요',''));
      for(const value of schema.enum||[true,false])input.append(new Option(String(value),String(value)));
    }else if(['object','array'].includes(schema.type)){
      input=el('textarea');input.rows=4;input.spellcheck=false;input.placeholder=schema.type==='array'?'[ ... ]':'{ ... }';
    }else{
      input=el('input');input.type='text';input.autocomplete='off';
      input.placeholder=schema.format==='date'?'YYYY-MM-DD':name==='province'?'예: 서울특별시':name==='district'?'예: 강남구':name==='phone'?'예: 01012345678':schema.format==='date-time'?'YYYY-MM-DDTHH:mm:ss+09:00':(names[name]||name)+' 입력';
      if(schema.type==='number'||schema.type==='integer')input.inputMode='decimal';
    }
    input.id=id;input.dataset.name=name;input.dataset.location=location;input.required=required;
    input._schema=schema;
    if(schema.default!==undefined&&schema.default!==null)input.value=typeof schema.default==='object'?JSON.stringify(schema.default):String(schema.default);
    wrapper.append(label,input);
    let visibleInput=input;
    if(name==='fileBase64'){
      input.type='hidden';input.required=false;
      const file=el('input');file.type='file';file.accept='.xlsx';file.id=id+'-file';file.setAttribute('aria-label','엑셀 파일 선택');label.htmlFor=file.id;visibleInput=file;
      file.addEventListener('change',()=>{
        const chosen=file.files[0];
        input.value='';
        input.dispatchEvent(new Event('input',{bubbles:true}));
        if(!chosen)return;
        if(chosen.size>2*1024*1024){file.value='';$('form-error').textContent='엑셀 파일은 2MiB 이하로 선택하세요.';$('form-error').hidden=false;return;}
        const reader=new FileReader();reader.onload=()=>{if(!input.isConnected||file.files[0]!==chosen)return;input.value=String(reader.result).split(',')[1];input.dispatchEvent(new Event('input',{bubbles:true}));};reader.onerror=()=>{$('form-error').textContent='파일을 읽지 못했습니다.';$('form-error').hidden=false;};reader.readAsDataURL(chosen);
      });wrapper.append(file);
    }
    const notes=location==='query'?['조회 조건 한 개당 화면 중계 한도: 2,048자']:location==='path'?['주소 값 한 개당 화면 중계 한도: 256자']:[];
    if(name==='fileBase64')notes.push('화면 파일 선택: XLSX만 지원, 최대 2MiB. 파일 내용은 실행 시 서버가 다시 검사합니다.');
    registerHelp(visibleInput,{title:names[name]||name,location:location+' · '+name,schema:validationSchema,required,notes});
    const help=description(schema);if(help)wrapper.append(el('p',help,'field-help'));
    input.addEventListener('input',()=>{if(location!=='body')return;lastEditor='form';$('confirm-write').checked=false;try{$('body-json').value=JSON.stringify(collect('body'),null,2);}catch{}});
    return wrapper;
  }
  function collect(location) {
    const value={};
    for(const input of document.querySelectorAll('[data-location="'+location+'"]')){
      const raw=input.value;if(raw==='')continue;
      const schema=input._schema;
      if(location!=='body')value[input.dataset.name]=raw;
      else if(['array','object'].includes(schema.type)){try{value[input.dataset.name]=JSON.parse(raw);}catch{throw new Error((names[input.dataset.name]||input.dataset.name)+'의 JSON 형식을 확인해 주세요.');}}
      else if(schema.type==='boolean')value[input.dataset.name]=raw==='true';
      else if(schema.type==='number'||schema.type==='integer'){const number=Number(raw);if(!Number.isFinite(number)||(schema.type==='integer'&&!Number.isSafeInteger(number)))throw new Error('유효한 숫자를 입력하세요. 큰 정수는 JSON에서 문자열로 입력하세요.');value[input.dataset.name]=number;}
      else value[input.dataset.name]=raw;
    }
    return value;
  }
  let mode='all';
  const runs=[];
  const examples={
    'DDK-004':{province:'서울특별시',district:'강남구'},
    'DDK-001':{date:'2026-12-11'}
  };
  $('filters').addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    mode=button.dataset.mode;
    for(const option of $('filters').children)option.setAttribute('aria-pressed',String(option===button));
    renderList();
  });
  $('reset').onclick=()=>{if(selected)select(selected);};
  $('example').onclick=()=>{
    for(const [key,value] of Object.entries(examples[selected.id])){
      const field=$('field-query-'+key);
      field.value=value;
      field.dispatchEvent(new Event('input',{bubbles:true}));
    }
  };
  function requestInput(){
    const body=selected.body?(lastEditor==='json'?JSON.parse($('body-json').value):collect('body')):undefined;
    return {
      operationId:selected.id,path:collect('path'),query:collect('query'),
      ...(body!==undefined?{body}:{}),confirmation:$('confirm-write').checked,
      ...(selected.mutation?{idempotencyKey:$('idempotency-key').value}:{}),
      ...($('if-match').value?{ifMatch:$('if-match').value}:{})
    };
  }
  function preview(){
    if(!$('preview').open || !selected)return;
    try{
      const input=requestInput();
      const path=selected.path.replace(/\{([^}]+)\}/g,(original,name)=>encodeURIComponent(input.path[name]||'')||original);
      const query=new URLSearchParams(input.query).toString();
      const lines=[selected.method+' '+path+(query?'?'+query:'')];
      if(selected.mutation)lines.push('Idempotency-Key: '+input.idempotencyKey);
      if(input.ifMatch)lines.push('If-Match: '+input.ifMatch);
      if(input.body!==undefined)lines.push('',JSON.stringify(input.body,null,2));
      $('request-json').textContent=lines.join('\n');
    }catch(error){$('request-json').textContent=error instanceof SyntaxError?'JSON 형식을 확인하세요.':error.message;}
  }
  $('preview').ontoggle=preview;
  $('request-form').addEventListener('input',event=>{
    if(event.target!==$('confirm-write'))$('confirm-write').checked=false;
    preview();
  });
  function restore(input,item){
    if(busy)return;
    $('search').value='';
    $('filters').firstElementChild.click();
    select(item);
    $('api-list').querySelector('.active')?.scrollIntoView({block:'nearest'});
    for(const field of document.querySelectorAll('[data-location]')){
      const value=input[field.dataset.location]?.[field.dataset.name];
      field.value=value==null?'':typeof value==='object'?JSON.stringify(value,null,2):String(value);
    }
    if(input.body!==undefined){
      $('advanced').open=true;
      $('body-json').value=JSON.stringify(input.body,null,2);
      $('body-json').dispatchEvent(new Event('input'));
    }
    if(input.idempotencyKey)$('idempotency-key').value=input.idempotencyKey;
    $('if-match').value=input.ifMatch||'';
    $('preview').open=true;
    preview();
    $('history-dialog').close();
  }
  function renderRuns(){
    $('history-count').textContent=runs.length;
    $('runs').replaceChildren();
    $('clear').disabled=!runs.length;
    if(!runs.length)$('runs').append(el('p','아직 실행 기록이 없습니다.'));
    for(const run of runs){
      const button=el('button');
      button.append(el('span',run.item.method,'method-mini'+(run.item.mutation?' write':'')),
        el('strong',run.item.title),el('small',run.status+' · '+run.time));
      button.onclick=()=>restore(run.input,run.item);
      $('runs').append(button);
    }
  }
  $('history-open').onclick=()=>{renderRuns();$('history-dialog').showModal();};
  $('close').onclick=()=>$('history-dialog').close();
  $('clear').onclick=()=>{runs.length=0;renderRuns();};
  function renderList() {
    const query=$('search').value.toLowerCase().trim(), list=$('api-list');list.replaceChildren();
    const groups=new Map();
    for(const item of catalog.filter(x=>(mode==='all'||x.mutation===(mode==='write'))&&(x.title+' '+x.path+' '+x.id).toLowerCase().includes(query))){if(!groups.has(item.domain))groups.set(item.domain,[]);groups.get(item.domain).push(item);}
    if(!groups.size){list.append(el('p','검색 결과가 없습니다.','muted'));return;}
    for(const [domain,entries] of groups){list.append(el('div',domain,'api-group'));for(const item of entries){const button=el('button',undefined,'api-item'+(selected?.id===item.id?' active':''));button.type='button';button.title=item.title;button.append(el('span',item.method,'method-mini'+(item.mutation?' write':'')),el('span',item.title));button.setAttribute('aria-pressed',String(selected?.id===item.id));button.addEventListener('click',()=>select(item));list.append(button);}}
  }
  function select(item) {
    if(busy)return;
    $('response-empty').hidden=false;$('response-result').hidden=true;$('response-status').textContent='대기 중';$('response-status').className='response-chip';$('response-duration').textContent='— ms';$('copy-response').disabled=true;responseText='';
    if(downloadUrl){URL.revokeObjectURL(downloadUrl);downloadUrl=undefined;}
    if(helpDialog.open)helpDialog.close();validationFields=[];
    selected=item;
    $('advanced').hidden=!item.body&&!item.mutation&&!item.parameters.some(p=>p.in==='header'&&p.name.toLowerCase()==='if-match');
    $('example').hidden=!examples[item.id];
    $('preview').open=false;
    $('request-json').textContent='';
    $('response-json').textContent='';
    $('response-summary').replaceChildren();
    $('copy-response').textContent='복사';
    lastEditor='form';renderList();

    registerInlineHelp($('search'),$('search').parentElement,{title:'검색어',location:'화면 · API 목록 검색',schema:{type:'string'},required:false,notes:['API 이름·ID·경로를 검색합니다. 비워 두면 전체 목록을 표시합니다.','이 검색어는 업무 API에 전송하지 않습니다.']});$('form-error').hidden=true;
    $('method').textContent=item.method;$('method').className='method'+(item.mutation?' write':' get');
    $('operation-id').textContent=item.id;$('operation-title').textContent=item.title;$('operation-path').textContent=item.path;
    $('effect').textContent=item.mutation?'실제 데이터 변경':'조회 · 미리보기';$('effect').className='effect'+(item.mutation?' write':'');
    $('operation-help').textContent=item.mutation?'저장·수정·삭제가 실제 연결된 데이터베이스에 반영됩니다. 아래 값을 검토한 뒤 실행하세요.':'요청 조건을 입력하면 서버가 DB를 조회하거나 결과를 계산합니다.';
    const params=$('parameter-fields');params.replaceChildren();const grid=el('div',undefined,'field-grid');
    const parameters=item.parameters.filter(p=>['query','path'].includes(p.in));
    for(const match of item.path.matchAll(/\{([^}]+)\}/g))if(!parameters.some(p=>p.in==='path'&&p.name===match[1]))parameters.push({name:match[1],in:'path',required:true,schema:{type:'string'}});
    for(const param of parameters)grid.append(control(param.name,param.schema,param.required||param.in==='path',param.in));
    if(parameters.length){params.append(el('p','조회 조건 · 주소 값','field-title'),grid);}else if(!item.body&&!item.mutation)$('operation-help').textContent='입력값 없이 바로 실행할 수 있습니다.';
    const body=$('body-fields');body.replaceChildren();const schema=resolve(item.body);
    if(item.body&&schema.properties){body.append(el('p','입력 데이터','field-title'));const fields=el('div',undefined,'field-grid');for(const [name,property]of Object.entries(schema.properties))fields.append(control(name,property,(schema.required||[]).includes(name),'body'));body.append(fields);}
    $('body-json').disabled=!item.body;$('body-json').value=item.body?JSON.stringify(collect('body'),null,2):'';
    $('body-json').required=false;$('body-json').closest('details').open=!!(item.body&&!schema.properties);
    $('write-headers').hidden=!item.mutation;
    $('version-header').hidden=!item.parameters.some(p=>p.in==='header'&&p.name.toLowerCase()==='if-match');
    $('if-match').value='';$('if-match').required=false;$('idempotency-key').value=crypto.randomUUID();
    $('write-confirm').hidden=!item.mutation;$('confirm-write').checked=false;$('execute').disabled=false;
    registerHelp($('body-json'),{title:'요청 본문 JSON',location:'body · JSON 전체',schema:item.body||false,required:!!item.body,notes:item.body?['유효한 JSON으로 입력합니다. API는 허용하지 않은 필드를 거부합니다.','화면 중계 요청 전체의 JSON 전송 한도: 3MiB. 큰 정수·금액은 문자열로 입력하세요.','서버 JSON 입력 검사: 최대 중첩 깊이 32, 검사 노드 최대 20,000개.']:['이 API에는 JSON 본문이 없으며 이 칸의 내용은 전송하지 않습니다.']});
    if(item.mutation)registerHelp($('idempotency-key'),{title:'중복 방지 키',location:'header · Idempotency-Key',schema:{type:'string',minLength:1,maxLength:128,pattern:'^[\\x21-\\x7e]{1,128}$'},required:true,notes:['공백 없는 ASCII 문자만 사용합니다.','같은 요청 재시도는 같은 키·본문을 사용합니다. 다른 본문에 같은 키를 사용하면 409입니다.']});
    if(!$('version-header').hidden)registerHelp($('if-match'),{title:'데이터 버전',location:'header · If-Match',schema:{type:'string',minLength:1,maxLength:256},required:item.parameters.some(p=>p.in==='header'&&p.name.toLowerCase()==='if-match'&&p.required),notes:['상세 조회 응답의 version 값을 그대로 입력합니다. 원본이 변경되었으면 409입니다.']});
    if(item.mutation)registerInlineHelp($('confirm-write'),$('write-confirm'),{title:'실제 데이터 변경 확인',location:'화면 · confirmation',schema:{type:'boolean',const:true},required:true,notes:['확인란을 직접 선택해야 저장·수정·삭제 요청이 실행됩니다.']});
    if(location.hash!=='#'+item.id)history.replaceState(null,'','#'+item.id);
  }
  async function api(url,options={}) {
    const response=await fetch('/console/api/'+url,{credentials:'same-origin',...options,headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,...options.headers}});
    if(response.status===401){location.assign('/console/login');throw new Error('로그인이 만료되었습니다.');}
    let body;try{body=await response.json();}catch{throw new Error('서버 응답을 확인할 수 없습니다.');}
    if(!response.ok)throw new Error(body.error?.message||'요청을 완료하지 못했습니다.');return body;
  }
  async function status() {
    $('refresh-status').disabled=true;
    try{const result=await api('status');for(const [key,id]of [['live','live'],['ready','ready']]){const good=result[key]===200;$(id+'-status').textContent=good?'정상 연결':id==='ready'?'준비되지 않음':'연결 확인 필요';$(id+'-dot').className='status-dot '+(good?'good':'bad');}}
    catch(error){$('live-status').textContent='확인 실패';$('ready-status').textContent='확인 실패';$('refresh-status').title=error.message;}
    finally{$('refresh-status').disabled=false;}
  }
  function showResponse(result) {
    $('response-empty').hidden=true;$('response-result').hidden=false;const good=result.status>=200&&result.status<300;
    $('response-status').textContent=String(result.status)+(good?' 성공':' 확인 필요');$('response-status').className='response-chip '+(good?'good':'bad');$('response-duration').textContent=result.durationMs+' ms';
    const messages={400:'입력값을 확인해 주세요. 필수 항목과 JSON 형식이 올바른지 확인하세요.',403:'현재 사용자 정보로 이 데이터를 처리할 수 없습니다.',404:'해당 데이터를 찾을 수 없습니다. ID나 조회 조건을 확인하세요.',409:'데이터 버전 또는 중복 요청 키가 충돌했습니다. 최신 값을 조회하거나 새로운 요청의 키를 만들어 주세요.',422:'업무 처리 조건을 충족하지 못했습니다. 입력값과 데이터 상태를 확인하세요.',503:'서버가 아직 준비되지 않았습니다. DB·스키마 연결 또는 이 기능의 필수 설정을 확인하세요.'};
    $('response-message').textContent=good?'요청을 정상적으로 처리했습니다.':messages[result.status]||'요청을 처리하지 못했습니다. 아래 응답을 확인하세요.';$('response-message').className='result-message'+(good?'':' bad');
    $('response-summary').replaceChildren();for(const [name,value]of [['요청 ID',result.requestId||'—'],['응답 형식',result.contentType],['데이터',result.file?'다운로드 파일':Array.isArray(result.body?.data)?result.body.data.length+'개 항목':result.body?.data?.rows?result.body.data.rows.length+'개 항목 / 전체 '+result.body.data.total:'JSON 응답']])$('response-summary').append(el('dt',name),el('dd',value));
    if(downloadUrl){URL.revokeObjectURL(downloadUrl);downloadUrl=undefined;}$('download-response').hidden=true;
    if(result.file){const binary=atob(result.file.base64);const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));downloadUrl=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));$('download-response').href=downloadUrl;$('download-response').download=result.file.name;$('download-response').hidden=false;responseText=JSON.stringify({status:result.status,fileName:result.file.name,size:bytes.length},null,2);}
    else responseText=JSON.stringify(result.body,null,2);
    $('response-json').textContent=responseText;$('copy-response').disabled=false;
  }
  $('search').addEventListener('input',renderList);$('refresh-status').addEventListener('click',status);
  $('body-json').addEventListener('input',()=>{lastEditor='json';$('confirm-write').checked=false;for(const input of document.querySelectorAll('[data-location="body"]'))input.required=false;});
  $('new-key').addEventListener('click',()=>{$('idempotency-key').value=crypto.randomUUID();preview();$('confirm-write').checked=false;});
  $('copy-response').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(responseText);$('copy-response').textContent='복사 완료';}catch{$('copy-response').textContent='선택해서 복사하세요';}});
  $('request-form').addEventListener('submit',async event=>{
    event.preventDefault();if(!selected||busy)return;$('form-error').hidden=true;
    try{
      const input=requestInput();
      if(selected.mutation&&!$('confirm-write').checked)throw new Error('실제 데이터 변경 확인란을 선택해 주세요.');
      busy=true;
      $('execute').disabled=true;
      $('execute').textContent='요청 중…';
      $('response-result').hidden=true;
      $('response-empty').hidden=true;
      $('copy-response').disabled=true;
      $('copy-response').textContent='복사';
      $('response-duration').textContent='— ms';
      $('response-status').className='response-chip';
      $('response-status').textContent='요청 중';
      const result=await api('execute',{method:'POST',body:JSON.stringify(input)});
      runs.unshift({item:selected,input,status:result.status,time:new Date().toLocaleTimeString('ko-KR')});
      runs.length=Math.min(10,runs.length);
      renderRuns();
      showResponse(result);
    }catch(error){if(busy){$('response-status').textContent='전송 실패';$('response-empty').hidden=false;}$('form-error').textContent=error instanceof SyntaxError?'요청 본문의 JSON 형식을 확인해 주세요.':error.message;$('form-error').hidden=false;}
    finally{if(busy)$('confirm-write').checked=false;busy=false;$('execute').disabled=false;$('execute').replaceChildren(document.createTextNode('요청 보내기 '),el('span','↗'));}
  });
  (async()=>{try{const result=await api('catalog');catalog=result.entries;schemas=result.schemas;$('api-count').textContent=catalog.length;select(catalog.find(x=>x.id===location.hash.slice(1))||catalog.find(x=>x.id==='DDK-004')||catalog[0]);await status();}catch(error){$('api-list').replaceChildren(el('p',error.message,'notice error'));}})();
})();
