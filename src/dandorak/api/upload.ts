import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Injectable,
  Post,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes } from '@nestjs/swagger';
import { ApiTags } from '@nestjs/swagger';
import ExcelJS from 'exceljs';
import { createHash } from 'node:crypto';
import { RequestWithId } from '../../common/http';
import { BusinessRepository } from './repository';
import { BusinessCommands } from './commands';
import { Contract } from './contract';
import { admin, date, parse, version, z } from './validation';
import { mutationSchema } from './views';
import { boundedWorkbook } from './workbook';
import { cardAliases, taxAliases, cashReceiptAliases } from './upload-aliases';
import schemas from '../../database/entities/schema.json';
const file = z
  .object({
    fileBase64: z
      .string()
      .min(1)
      .max(2796204)
      .regex(/^[A-Za-z0-9+/]*={0,2}$/),
  })
  .strict();
const write = file.extend({
  selectedExternalIds: z.array(z.string().max(100)).min(1).max(500),
  previewKey: z.string().length(64),
});
const kind = z.enum(['card', 'tax', 'cash_receipt']);
const rowView = z
  .object({
    externalId: z.string(),
    rowNumber: z.number(),
    kind,
    duplicate: z.boolean(),
    cancelled: z.boolean(),
    insertable: z.boolean(),
    errors: z.array(z.string()),
    data: z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
  })
  .strict();
const preview = z
  .object({
    kind,
    sheetName: z.string(),
    headerRowNumber: z.number(),
    rows: z.array(rowView),
    previewKey: z.string(),
  })
  .strict();
const normalized = (s: string) => s.replace(/[\s_\-()[\]{}.:]/g, '').toLowerCase();
const scalar = (v: ExcelJS.CellValue): string => {
  if (v && typeof v === 'object' && ('formula' in v || 'sharedFormula' in v))
    throw new BadRequestException();
  return v instanceof Date
    ? v.toISOString().slice(0, 10)
    : typeof v === 'object' && v !== null
      ? ''
      : String(v ?? '').trim();
};
function validDate(text: string): string | null {
  const m = text.replace(/[./]/g, '-').match(/^(\d{4})-?(\d{2})-?(\d{2})(?:\s|$)/);
  if (!m) return null;
  const s = m[1] + '-' + m[2] + '-' + m[3];
  return date.safeParse(s).success ? s : null;
}
@Injectable()
export class UploadService {
  constructor(
    private readonly repo: BusinessRepository,
    private readonly commands: BusinessCommands
  ) {}
  async parseFile(r: RequestWithId, b: z.infer<typeof file>) {
    admin(r);
    let buffer: Buffer;
    try {
      buffer = Buffer.from(b.fileBase64, 'base64');
      if (buffer.length < 22 || buffer.toString('base64') !== b.fileBase64) throw new Error();
      boundedWorkbook(buffer);
    } catch {
      throw new BadRequestException();
    }
    const book = new ExcelJS.Workbook();
    try {
      await book.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    } catch {
      throw new BadRequestException();
    }
    if (book.worksheets.length > 10) throw new BadRequestException();
    let best:
      | {
          sheet: ExcelJS.Worksheet;
          row: number;
          kind: z.infer<typeof kind>;
          map: Record<string, number>;
          score: number;
        }
      | undefined;
    for (const sheet of book.worksheets) {
      if (sheet.rowCount > 5010 || sheet.columnCount > 100) throw new BadRequestException();
      for (let row = 1; row <= Math.min(30, sheet.rowCount); row++) {
        for (const [kind, aliases] of [
          ['card', cardAliases],
          ['tax', taxAliases],
          ['cash_receipt', cashReceiptAliases],
        ] as const) {
          const map: Record<string, number> = {};
          sheet.getRow(row).eachCell((cell, index) => {
            const header = normalized(scalar(cell.value));
            for (const [key, names] of Object.entries(aliases))
              if ([key, ...names].some((x) => normalized(x) === header)) {
                if (map[key]) throw new BadRequestException();
                map[key] = index;
              }
          });
          const required =
            kind === 'card'
              ? ['transaction_date', 'approval_no', 'approval_amount']
              : kind === 'tax'
                ? ['write_date', 'approval_no', 'total_amount']
                : ['sale_datetime', 'approval_no', 'total_amount'];
          const score = Object.keys(map).length;
          if (required.every((k) => map[k]) && (!best || score > best.score))
            best = { sheet, row, kind, map, score };
        }
      }
    }
    if (!best) throw new BadRequestException();
    const rows: z.infer<typeof rowView>[] = [];
    const table = best.kind === 'card' ? 'card_approval_details' : 'tax_invoice_sales';
    const schema = schemas.find((s) => s.tableName === table)!;
    for (let i = best.row + 1; i <= best.sheet.rowCount; i++) {
      const raw: Record<string, string> = {};
      for (const [field, col] of Object.entries(best.map))
        raw[field] = scalar(best.sheet.getRow(i).getCell(col).value);
      if (Object.values(raw).every((x) => !x)) continue;
      const data: Record<string, string | number | null> = {},
        errors: string[] = [];
      for (const [field, column] of Object.entries(schema.columns)) {
        if (
          ['id', 'external_id', 'status', 'cancel_yn', 'created_at', 'updated_at'].includes(field)
        )
          continue;
        let value = raw[field] ?? '';
        if (field === 'write_date' && best.kind === 'cash_receipt') value = raw.sale_datetime ?? '';
        if (column.type === 'date') {
          data[field] = value ? validDate(value) : null;
          if (value && !data[field]) errors.push('INVALID_' + field);
        } else if (column.type === 'decimal') {
          const s = value.replace(/[,₩원\s]/g, '');
          if (s && !/^-?\d{1,13}(?:\.\d{1,2})?$/.test(s)) errors.push('INVALID_' + field);
          data[field] = s || null;
        } else if (field === 'card_number')
          data[field] = value ? '****' + value.replace(/\D/g, '').slice(-4) : null;
        else if (column.type === 'time') {
          data[field] = /^\d{2}:\d{2}(?::\d{2})?$/.test(value)
            ? value.length === 5
              ? value + ':00'
              : value
            : null;
          if (value && !data[field]) errors.push('INVALID_TIME');
        } else {
          const max = 'length' in column ? Number(column.length) : 16000;
          if (value.length > max) errors.push('FIELD_TOO_LONG');
          data[field] = value || null;
        }
      }
      const day = best.kind === 'card' ? data.transaction_date : data.write_date,
        amount = best.kind === 'card' ? data.approval_amount : data.total_amount;
      if (!day || !data.approval_no || amount === null) errors.push('REQUIRED_FIELD');
      if (best.kind === 'cash_receipt') {
        data.invoice_category = '현금영수증';
        data.invoice_type = '현금영수증';
      }
      const cancelled =
        /취소|cancel|void/i.test(
          String(data.transaction_type ?? data.invoice_type ?? '') +
            ' ' +
            String(raw.issue_type ?? '')
        ) || String(amount).startsWith('-');
      if (!cancelled && String(amount).replace(/^0+(?:\.0+)?$/, '') === '')
        errors.push('ZERO_AMOUNT');
      const externalId =
        'v2:' +
        best.kind +
        ':' +
        createHash('sha256')
          .update(
            JSON.stringify([
              day,
              data.approval_no,
              amount,
              data.transaction_type ?? data.invoice_type ?? null,
            ])
          )
          .digest('hex');
      const existing = await this.repo.rows(
        'SELECT id FROM ' +
          table +
          ' WHERE external_id=? OR (approval_no=? AND ' +
          (best.kind === 'card' ? 'transaction_date' : 'write_date') +
          '=? AND ' +
          (best.kind === 'card' ? 'approval_amount' : 'total_amount') +
          '=?) LIMIT 1',
        [externalId, String(data.approval_no ?? ''), String(day ?? ''), String(amount ?? '0')]
      );
      const duplicate = existing.length > 0 || rows.some((x) => x.externalId === externalId);
      rows.push({
        externalId,
        rowNumber: i,
        kind: best.kind,
        duplicate,
        cancelled,
        insertable: !duplicate && !cancelled && !errors.length,
        errors,
        data,
      });
    }
    if (rows.length > 500) throw new BadRequestException();
    return {
      kind: best.kind,
      sheetName: best.sheet.name,
      headerRowNumber: best.row,
      rows,
      previewKey: version(rows),
    };
  }
  async apply(r: RequestWithId, b: z.infer<typeof write>) {
    admin(r);
    if (new Set(b.selectedExternalIds).size !== b.selectedExternalIds.length)
      throw new BadRequestException();
    return this.commands.execute(
      r,
      'DDK-081',
      'payment-upload',
      {
        fileHash: createHash('sha256').update(b.fileBase64).digest('hex'),
        selectedExternalIds: b.selectedExternalIds,
        previewKey: b.previewKey,
      },
      async () => admin(r),
      async (tx) => {
        await tx.sql.advisoryLock('tenapi:payment-import:v2');
        const p = await this.parseFile(r, b);
        if (p.previewKey !== b.previewKey) throw new ConflictException();
        const selected = p.rows.filter((x) => b.selectedExternalIds.includes(x.externalId));
        if (selected.length !== b.selectedExternalIds.length || selected.some((x) => !x.insertable))
          throw new ConflictException();
        const ids: string[] = [];
        for (const row of selected)
          ids.push(
            await this.repo.insert(
              row.kind === 'card' ? 'card_approval_details' : 'tax_invoice_sales',
              { ...row.data, external_id: row.externalId, cancel_yn: 0, status: 'initial' },
              tx.sql
            )
          );
        return { insertedIds: ids };
      }
    );
  }
}
@ApiTags('dandorak-payment-import')
@Controller('dandorak/payment-management/upload')
export class UploadController {
  constructor(private readonly service: UploadService) {}
  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0, parts: 1 },
    })
  )
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiBody({
    schema: {
      oneOf: [
        {
          type: 'object',
          required: ['file'],
          additionalProperties: false,
          properties: { file: { type: 'string', format: 'binary' } },
        },
        z.toJSONSchema(file) as never,
      ],
    },
  })
  @Contract('DDK-082', { admin: true, response: preview })
  preview(
    @Req() r: RequestWithId,
    @Body() b: unknown,
    @UploadedFile() upload?: { buffer: Buffer }
  ) {
    if (upload) {
      parse(z.object({}).strict(), b ?? {});
      return this.service.parseFile(r, { fileBase64: upload.buffer.toString('base64') });
    }
    return this.service.parseFile(r, parse(file, b));
  }
  @Post('apply')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 2, parts: 3 },
    })
  )
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiBody({
    schema: {
      oneOf: [
        {
          type: 'object',
          required: ['file', 'selectedExternalIds', 'previewKey'],
          additionalProperties: false,
          properties: {
            file: { type: 'string', format: 'binary' },
            selectedExternalIds: { type: 'string', description: 'JSON array of external IDs' },
            previewKey: { type: 'string' },
          },
        },
        z.toJSONSchema(write) as never,
      ],
    },
  })
  @Contract('DDK-081', {
    admin: true,
    mutation: true,
    response: mutationSchema(z.object({ insertedIds: z.array(z.string()) }).strict()),
  })
  apply(@Req() r: RequestWithId, @Body() b: unknown, @UploadedFile() upload?: { buffer: Buffer }) {
    if (upload) {
      const values = parse(
        z
          .object({ selectedExternalIds: z.string().max(51000), previewKey: z.string().length(64) })
          .strict(),
        b
      );
      let ids: unknown;
      try {
        ids = JSON.parse(values.selectedExternalIds);
      } catch {
        throw new BadRequestException();
      }
      return this.service.apply(
        r,
        parse(write, {
          fileBase64: upload.buffer.toString('base64'),
          selectedExternalIds: ids,
          previewKey: values.previewKey,
        })
      );
    }
    return this.service.apply(r, parse(write, b));
  }
}
