import { applyDecorators, HttpCode } from '@nestjs/common';
import {
  ApiBody,
  ApiHeader,
  ApiOperation,
  ApiQuery,
  ApiResponse,
} from '@nestjs/swagger';
import { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { z } from 'zod';
import { RequiresAdministrator } from '../../internal/request-context';
import { specification } from '../spec/catalog';
export const implementedContracts = new Map<
  string,
  { response: z.ZodType; mutation: boolean; admin: boolean; file?: string }
>();
const error = {
  type: 'object',
  required: ['error', 'requestId'],
  properties: {
    error: {
      type: 'object',
      required: ['code', 'message'],
      properties: { code: { type: 'string' }, message: { type: 'string' } },
    },
    requestId: { type: 'string', format: 'uuid' },
  },
} as const;
export const objectResponse = z.record(z.string(), z.json());
export function Contract(
  apiId: string,
  options: {
    clientRequired?: boolean;
    operationSuffix?: string;
    admin?: boolean;
    query?: z.ZodType;
    body?: z.ZodType;
    response?: z.ZodType;
    mutation?: boolean;
    versioned?: boolean;
    file?: string;
  } = {}
): MethodDecorator {
  const entry = [...specification.apis, ...specification.jobs].find((a) => a.id === apiId);
  if (!entry) throw new Error('Unknown v2 contract');
  const previous = implementedContracts.get(apiId);
  implementedContracts.set(apiId, {
    response: previous
      ? z.union([previous.response, options.response ?? objectResponse])
      : (options.response ?? objectResponse),
    mutation: options.mutation ?? false,
    admin: options.admin ?? false,
    ...(options.file ? { file: options.file } : {}),
  });
  const decorators: MethodDecorator[] = [
    HttpCode(200),
    ApiOperation({
      operationId: apiId + (options.operationSuffix ? '-' + options.operationSuffix : ''),
      summary: entry.name,
    }),
  ];
  if (options.admin) decorators.push(RequiresAdministrator());
  decorators.push(ApiHeader({name:'X-Internal-Client',required:options.mutation||options.clientRequired||false,description:'Local caller label for operation namespacing. Not a credential.',schema:{type:'string',maxLength:64}}));
  decorators.push(ApiHeader({name:'X-Actor-Id',required:false,description:'Stable actor ID asserted by the internal caller. Omit all actor headers for system operations.',schema:{type:'string',maxLength:128}}));
  decorators.push(ApiHeader({name:'X-Actor-Role',required:false,description:'ADMIN or CUSTOMER, with X-Actor-Id. Omitted actor context means a trusted internal system operation.',schema:{type:'string',enum:['ADMIN','CUSTOMER']}}));
  decorators.push(ApiHeader({name:'X-Actor-Phone',required:false,description:'Phone asserted by the trusted internal caller; required for CUSTOMER context.',schema:{type:'string',maxLength:32}}));
  if (options.body)
    decorators.push(
      ApiBody({
        schema: z.toJSONSchema(options.body, {
          io: 'input',
          unrepresentable: 'any',
        }) as SchemaObject,
      })
    );
  if (options.query) {
    const schema = z.toJSONSchema(options.query, { io: 'input', unrepresentable: 'any' });
    for (const [name, property] of Object.entries(schema.properties ?? {}))
      decorators.push(
        ApiQuery({
          name,
          required: schema.required?.includes(name) ?? false,
          schema: property as SchemaObject,
        })
      );
  }
  if (options.mutation)
    decorators.push(
      ApiHeader({
        name: 'Idempotency-Key',
        required: true,
        schema: { type: 'string', maxLength: 128 },
      })
    );
  if (options.versioned)
    decorators.push(
      ApiHeader({
        name: 'If-Match',
        required: true,
        description: 'version from the corresponding detail response',
        schema: { type: 'string' },
      })
    );
  const data = z.toJSONSchema(options.response ?? objectResponse, {
    io: 'output',
    unrepresentable: 'any',
  }) as SchemaObject;
  decorators.push(
    ApiResponse({
      status: 200,
      ...(options.file
        ? { content: { [options.file]: { schema: { type: 'string', format: 'binary' } } } }
        : {}),
      schema: options.file
        ? { type: 'string', format: 'binary' }
        : {
            type: 'object',
            required: ['data', 'requestId'],
            properties: { data, requestId: { type: 'string', format: 'uuid' } },
          },
    })
  );
  for (const status of [400, 403, 404, 409, 422, 503])
    decorators.push(ApiResponse({ status, schema: error as unknown as SchemaObject }));
  return applyDecorators(...decorators);
}
