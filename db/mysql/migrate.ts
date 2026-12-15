import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export async function runMySqlMigrations(): Promise<void> {
  const database = requiredEnv('MYSQL_DATABASE');
  if (!/^[a-zA-Z0-9_]+$/.test(database)) {
    throw new Error('MYSQL_DATABASE may contain only letters, numbers, and underscores.');
  }

  const host = requiredEnv('MYSQL_HOST');
  const connection = await mysql.createConnection({
    host,
    port: Number(process.env.MYSQL_PORT || 3306),
    user: requiredEnv('MYSQL_USER'),
    password: process.env.MYSQL_PASSWORD || '',
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: true,
    allowPublicKeyRetrieval: ['localhost', '127.0.0.1', '::1'].includes(host.toLowerCase()),
  });

  try {
    const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'schema.sql');
    const schema = (await fs.readFile(schemaPath, 'utf8'))
      .replace(/CREATE DATABASE IF NOT EXISTS emberplate\b/, `CREATE DATABASE IF NOT EXISTS \`${database}\``)
      .replace(/\bUSE emberplate;/, `USE \`${database}\`;`);

    for (const statement of schema.split(';').map((part) => part.trim()).filter(Boolean)) {
      await connection.query(statement);
    }
  } finally {
    await connection.end();
  }
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (invokedDirectly) {
  runMySqlMigrations()
    .then(() => console.log('MySQL schema is up to date.'))
    .catch((error: unknown) => {
      console.error('MySQL migration failed:', error);
      process.exitCode = 1;
    });
}
