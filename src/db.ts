import pg from 'pg';

export type Db = pg.Pool;

export const createDb = (connectionString: string, max: number): Db =>
  new pg.Pool({ connectionString, max });

export async function transaction<T>(db: Db, work: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
