import 'dotenv/config';
import mysql from 'mysql2';
import { type Pool, type PoolConnection, type RowDataPacket, type ResultSetHeader } from 'mysql2/promise';

let pool: Pool | undefined;

export type MySqlParameter = string | number | bigint | boolean | Date | Buffer | Uint8Array | null;

export class MySqlDatabase {
  constructor(private readonly executor: Pool | PoolConnection) {}

  prepare(sql: string) {
    return {
      get: async <T extends RowDataPacket = RowDataPacket>(...params: MySqlParameter[]): Promise<T | undefined> => {
        const [rows] = await this.executor.execute<RowDataPacket[]>(sql, params);
        return rows[0] as T | undefined;
      },
      all: async <T extends RowDataPacket = RowDataPacket>(...params: MySqlParameter[]): Promise<T[]> => {
        const [rows] = await this.executor.execute<RowDataPacket[]>(sql, params);
        return rows as T[];
      },
      run: async (...params: MySqlParameter[]): Promise<ResultSetHeader> => {
        const [result] = await this.executor.execute<ResultSetHeader>(sql, params);
        return result;
      },
    };
  }

  async exec(sql: string): Promise<void> {
    await this.executor.query(sql);
  }
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

/** Lazily creates the application's MySQL 8 connection pool. */
export function getMySqlPool(): Pool {
  if (pool) return pool;
  const host = requiredEnv('MYSQL_HOST');
  const corePool = mysql.createPool({
    host,
    port: Number(process.env.MYSQL_PORT || 3306),
    user: requiredEnv('MYSQL_USER'),
    password: process.env.MYSQL_PASSWORD || '',
    database: requiredEnv('MYSQL_DATABASE'),
    waitForConnections: true,
    connectionLimit: Number(process.env.MYSQL_CONNECTION_LIMIT || 10),
    queueLimit: 0,
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: true,
    decimalNumbers: true,
    enableKeepAlive: true,
    allowPublicKeyRetrieval: ['localhost', '127.0.0.1', '::1'].includes(host.toLowerCase()),
  });
  corePool.on('connection', (connection) => {
    connection.query("SET SESSION time_zone = '+00:00'", (error) => {
      if (!error) return;
      console.error('Failed to set MySQL session time zone to UTC:', error);
      connection.destroy();
    });
  });
  pool = corePool.promise();
  return pool;
}

export function getMySqlDb(): MySqlDatabase {
  return new MySqlDatabase(getMySqlPool());
}

export async function checkMySqlConnection(): Promise<{ version: string; database: string }> {
  const [rows] = await getMySqlPool().query<RowDataPacket[]>('SELECT VERSION() AS version, DATABASE() AS database_name');
  return { version: String(rows[0]?.version ?? 'unknown'), database: String(rows[0]?.database_name ?? '') };
}

export async function withMySqlTransaction<T>(work: (connection: MySqlDatabase) => Promise<T>): Promise<T> {
  const connection = await getMySqlPool().getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(new MySqlDatabase(connection));
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function closeMySqlPool(): Promise<void> {
  if (!pool) return;
  const current = pool;
  pool = undefined;
  await current.end();
}

export type MySqlResult = ResultSetHeader;
