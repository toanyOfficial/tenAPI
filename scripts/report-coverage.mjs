import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const catalog = JSON.parse(await readFile('src/dandorak/spec/catalog.json', 'utf8'));
const report = JSON.parse(await readFile('.test-results/v2-coverage.json', 'utf8'));
const files = [];
async function walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const path = dir + '/' + e.name;
    if (e.isDirectory()) await walk(path);
    else files.push(path);
  }
}
await walk('src');
const hash = createHash('sha256');
for (const p of files.sort()) {
  hash.update(p);
  hash.update(await readFile(p));
}
if (report.specSha256 !== catalog.sha256 || report.sourceDigest !== hash.digest('hex'))
  throw new Error('Run test:mysql against the current sources before generating coverage');
const tables = new Set(
  JSON.parse(await readFile('src/database/entities/schema.json', 'utf8')).map((t) => t.tableName)
);
for (const entry of [...catalog.apis, ...catalog.jobs])
  for (const token of entry.tableDependencies.match(/\b[a-z][a-z0-9_]+_[a-z0-9_]+\b/g) ?? [])
    if (token !== 'information_schema' && !tables.has(token))
      throw new Error('Unknown table dependency: ' + entry.id);
const seen = new Set(report.completedIds),
  apis = catalog.apis.filter((a) => seen.has(a.id)).length,
  jobs = catalog.jobs.filter((a) => seen.has(a.id)).length;
let text = `# v2 구현·검증 추적표\n\n기준: localhost 전용 사용자 정책 + DANDORAK_API_DEVELOPMENT_SPEC_v2.xlsx (SHA-256 ${catalog.sha256}).\n\nHTTP 대상 ${catalog.apis.length}개 / 실제 DB HTTP 검증 ${apis}개 / 미구현 ${catalog.apis.length - apis}개. 내부 작업 ${catalog.jobs.length}개 중 ${jobs}개 검증. JOB-007은 claim/ack 두 전송 경로를 사용합니다. 식재료·레시피 17개는 대상에서 제외했습니다.\n\n기록 시각(UTC): ${report.testedAt}. 소스 해시: ${report.sourceDigest}. 운영 출시/실제 로그인 연계 완료를 의미하지 않습니다. 정상 응답의 이름만 등록한 항목을 집계하지 않고, 격리 MySQL·합성 데이터·localhost 내부 호출 메타데이터를 사용하는 test/mysql/v2.test.ts의 성공 호출과 응답 검증을 기준으로 작성했습니다. 전체 시나리오가 실패하면 이 보고서의 근거 파일을 생성하지 않습니다.\n\n| ID | 경로 | 업무 | 상태 | 명세 DB 의존성 |\n|---|---|---|---|---|\n`;
for (const a of catalog.apis)
  text += `| ${a.id} | \`${a.method} ${a.path}\` | ${a.name.replaceAll('|', '/')} | ${seen.has(a.id) ? '구현·실제 DB HTTP 검증' : '미구현: 검증 근거 없음'} | ${a.tableDependencies.replaceAll('\n', '; ').replaceAll('|', '/')} |\n`;
text +=
  '\n경로 변수 id/orderId는 같은 자원 템플릿이며 실제 전송 필드는 OpenAPI를 따릅니다.\n\n| 내부 ID | 작업 | 상태 |\n|---|---|---|\n';
for (const j of catalog.jobs)
  text += `| ${j.id} | ${j.name} | ${seen.has(j.id) ? '구현·실제 DB HTTP 검증' : '미구현: 검증 근거 없음'} |\n`;
text +=
  '\n미구현 API 개별 사유: 없음. 남은 운영 연동 조건과 지원 형식·제한은 [계약](contracts.md), [검증](validation.md), [이전/rollback](operations.md)에 명시했습니다.\n';
await writeFile('docs/dandorak-coverage.md', text);
await writeFile(
  'docs/validation-result.json',
  JSON.stringify(
    {
      ...report,
      httpTarget: catalog.apis.length,
      httpVerified: apis,
      internalTarget: catalog.jobs.length,
      internalVerified: jobs,
      schemaMappingCount: tables.size,
      sourceTableDependenciesVerified: true,
    },
    null,
    2
  ) + '\n'
);
console.log(
  JSON.stringify({ http: apis, internal: jobs, unimplemented: catalog.apis.length - apis })
);
