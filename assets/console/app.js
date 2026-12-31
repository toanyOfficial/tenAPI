'use strict';

const $ = id => document.getElementById(id);
const endpoints = {
  menu: { title: '메뉴 조회', method: 'POST', path: '/v1/menu/query' },
  health: { title: 'DB 상태 확인', method: 'GET', path: '/health/db' }
};
const headers = { 'X-TenAPI-Console': '1' };
const runs = [];
let config;
let selected = 'menu';

function filters() {
  return {
    categories: $('categories').value.trim() ? $('categories').value.split(',').map(Number) : [],
    minPrice: $('minPrice').valueAsNumber,
    maxPrice: $('maxPrice').valueAsNumber,
    sort: $('sort').value
  };
}

function preview() {
  const { method, path } = endpoints[selected];
  let text = method + ' ' + path;
  $('maxPrice').setCustomValidity($('maxPrice').valueAsNumber < $('minPrice').valueAsNumber
    ? '최대 가격은 최소 가격 이상이어야 합니다.' : '');
  if (selected === 'menu' && config) {
    text += $('filters').querySelector(':invalid') ? '\n입력값을 확인하세요.'
      : '\n\n' + JSON.stringify({ ...filters(), imageIds: config.imageIds }, null, 2);
  }
  $('preview').textContent = text;
}

function select(id, values) {
  selected = id;
  const endpoint = endpoints[id];
  for (const key of Object.keys(endpoints)) {
    $(key).classList.toggle('active', key === id);
    $(key).setAttribute('aria-pressed', String(key === id));
  }
  $('title').textContent = endpoint.title;
  $('method').textContent = endpoint.method;
  $('path').textContent = endpoint.path;
  $('request').reset();
  const menu = id === 'menu';
  $('filters').disabled = $('filters').hidden = $('example').hidden = !menu;
  if (values) {
    for (const [key, value] of Object.entries(values)) $(key).value = String(value);
  }
  if (config) {
    $('help').textContent = !menu ? '입력값 없이 DB 연결 상태를 확인합니다.'
      : config.imageIds.length ? '서버에서 지정한 이미지 ID ' + config.imageIds.length + '개로 조회합니다.'
      : '서버에 이미지 ID가 설정되지 않아 메뉴 품목은 빈 배열로 반환됩니다.';
  }
  $('status').textContent = '대기 중';
  $('status').className = 'response-chip';
  $('duration').textContent = $('json').textContent = '';
  $('response-empty').hidden = false;
  $('response-result').hidden = $('copy').disabled = true;
  $('copy').textContent = '복사';
  preview();
}

function renderHistory() {
  $('history-count').textContent = runs.length;
  $('runs').replaceChildren();
  $('clear').disabled = !runs.length;
  if (!runs.length) $('runs').textContent = '실행 기록이 없습니다.';
  for (const run of runs) {
    const button = document.createElement('button');
    button.textContent = [endpoints[run.id].title, run.status, run.time].join(' · ');
    button.onclick = () => {
      select(run.id, run.values);
      $('history-dialog').close();
    };
    $('runs').append(button);
  }
}

$('request').oninput = preview;
$('menu').onclick = () => select('menu');
$('health').onclick = () => select('health');
$('reset').onclick = () => select(selected);
$('example').onclick = () => select('menu', { categories: [7], minPrice: 10000, maxPrice: 30000, sort: 'price_asc' });
$('history-open').onclick = () => { renderHistory(); $('history-dialog').showModal(); };
$('close').onclick = () => $('history-dialog').close();
$('clear').onclick = () => { runs.length = 0; renderHistory(); };
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('json').textContent);
    $('copy').textContent = '복사 완료';
  } catch {
    $('copy').textContent = '직접 복사하세요';
    window.getSelection().selectAllChildren($('json'));
  }
};

$('request').onsubmit = async event => {
  event.preventDefault();
  if (!config || $('execute').disabled) return;
  const { method, path } = endpoints[selected];
  const values = selected === 'menu' ? filters() : undefined;
  const controls = ['menu', 'health', 'example', 'reset', 'history-open', 'execute', 'filters'];
  for (const key of controls) $(key).disabled = true;
  $('status').textContent = '요청 중';
  $('status').className = 'response-chip';
  $('duration').textContent = '';
  $('response-empty').hidden = $('response-result').hidden = $('copy').disabled = true;
  $('copy').textContent = '복사';
  const started = performance.now();
  try {
    const response = await fetch('/console/api' + path, {
      method, headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(values)
    });
    const data = await response.json();
    if (response.status === 401 && data.code === 'LOGIN_REQUIRED') return location.replace('/console/login');
    $('json').textContent = JSON.stringify(data, null, 2);
    $('status').textContent = 'HTTP ' + response.status;
    $('status').classList.add(response.ok ? 'good' : 'bad');
    runs.unshift({ id: selected, values, status: response.status, time: new Date().toLocaleTimeString('ko-KR') });
    if (runs.length > 10) runs.pop();
    renderHistory();
  } catch {
    $('status').textContent = '전송 실패';
    $('status').classList.add('bad');
    $('json').textContent = '콘솔 서버와 연결할 수 없습니다.';
  } finally {
    $('duration').textContent = Math.round(performance.now() - started) + ' ms';
    $('response-result').hidden = $('copy').disabled = false;
    for (const key of controls) $(key).disabled = false;
    $('filters').disabled = selected !== 'menu';
  }
};

async function init() {
  try {
    const response = await fetch('/console/config', { headers });
    if (response.status === 401) return location.replace('/console/login');
    if (!response.ok) throw Error();
    config = await response.json();
    $('logout').hidden = !config.authenticated;
    $('host').textContent = config.authenticated ? '관리자' : '127.0.0.1:' + config.apiPort;
    select(selected);
    $('execute').disabled = false;
  } catch {
    $('help').textContent = '콘솔 설정을 읽지 못했습니다. 서버 상태를 확인하고 새로고침하세요.';
  }
}
init();

window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
