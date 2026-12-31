import { mkdirSync, writeFileSync } from 'node:fs';

export function decide(required, results) {
  if (!required.length || results.length !== required.length || new Set(required).size !== required.length)
    return false;
  return required.every((id) => results.filter((r) => r.id === id && r.status === 'PASS').length === 1);
}

export function writeReport(report) {
  const folder = 'verification/reports/' + report.run;
  mkdirSync(folder, { recursive: true });
  writeFileSync(folder + '/summary.json', JSON.stringify(report, null, 2) + '\n');
  const lines = [
    '# tenAPI ' + report.mode + ' — ' + report.status,
    '',
    'Candidate `' + report.candidateCommit + '`' + (report.dirty ? ' (working tree)' : ''),
    '',
    '| Suite | Status | Evidence |',
    '|---|---|---|',
    ...report.results.map(
      (r) =>
        '| ' +
        r.id +
        ' | ' +
        r.status +
        ' | ' +
        (r.reason ||
          (r.reference && r.candidate
            ? r.reference.cases +
              ' vs ' +
              r.candidate.cases +
              ' HTTP, Chromium, W125, ' +
              r.webRoutes +
              ' S1 routes, ' +
              r.s1_before +
              ' before and ' +
              r.s1_after +
              ' after, ' +
              r.s2Routes +
              ' S2 routes, ' +
              r.s3.routes +
              ' S3 routes, ' +
              r.s4.routes +
              ' S4 routes, ' +
              r.s5.routes +
              ' S5 routes, ' +
              r.s6.routes +
              ' S6 routes, W124, ' +
              r.s7.pythonCases +
              ' Python cases'
            : r.status === 'PASS'
              ? 'executed'
              : '—')) +
        ' |'
    ),
    '',
    'Migration and deployment approval remain separate.',
    ''
  ];
  writeFileSync(folder + '/summary.md', lines.join('\n'));
  console.log(lines.join('\n'), folder);
}
