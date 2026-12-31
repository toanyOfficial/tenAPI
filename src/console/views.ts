export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
function page(title: string, body: string, script = ''): string {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · tenAPI</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/console/assets/style.css"></head><body>${body}${script}</body></html>`;
}
const brand = `<a class="brand" href="/console"><svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#f35332"/><path d="M7 10l6 6-6 6m8 0h10" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>tenAPI</a>`;
const plane = `<svg class="plane" viewBox="0 0 220 134" fill="none" aria-hidden="true">
<path d="M9 102C57 137 100 87 71 84C41 81 74 146 127 77" stroke="#abaeba" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="4 6"/>
<path d="M77 51L186 16L156 108L121 78L106 95L105 68Z" fill="#ff6943" stroke="#c73d23" stroke-width="1.6" stroke-linejoin="round"/>
<path d="M105 68L186 16L116 74L106 95Z" fill="#ffccb9"/><path d="M106 95L116 74L122 79Z" fill="#a8321a"/><path d="M78 51L185 17L105 68Z" fill="#ff9473"/>
<path d="M60 33h12m-6-6v12m119 48h10m-5-5v10M31 65h6m-3-3v6" stroke="#ffa68e" stroke-width="2" stroke-linecap="round"/>
</svg>`;
export function loginPage(csrf: string, error: boolean): string {
  return page('로그인', `<main class="login"><section class="intro">${brand}<div>
    <small> DANDORAK &nbsp; / &nbsp; API CONSOLE </small>
    <h1>API 테스트 워크스페이스</h1><p>단도락 API를 선택하고 요청과 응답을 한눈에 확인하세요.</p>
    <div class="illustration">${plane}<div><b class="method">GET</b> /api/v1/dandorak/public/menu</div><pre><b>200 OK</b>\n\n{\n  "data": [ … ]\n}</pre></div>
  </div></section>
  <section class="login-card"><h2>콘솔 로그인</h2><p class="muted">관리자 계정으로 로그인해 주세요.</p>
  ${error ? '<p class="error" role="alert">아이디 또는 비밀번호를 다시 확인해 주세요.</p>' : ''}
  <form method="post" action="/console/login"><input type="hidden" name="csrf" value="${escapeHtml(csrf)}">
    <label for="admin-id">관리자 아이디</label><input id="admin-id" name="admin_id" autocomplete="username" maxlength="96" required autofocus placeholder="아이디를 입력하세요">
    <label for="admin-password">비밀번호</label><input id="admin-password" name="admin_password" type="password" autocomplete="current-password" maxlength="1024" required placeholder="비밀번호를 입력하세요">
    <button class="primary" type="submit">로그인 →</button>
  </form></section></main>`);
}
export function consolePage(csrf: string, adminId: string): string {
  return page('API 테스트', `<div class="workspace" data-csrf="${escapeHtml(csrf)}">
  <aside class="sidebar">${brand}
    <div class="search-wrap"><input type="search" id="search" aria-label="API 검색" placeholder="이름, ID, 경로 검색"></div>
    <div class="filters" id="filters"><button data-mode="all" aria-pressed="true">전체 <span id="api-count">—</span></button><button data-mode="read">조회</button><button data-mode="write">변경</button></div>
    <nav id="api-list" aria-label="API 목록">API 목록을 불러오는 중…</nav>
    <footer><span class="avatar">${escapeHtml(adminId.charAt(0).toUpperCase())}</span><strong>${escapeHtml(adminId)}</strong>
    <form method="post" action="/console/logout"><input type="hidden" name="csrf" value="${escapeHtml(csrf)}"><button class="logout">로그아웃</button></form></footer>
  </aside>
  <main><header><strong>API 테스트</strong><span class="muted">/</span> 단도락
    <button id="refresh-status" title="상태 새로고침"><i id="live-dot"></i>API <span id="live-status">확인 중</span><i id="ready-dot"></i>DB <span id="ready-status">확인 중</span> ↻</button>
    <button class="secondary" id="history-open">실행 기록 <span id="history-count">0</span></button>
  </header>
  <div class="content">
    <div class="heading"><span id="operation-id">—</span><span id="effect"></span></div>
    <h1 id="operation-title">API를 선택하세요</h1>
    <div class="endpoint"><span id="method" class="method">GET</span><code id="operation-path"></code><button id="execute" form="request-form" class="primary" type="submit" disabled>요청 보내기 <span>↗</span></button></div>
    <div class="panels">
    <section><div class="panel-title"><h2>요청</h2><button id="example" hidden>예시 입력</button><button id="reset">초기화</button></div>
    <form id="request-form">
      <p id="operation-help" class="muted"></p>
      <div id="parameter-fields"></div><div id="body-fields"></div>
      <details id="advanced"><summary>고급 설정 · JSON / 요청 헤더</summary><label for="body-json">요청 본문 JSON</label><textarea id="body-json" rows="7" spellcheck="false" placeholder="이 API에는 JSON 본문이 없습니다."></textarea><p class="field-help">일반 입력과 JSON 편집 중 마지막으로 바꾼 값이 사용됩니다.</p><div id="write-headers"><label for="idempotency-key">중복 방지 키</label><div class="input-action"><input id="idempotency-key" autocomplete="off"><button id="new-key" type="button" class="secondary">새 키</button></div><p class="field-help">같은 요청의 재시도에는 같은 키를 사용하세요.</p></div><div id="version-header"><label for="if-match">데이터 버전 (If-Match)</label><input id="if-match" placeholder="상세 조회 응답의 version 값"></div></details>
      <details id="preview"><summary>요청 미리보기</summary><pre id="request-json"></pre></details>
      <label id="write-confirm" class="confirm-box" hidden><input id="confirm-write" type="checkbox"><span>연결된 DB의 실제 데이터를 변경하는 요청임을 확인했습니다.</span></label>
      <div id="form-error" class="error" role="alert" hidden></div>
    </form></section>
    <section class="response"><div class="panel-title"><h2>응답</h2><span id="response-status" class="response-chip" role="status">대기 중</span><span id="response-duration" class="muted">— ms</span><button id="copy-response" disabled>복사</button></div>
    <div id="response-empty">${plane}<h3>요청을 보내보세요</h3><p class="muted">응답 상태와 결과가 여기에 표시됩니다.</p></div>
    <div id="response-result" hidden><div id="response-message" class="result-message"></div><dl id="response-summary"></dl><a id="download-response" class="secondary" hidden>응답 파일 다운로드</a><details open><summary>응답 데이터</summary><pre id="response-json" tabindex="0"></pre></details></div>
    </section></div>
  </div></main></div>
  <dialog id="history-dialog" aria-label="실행 기록"><div class="panel-title"><h2>실행 기록</h2><button id="clear">모두 지우기</button><button id="close">닫기</button></div>
  <p class="muted">현재 페이지에서 보낸 최근 10건입니다. 항목을 선택하면 전송 없이 요청을 불러옵니다.</p><div id="runs"></div></dialog>`,
  '<script src="/console/assets/validation-help.js" defer></script><script src="/console/assets/app.js" defer></script>');
}
