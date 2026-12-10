import { EntitySchema, EntitySchemaOptions } from 'typeorm';
import schemas from './schema.json';
/** Physical names/types taken from the supplied schema, not API response contracts.
 * No synchronization or migrations. Sensitive columns are not selected by default.
 */
export const dandorakEntities = schemas.map(schema => new EntitySchema(
  schema as unknown as EntitySchemaOptions<Record<string, unknown>>
));
