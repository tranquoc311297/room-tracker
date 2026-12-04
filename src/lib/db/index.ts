import path from 'node:path';
import type { RoomTrackerRepository } from '@/lib/db/repository';
import { SqliteRoomTrackerRepository } from '@/lib/db/sqlite-repository';
import { SupabaseRoomTrackerRepository } from '@/lib/db/supabase-repository';

let cachedRepo: RoomTrackerRepository | null = null;
let cachedMode: 'supabase' | 'local-sqlite' | null = null;

export function getStorageMode(): 'supabase' | 'local-sqlite' {
  if (cachedMode) return cachedMode;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  cachedMode = url && serviceKey ? 'supabase' : 'local-sqlite';
  return cachedMode;
}

export function getRepository(): RoomTrackerRepository {
  if (cachedRepo) return cachedRepo;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (url && serviceKey) {
    cachedRepo = new SupabaseRoomTrackerRepository(url, serviceKey);
    cachedMode = 'supabase';
    return cachedRepo;
  }

  const dbPath =
    process.env.ROOM_TRACKER_LOCAL_DB_PATH ||
    path.join(process.cwd(), '.room-tracker-local.db');
  cachedRepo = new SqliteRoomTrackerRepository(dbPath);
  cachedMode = 'local-sqlite';
  return cachedRepo;
}
