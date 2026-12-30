/// <reference types="node" />

import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { LocalRepository } from './repository';
import type { BindValue, SqlDatabase } from './sqlite';

export function nodeSqlite(db: DatabaseSync): SqlDatabase {
  return {
    async execAsync(sql) { db.exec(sql); },
    async runAsync(sql, ...args) {
      return { changes: Number(db.prepare(sql).run(...args).changes) };
    },
    async getFirstAsync<T>(sql: string, ...args: BindValue[]) {
      return (db.prepare(sql).get(...args) as T | undefined) ?? null;
    },
    async getAllAsync<T>(sql: string, ...args: BindValue[]) {
      return db.prepare(sql).all(...args) as T[];
    },
  };
}

export function openTestRepository(db: DatabaseSync, bundledIds: readonly string[] = []) {
  return LocalRepository.open(nodeSqlite(db), bundledIds, randomUUID);
}
