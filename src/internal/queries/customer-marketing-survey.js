import { sql } from 'drizzle-orm';
import { db } from './context.js';

const toRows = (result) => {
  if (Array.isArray(result)) {
    const first = result[0];
    if (Array.isArray(first)) return first;
    return result;
  }
  const withRows = result;
  return Array.isArray(withRows.rows) ? withRows.rows : [];
};
async function fetchMarketingSurveyQuestions(type) {
  const result = await db.execute(sql`
    select
      q_id as qId,
      q_ctxt as qCtxt,
      a_id as aId,
      a_ctxt as aCtxt
    from marketing_master
    where type = ${type}
    order by id asc
  `);
  const questions = [];
  const questionById = new Map();
  for (const row of toRows(result)) {
    const qId = String(row.qId ?? '');
    const aId = String(row.aId ?? '');
    if (!qId || !aId) continue;
    let question = questionById.get(qId);
    if (!question) {
      question = { qId, qCtxt: String(row.qCtxt ?? ''), answers: [] };
      questionById.set(qId, question);
      questions.push(question);
    }
    question.answers.push({ aId, aCtxt: String(row.aCtxt ?? '') });
  }
  return questions;
}

export { fetchMarketingSurveyQuestions };
