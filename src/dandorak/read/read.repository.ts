import { Injectable } from '@nestjs/common';
import { RowDataPacket } from 'mysql2';
import { MysqlDatabase } from '../../database/mysql';
interface DistrictRow extends RowDataPacket { district: string; delivery_fee: number; minimum_order_amount: number }
@Injectable()
export class DandorakReadRepository {
  constructor(private readonly db: MysqlDatabase) {}
  async districtPolicy(province: string, district: string): Promise<DistrictRow | undefined> {
    return this.db.session(async session => {
      const rows = await session.query<DistrictRow[]>(
        'SELECT district, delivery_fee, minimum_order_amount FROM district_master WHERE province = ? AND district = ? LIMIT 1',
        [province, district]);
      return rows[0];
    });
  }
}
