import { MongoClient, Db } from 'mongodb';
import { ensureIndexes } from '@/lib/db-indexes';

const MONGO_URI = process.env.MONGODB_URI!;
const DB_NAME = process.env.MONGODB_DB || 'pkuda_db';

const globalWithMongo = global as typeof globalThis & { _mongoClient?: MongoClient };

export async function getDb(): Promise<Db> {
  if (!globalWithMongo._mongoClient) {
    const client = new MongoClient(MONGO_URI, {
      serverSelectionTimeoutMS: 10000,
    });
    await client.connect();
    globalWithMongo._mongoClient = client;
  }
  const db = globalWithMongo._mongoClient.db(DB_NAME);
  ensureIndexes(db); // פעם אחת לתהליך, ברקע
  return db;
}
