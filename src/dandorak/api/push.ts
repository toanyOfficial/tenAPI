import { createHash } from 'node:crypto';
import { Body, ConflictException, Controller, Injectable, Patch, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequestWithId } from '../../common/http';
import { Contract } from './contract';
import { BusinessCommands } from './commands';
import { BusinessRepository, project } from './repository';
import { actor, match, owner, parse, version, z } from './validation';
import { mutationSchema } from './views';
const subscription = z
  .object({
    deviceFingerprint: z.string().min(1).max(255),
    fcmToken: z.string().min(1).max(8192),
    browser: z.string().max(100).optional(),
    platform: z.string().max(100).optional(),
    locale: z.string().max(20).optional(),
  })
  .strict();
const status = z
  .object({ deviceFingerprint: z.string().min(1).max(255), fcmToken: z.string().min(1).max(8192) })
  .strict();
const response = z
  .object({
    registered: z.boolean(),
    enabled: z.boolean(),
    id: z.string().nullable(),
    version: z.string().nullable(),
  })
  .strict();
@Injectable()
export class PushService {
  constructor(
    private readonly repo: BusinessRepository,
    private readonly commands: BusinessCommands
  ) {}
  async status(r: RequestWithId, b: z.infer<typeof status>) {
    const a = actor(r);
    const row = (
      await this.repo.rows(
        'SELECT * FROM push_subscriptions WHERE device_fingerprint=? ORDER BY id',
        [b.deviceFingerprint]
      )
    )[0];
    if (!row) return { registered: false, enabled: false, id: null, version: null };
    if (row.user_key !== a.user.phone)
      throw new (await import('@nestjs/common')).ForbiddenException();
    return {
      registered: true,
      enabled: Number(row.enabled_yn) === 1,
      id: String(row.id),
      version: version(row),
    };
  }
  async save(r: RequestWithId, b: z.infer<typeof subscription>) {
    const a = actor(r);
    if (!a.user.phone) throw new (await import('@nestjs/common')).BadRequestException();
    return this.commands.execute(
      r,
      'DDK-094',
      'devices/' + b.deviceFingerprint,
      b,
      async () => {
        actor(r);
      },
      async (tx) => {
        await tx.sql.advisoryLock(
          'ta:device:' + createHash('sha256').update(b.deviceFingerprint).digest('hex').slice(0, 48)
        );
        // Serialize a user's device registrations using the existing unique mutation table, then lock matching device rows.
        // Cross-device ownership never comes from an admin flag in the body.
        const rows = await this.repo.rows(
          'SELECT * FROM push_subscriptions WHERE device_fingerprint=? ORDER BY id FOR UPDATE',
          [b.deviceFingerprint],
          tx.sql
        );
        if (rows.length > 1) throw new ConflictException();
        const previous = rows[0];
        let key: string;
        const fields = {
          user_key: a.user.phone!,
          last_user_type: a.user.role === 'ADMIN' ? 'ADMIN' : 'CUSTOMER',
          admin_device_yn: a.user.role === 'ADMIN' ? 1 : 0,
          fcm_token: b.fcmToken,
          browser: b.browser ?? null,
          platform: b.platform ?? null,
          locale: b.locale ?? null,
          enabled_yn: 1,
        };
        if (previous) {
          if (previous.user_key !== a.user.phone)
            throw new (await import('@nestjs/common')).ForbiddenException();
          match(r, previous);
          key = String(previous.id);
          await this.repo.update('push_subscriptions', 'id', key, fields, tx.sql);
        } else
          key = await this.repo.insert(
            'push_subscriptions',
            { ...fields, device_fingerprint: b.deviceFingerprint },
            tx.sql
          );
        await this.repo.rows(
          'UPDATE push_subscriptions SET last_seen_at=CURRENT_TIMESTAMP WHERE id=?',
          [key],
          tx.sql
        );
        return {
          registered: true,
          enabled: true,
          id: key,
          version: version(
            await this.repo.one('SELECT * FROM push_subscriptions WHERE id=?', [key], tx.sql)
          ),
        };
      }
    );
  }
}
@ApiTags('dandorak-push-data')
@Controller('dandorak/push')
export class PushController {
  constructor(private readonly service: PushService) {}
  @Patch('subscription')
  @Contract('DDK-093', { body: status, response })
  status(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.status(r, parse(status, b));
  }
  @Post('subscription')
  @Contract('DDK-094', { body: subscription, mutation: true, response: mutationSchema(response) })
  save(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.save(r, parse(subscription, b));
  }
}
