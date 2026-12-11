import { DataSource, QueryRunner } from 'typeorm';
import { PoolConnection, RowDataPacket } from 'mysql2';
import {
  ConflictException,
  Injectable,
  OnApplicationShutdown,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { databaseSettings, MysqlSettings } from '../config/database-config';
import schemas from './entities/schema.json';
import { dandorakEntities } from './entities/entities';
import { databaseBudgets, schemaSafety } from './limits';
const queryTimeoutMs = databaseBudgets.queryTimeoutMs;
export type BoundValue = string | number | boolean | null;
export interface SqlSession {
  query<T extends RowDataPacket[]>(sql: string, values?: readonly BoundValue[]): Promise<T>;
  advisoryLock(name: string): Promise<void>;
}
export function createMysqlDataSource(settings: MysqlSettings): DataSource {
  return new DataSource({
    type: 'mysql',
    host: settings.host,
    port: settings.port,
    username: settings.user,
    password: settings.password,
    database: settings.database,
    entities: dandorakEntities,
    ...schemaSafety,
    logging: false,
    connectTimeout: databaseBudgets.connectTimeoutMs,
    maxQueryExecutionTime: databaseBudgets.queryTimeoutMs,
    enableQueryTimeout: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    dateStrings: true,
    timezone: 'Z',
    charset: 'utf8mb4',
    extra: {
      connectionLimit: databaseBudgets.poolSize,
      waitForConnections: false,
      queueLimit: 0,
      // Required for first-time caching_sha2_password authentication to the local DB.
      // This exchanges a password with the server's RSA key; it does not encrypt queries.
      allowPublicKeyRetrieval: true,
      decimalNumbers: false,
      jsonStrings: true,
      multipleStatements: false,
      enableKeepAlive: true,
    },
  });
}
/** Internal query boundary. Only repositories supply fixed SQL; never expose this as an HTTP API. */
class MysqlSession implements SqlSession {
  private readonly locks = new Set<string>();
  constructor(private readonly connection: PoolConnection) {}
  async advisoryLock(name: string): Promise<void> {
    const rows = await this.query<RowDataPacket[]>('SELECT GET_LOCK(?,1) AS acquired', [name]);
    if (Number(rows[0]?.acquired) !== 1) throw new ServiceUnavailableException();
    this.locks.add(name);
  }
  async releaseLocks(): Promise<void> {
    try {
      for (const name of this.locks) await this.query('SELECT RELEASE_LOCK(?)', [name]);
    } catch {
      this.connection.destroy();
    } finally {
      this.locks.clear();
    }
  }
  query<T extends RowDataPacket[]>(sql: string, values: readonly BoundValue[] = []): Promise<T> {
    return new Promise((resolve, reject) => {
      let done = false;
      const fail = (): void => {
        if (done) return;
        done = true;
        this.connection.destroy(); // timed-out work must not return to the pool
        reject(new ServiceUnavailableException());
      };
      const deadline = setTimeout(fail, queryTimeoutMs);
      this.connection.query({ sql, timeout: queryTimeoutMs }, [...values], (error, rows) => {
        if (done) return;
        done = true;
        clearTimeout(deadline);
        if (error) {
          if (error.code === 'PROTOCOL_SEQUENCE_TIMEOUT') this.connection.destroy();
          const code = error.code ?? '';
          reject(
            code === 'ER_DUP_ENTRY'
              ? new ConflictException()
              : [
                    'ER_NO_REFERENCED_ROW_2',
                    'ER_ROW_IS_REFERENCED_2',
                    'ER_DATA_TOO_LONG',
                    'WARN_DATA_OUT_OF_RANGE',
                    'ER_CHECK_CONSTRAINT_VIOLATED',
                  ].includes(code)
                ? new UnprocessableEntityException()
                : new ServiceUnavailableException()
          );
        } else resolve(rows as T);
      });
    });
  }
}
@Injectable()
export class MysqlDatabase implements OnApplicationShutdown {
  private source?: DataSource;
  private initializing?: Promise<DataSource>;
  private stopping = false;
  constructor(private readonly settings?: MysqlSettings) {}
  private async connect(): Promise<DataSource> {
    if (!this.settings || this.stopping) throw new Error('DATABASE_UNAVAILABLE');
    if (this.source?.isInitialized) return this.source;
    if (!this.initializing) {
      const source = createMysqlDataSource(this.settings);
      this.initializing = source.initialize().then(() => {
        this.source = source;
        return source;
      });
    }
    try {
      return await this.initializing;
    } finally {
      this.initializing = undefined;
    }
  }
  async session<T>(work: (session: SqlSession) => Promise<T>, transaction = false): Promise<T> {
    const source = await this.connect().catch(() => {
      throw new ServiceUnavailableException();
    });
    const runner: QueryRunner = source.createQueryRunner();
    let session: MysqlSession | undefined;
    try {
      const connection = (await runner.connect().catch(() => {
        throw new ServiceUnavailableException();
      })) as PoolConnection;
      session = new MysqlSession(connection);
      await session.query("SET SESSION time_zone='+00:00'");
      await session.query('SET SESSION max_execution_time = ?', [databaseBudgets.selectTimeoutMs]);
      await session.query('SET SESSION innodb_lock_wait_timeout = ?', [
        databaseBudgets.lockWaitTimeoutSeconds,
      ]);
      if (transaction) {
        await session.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
        await session.query('START TRANSACTION');
      }
      try {
        const result = await work(session);
        if (transaction) await session.query('COMMIT');
        return result;
      } catch (error) {
        if (transaction) {
          try {
            await session.query('ROLLBACK');
          } catch {
            connection.destroy();
          }
        }
        throw error;
      }
    } finally {
      await session?.releaseLocks();
      await runner.release();
    }
  }
  async check(): Promise<boolean> {
    try {
      return await this.session(async (session) => {
        await session.query('SELECT 1');
        const tableNames = schemas.map((schema) => schema.tableName);
        const placeholders = tableNames.map(() => '?').join(',');
        const rows = await session.query<RowDataPacket[]>(
          'SELECT table_name AS tableName, column_name AS columnName, data_type AS dataType FROM information_schema.columns ' +
            'WHERE table_schema = DATABASE() AND table_name IN (' +
            placeholders +
            ')',
          tableNames
        );
        const actual = new Map(
          rows.map((row) => [
            String(row.tableName) + '.' + String(row.columnName),
            String(row.dataType),
          ])
        );
        return schemas.every((schema) =>
          Object.entries(schema.columns).every(
            ([name, column]) => actual.get(schema.tableName + '.' + name) === column.type
          )
        );
      });
    } catch {
      return false;
    }
  }
  async onApplicationShutdown(): Promise<void> {
    this.stopping = true;
    if (this.initializing) {
      try {
        await this.initializing;
      } catch {}
    }
    if (this.source?.isInitialized) await this.source.destroy();
  }
}
export function configuredMysqlDatabase(): MysqlDatabase {
  return new MysqlDatabase(databaseSettings());
}
