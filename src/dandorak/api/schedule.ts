import { Body, Controller, Get, Injectable, Patch, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequestWithId } from '../../common/http';
import { Contract } from './contract';
import { BusinessCommands } from './commands';
import { BusinessRepository, project } from './repository';
import { admin, date, id, match, parse, version, z } from './validation';
import { mutationSchema, viewSchema } from './views';
const query = z
  .object({ startDate: date, endDate: date })
  .strict()
  .refine(
    (v) =>
      v.endDate >= v.startDate && Date.parse(v.endDate) - Date.parse(v.startDate) <= 366 * 86400000
  );
const input = z.object({ employee_id: id, date, role: z.number().int().min(1).max(4) }).strict();
const employeeFields = ['id', 'name', 'role', 'break_days'] as const;
const scheduleFields = ['id', 'employee_id', 'date', 'role'] as const;
const response = z
  .object({
    employees: z.array(viewSchema('dandorak_employee', employeeFields)),
    schedules: z.array(
      viewSchema('dandorak_schedule', scheduleFields).extend({ version: z.string() })
    ),
  })
  .strict();
@Injectable()
export class ScheduleService {
  constructor(
    private readonly repo: BusinessRepository,
    private readonly commands: BusinessCommands
  ) {}
  async list(r: RequestWithId, q: z.infer<typeof query>) {
    admin(r);
    return {
      employees: (
        await this.repo.rows('SELECT id,name,role,break_days FROM dandorak_employee ORDER BY id')
      ).map((x) => project(x, employeeFields)),
      schedules: (
        await this.repo.rows(
          'SELECT * FROM dandorak_schedule WHERE date BETWEEN ? AND ? ORDER BY date,employee_id',
          [q.startDate, q.endDate]
        )
      ).map((x) => ({ ...project(x, scheduleFields), version: version(x) })),
    };
  }
  async save(r: RequestWithId, b: z.infer<typeof input>) {
    admin(r);
    return this.commands.execute(
      r,
      'DDK-114',
      'schedule/' + b.employee_id + '/' + b.date,
      b,
      async () => admin(r),
      async (tx) => {
        await this.repo.one(
          'SELECT id FROM dandorak_employee WHERE id=? FOR UPDATE',
          [b.employee_id],
          tx.sql
        );
        const rows = await this.repo.rows(
          'SELECT * FROM dandorak_schedule WHERE employee_id=? AND date=? FOR UPDATE',
          [b.employee_id, b.date],
          tx.sql
        );
        let key: string;
        if (rows[0]) {
          match(r, rows[0]);
          key = String(rows[0].id);
          await this.repo.update('dandorak_schedule', 'id', key, { role: b.role }, tx.sql);
        } else
          key = await this.repo.insert(
            'dandorak_schedule',
            { employee_id: b.employee_id, date: b.date, role: b.role },
            tx.sql
          );
        const after = await this.repo.one(
          'SELECT * FROM dandorak_schedule WHERE id=?',
          [key],
          tx.sql
        );
        return { id: key, version: version(after) };
      }
    );
  }
}
@ApiTags('dandorak-schedule')
@Controller('dandorak/schedule')
export class ScheduleController {
  constructor(private readonly service: ScheduleService) {}
  @Get()
  @Contract('DDK-113', { admin: true, query, response })
  list(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.list(r, parse(query, q));
  }
  @Patch()
  @Contract('DDK-114', {
    admin: true,
    body: input,
    mutation: true,
    response: mutationSchema(z.object({ id: z.string(), version: z.string() }).strict()),
  })
  save(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.save(r, parse(input, b));
  }
}
