import { expect } from './input.js';

// All identifiers are fixed here. Convert MySQL DECIMAL fields to the numeric web representation.
export const statements =
  (connection) =>
  async (sql, ...values) =>
    (await connection.execute(sql, values))[0];
async function one(run, sql, ...params) {
  const [row] = await run(sql, ...params);
  expect(row);
  return row;
}
function numeric(row) {
  const result = { ...row };
  for (const field of [
    'quantity',
    'price',
    'price_per_base_unit',
    'to_base_unit',
    'input_qty',
    'normalized_qty',
    'yield_qty'
  ]) {
    if (field in result) result[field] = Number(result[field]);
  }
  return result;
}
const ingredientSelect = 'SELECT id,name,base_unit,unit_type FROM ingredient';
const conversionSelect = 'SELECT id,ingredient_id,unit_name,to_base_unit FROM ingredient_unit_conversion';
const priceSelect =
  "SELECT id,ingredient_id,price,quantity,unit,price_per_base_unit,DATE_FORMAT(valid_from,'%Y-%m-%d') valid_from FROM ingredient_price";
const lineSelect = 'SELECT id,recipe_id,ingredient_id,input_qty,input_unit,normalized_qty FROM recipe_item';
const recipeSelect = 'SELECT id,dandorak_item_id,yield_qty FROM recipe';
const ingredient = (run, id) => one(run, ingredientSelect + ' WHERE id=? FOR UPDATE', id);

async function recipe(run, header) {
  const items = await run(
    `SELECT ri.id,ri.ingredient_id,i.name ingredient_name,ri.input_qty,ri.input_unit,ri.normalized_qty
 FROM recipe_item ri JOIN ingredient i ON i.id=ri.ingredient_id WHERE ri.recipe_id=? ORDER BY ri.id`,
    header.id
  );
  return { ...numeric(header), items: items.map(numeric) };
}
// Rank only prices of ingredients in this recipe. Ties go to the latest row ID.
export const costSql = `WITH needed AS (
 SELECT DISTINCT ingredient_id FROM recipe_item WHERE recipe_id=?
), ranked AS (
 SELECT p.ingredient_id,p.price_per_base_unit,
 ROW_NUMBER() OVER (PARTITION BY p.ingredient_id ORDER BY p.valid_from DESC,p.id DESC) AS position_no
 FROM ingredient_price p JOIN needed n ON n.ingredient_id=p.ingredient_id
)
SELECT ri.ingredient_id,i.name ingredient_name,ri.normalized_qty,p.price_per_base_unit
FROM recipe_item ri JOIN ingredient i ON i.id=ri.ingredient_id
LEFT JOIN ranked p ON p.ingredient_id=ri.ingredient_id AND p.position_no=1
WHERE ri.recipe_id=? ORDER BY ri.id`;
async function cost(run, id) {
  const header = await one(run, recipeSelect + ' WHERE id=?', id);
  expect(Number(header.yield_qty) > 0, 'INVALID_YIELD_QTY', 422);
  const rows = await run(costSql, id, id);
  const breakdown = rows.map(({ ingredient_id, ingredient_name, normalized_qty, price_per_base_unit }) => {
    expect(price_per_base_unit != null && Number(price_per_base_unit) >= 0, 'PRICE_NOT_FOUND', 422, {
      ingredient_id,
      ingredient_name
    });
    return { ingredient_id, ingredient_name, cost: Number(normalized_qty) * Number(price_per_base_unit) };
  });
  const total = breakdown.reduce((sum, r) => sum + r.cost, 0);
  return { total_cost_per_recipe: total, cost_per_serving: total / Number(header.yield_qty), breakdown };
}
async function factor(run, id, unit) {
  const row = await ingredient(run, id);
  if (row.base_unit === unit) return 1;
  const [conversion] = await run(
    'SELECT to_base_unit FROM ingredient_unit_conversion WHERE ingredient_id=? AND unit_name=? FOR UPDATE',
    id,
    unit
  );
  expect(Number(conversion?.to_base_unit) > 0, 'CONVERSION_NOT_FOUND', 422);
  return Number(conversion.to_base_unit);
}
async function conversion(run, p) {
  const prior = p.id ? await one(run, conversionSelect + ' WHERE id=? FOR UPDATE', p.id) : {};
  const value = { ...prior, ...p };
  await ingredient(run, value.ingredient_id);
  const duplicates = await run(
    'SELECT id FROM ingredient_unit_conversion WHERE ingredient_id=? AND unit_name=? AND id<>? FOR UPDATE',
    value.ingredient_id,
    value.unit_name,
    p.id ?? 0
  );
  expect(!duplicates.length, 'UNIT_NAME_DUPLICATE', 409);
  let id = p.id;
  if (id)
    await run(
      'UPDATE ingredient_unit_conversion SET unit_name=?,to_base_unit=? WHERE id=?',
      value.unit_name,
      value.to_base_unit,
      id
    );
  else
    id = (
      await run(
        'INSERT INTO ingredient_unit_conversion(ingredient_id,unit_name,to_base_unit) VALUES(?,?,?)',
        value.ingredient_id,
        value.unit_name,
        value.to_base_unit
      )
    ).insertId;
  const saved = numeric(await one(run, conversionSelect + ' WHERE id=?', id));
  expect(saved.to_base_unit > 0, 'TO_BASE_UNIT_INVALID', 422);
  return saved;
}
async function line(run, p) {
  const prior = p.recipeId ? {} : await one(run, lineSelect + ' WHERE id=? FOR UPDATE', p.id);
  const value = { ...prior, ...p };
  await one(run, 'SELECT id FROM recipe WHERE id=? FOR UPDATE', p.recipeId ?? prior.recipe_id);
  const qty = value.input_qty * (await factor(run, value.ingredient_id, value.input_unit));
  const args = [value.ingredient_id, value.input_qty, value.input_unit, qty];
  let id = p.id;
  if (p.recipeId)
    id = (
      await run(
        'INSERT INTO recipe_item(ingredient_id,input_qty,input_unit,normalized_qty,recipe_id) VALUES(?,?,?,?,?)',
        ...args,
        p.recipeId
      )
    ).insertId;
  else
    await run(
      'UPDATE recipe_item SET ingredient_id=?,input_qty=?,input_unit=?,normalized_qty=? WHERE id=?',
      ...args,
      id
    );
  const saved = numeric(await one(run, lineSelect + ' WHERE id=?', id));
  expect(saved.normalized_qty > 0 && saved.input_qty > 0, 'INPUT_QTY_INVALID', 422);
  return saved;
}
async function remove(run, sql, id) {
  expect((await run(sql, id)).affectedRows === 1);
  return { deleted: true };
}
export async function stock(run, op, p) {
  switch (op) {
    case 'W036':
      return (await run(conversionSelect + ' WHERE ingredient_id=? ORDER BY id', p.ingredient_id)).map(
        numeric
      );
    case 'W037':
    case 'W038':
      return conversion(run, p);
    case 'W039':
      return remove(run, 'DELETE FROM ingredient_unit_conversion WHERE id=?', p.id);
    case 'W040':
      return run(ingredientSelect + ' WHERE LOCATE(?,name)>0 ORDER BY id', p.keyword ?? '');
    case 'W041': {
      const { insertId } = await run(
        'INSERT INTO ingredient(name,base_unit,unit_type) VALUES(?,?,?)',
        p.name,
        p.base_unit,
        p.unit_type
      );
      return ingredient(run, insertId);
    }
    case 'W042':
    case 'W043': {
      const old = await ingredient(run, p.id);
      if (
        op === 'W043' ||
        (p.base_unit !== undefined && old.base_unit !== p.base_unit) ||
        (p.unit_type !== undefined && old.unit_type !== p.unit_type)
      ) {
        const [refs] = await run(
          `SELECT EXISTS(SELECT 1 FROM recipe_item WHERE ingredient_id=?) OR EXISTS(SELECT 1 FROM ingredient_price WHERE ingredient_id=?) OR EXISTS(SELECT 1 FROM ingredient_unit_conversion WHERE ingredient_id=?) used_flag`,
          p.id,
          p.id,
          p.id
        );
        expect(!refs.used_flag, 'INGREDIENT_IN_USE', 409);
      }
      if (op === 'W043') return remove(run, 'DELETE FROM ingredient WHERE id=?', p.id);
      const next = { ...old, ...p };
      await run(
        'UPDATE ingredient SET name=?,base_unit=?,unit_type=? WHERE id=?',
        next.name,
        next.base_unit,
        next.unit_type,
        p.id
      );
      return ingredient(run, p.id);
    }
    case 'W044':
      return (
        await run(
          priceSelect +
            ' WHERE ingredient_id=? AND valid_from BETWEEN ? AND ? ORDER BY valid_from DESC,id DESC',
          p.id,
          p.startDate ?? '1000-01-01',
          p.endDate ?? '9999-12-31'
        )
      ).map(numeric);
    case 'W045': {
      const price = p.price / (p.quantity * (await factor(run, p.id, p.unit)));
      const { insertId } = await run(
        'INSERT INTO ingredient_price(ingredient_id,price,quantity,unit,price_per_base_unit,valid_from) VALUES(?,?,?,?,?,CURDATE())',
        p.id,
        p.price,
        p.quantity,
        p.unit,
        price
      );
      const saved = numeric(await one(run, priceSelect + ' WHERE id=?', insertId));
      expect(
        saved.price === p.price && saved.quantity === p.quantity && saved.price_per_base_unit > 0,
        'PRICE_INVALID',
        422
      );
      return saved;
    }
    case 'W046':
      return recipe(
        run,
        await one(run, recipeSelect + ' WHERE dandorak_item_id=? ORDER BY id LIMIT 1', p.dandorak_item_id)
      );
    case 'W047':
    case 'W048': {
      let id = p.id;
      if (id) {
        await one(run, recipeSelect + ' WHERE id=? FOR UPDATE', id);
        await run('UPDATE recipe SET yield_qty=? WHERE id=?', p.yield_qty, id);
      } else {
        await one(run, 'SELECT id FROM dandorak_item WHERE id=? FOR UPDATE', p.dandorak_item_id);
        expect(
          !(await run(recipeSelect + ' WHERE dandorak_item_id=? FOR UPDATE', p.dandorak_item_id)).length,
          'RECIPE_ALREADY_EXISTS',
          409
        );
        id = (
          await run(
            'INSERT INTO recipe(dandorak_item_id,yield_qty) VALUES(?,?)',
            p.dandorak_item_id,
            p.yield_qty
          )
        ).insertId;
      }
      const header = await one(run, recipeSelect + ' WHERE id=?', id);
      expect(Number(header.yield_qty) > 0, 'INVALID_YIELD_QTY', 422);
      return recipe(run, header);
    }
    case 'W049':
      return line(run, { ...p, recipeId: p.id });
    case 'W050':
      return line(run, p);
    case 'W051':
      return remove(run, 'DELETE FROM recipe_item WHERE id=?', p.id);
    case 'W052':
      return cost(run, p.id);
    default:
      throw Error('Unknown stock operation');
  }
}
