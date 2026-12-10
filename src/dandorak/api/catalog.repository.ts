import { ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { SqlSession } from '../../database/mysql';
import { BusinessRepository, Row } from './repository';
export function idSet(raw: unknown): Set<string> | null {
  if (raw === null || raw === undefined) return null;
  let data: unknown;
  try {
    data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    throw new ServiceUnavailableException();
  }
  if (
    !Array.isArray(data) ||
    data.some(
      (x) => !/^\d+$/.test(String(x)) || BigInt(String(x)) <= 0n || BigInt(String(x)) > 2147483647n
    )
  )
    throw new ServiceUnavailableException();
  return new Set(data.map(String));
}
export const phoneDigits = (value: unknown) => String(value ?? '').replace(/\D/g, '');
@Injectable()
export class CatalogRepository {
  constructor(private readonly repo: BusinessRepository) {}
  async client(phone: string, session?: SqlSession) {
    const rows = await this.repo.rows(
      "SELECT * FROM dandorak_client WHERE REGEXP_REPLACE(phone,'[^0-9]','')=? ORDER BY id" +
        (session ? ' FOR SHARE' : ''),
      [phoneDigits(phone)],
      session
    );
    if (rows.length > 1) throw new ConflictException();
    return rows[0];
  }
  async items(ids: readonly string[], session?: SqlSession) {
    if (!ids.length) return [];
    return this.repo.rows(
      'SELECT i.*,EXISTS(SELECT 1 FROM dandorak_item_position p WHERE p.item_id=i.id AND p.category_id=10) AS sideDish FROM dandorak_item i WHERE i.id IN (' +
        ids.map(() => '?').join(',') +
        ') ORDER BY i.id' +
        (session ? ' FOR SHARE' : ''),
      ids,
      session
    );
  }
  async layout(phone: string | undefined, session?: SqlSession) {
    const client = phone === undefined ? undefined : await this.client(phone, session);
    const categories = idSet(client?.category_set);
    const aliases = idSet(client?.item_set);
    let where = '';
    const args: string[] = [];
    if (client) {
      if (categories) {
        where = categories.size
          ? ' WHERE c.id IN (' + [...categories].map(() => '?').join(',') + ')'
          : ' WHERE 1=0';
        args.push(...categories);
      } else if (aliases?.size) {
        where = ' WHERE a.id IN (' + [...aliases].map(() => '?').join(',') + ')';
        args.push(...aliases);
      } else where = ' WHERE 1=0';
      if (aliases && categories) {
        where += aliases.size
          ? ' AND a.id IN (' + [...aliases].map(() => '?').join(',') + ')'
          : ' AND 1=0';
        args.push(...aliases);
      }
    }
    const rows = await this.repo.rows(
      'SELECT c.id AS categoryId,c.name AS categoryName,p.seq,p.id AS positionId,i.id AS itemId,i.name,i.long_name,i.main_dish,i.price,i.item_type,i.included_item_set' +
        (aliases ? ' ,a.name_item_client AS aliasName' : ' ,NULL AS aliasName') +
        ' FROM dandorak_category c JOIN dandorak_item_position p ON p.category_id=c.id JOIN dandorak_item i ON i.id=p.item_id' +
        (aliases ? ' JOIN dandorak_item_client a ON a.id_item_dandorak=i.id' : '') +
        where +
        ' ORDER BY c.id,p.seq,p.id,i.id',
      args,
      session
    );
    return rows;
  }
  async categories(phone: string) {
    const client = await this.client(phone);
    const categories = idSet(client?.category_set);
    if (client && !categories) {
      const rows = await this.layout(phone);
      return [
        ...new Map(
          rows.map((x) => [x.categoryId, { id: x.categoryId, name: x.categoryName } as Row])
        ).values(),
      ];
    }
    if (categories && !categories.size) return [];
    return this.repo.rows(
      'SELECT id,name FROM dandorak_category' +
        (categories ? ' WHERE id IN (' + [...categories].map(() => '?').join(',') + ')' : '') +
        ' ORDER BY id',
      categories ? [...categories] : []
    );
  }
  async included() {
    return this.repo.rows(
      'SELECT id,included_item_set FROM dandorak_item WHERE included_item_set IS NOT NULL ORDER BY id'
    );
  }
  async goods(session?: SqlSession) {
    return this.repo.rows(
      "SELECT id,name,long_name,main_dish,price,included_item_set,item_type FROM dandorak_item WHERE item_type='GOODS' ORDER BY id",
      [],
      session
    );
  }
  async checklist(ids: readonly number[], session?: SqlSession) {
    return ids.length
      ? this.repo.rows(
          'SELECT id,name FROM dandorak_checklist WHERE id IN (' +
            ids.map(() => '?').join(',') +
            ') ORDER BY id',
          ids,
          session
        )
      : [];
  }
  async district(province: string, district: string, session?: SqlSession) {
    return this.repo.one(
      'SELECT province,district,minimum_order_amount,delivery_fee FROM district_master WHERE province=? AND district=?',
      [province, district],
      session
    );
  }
}
