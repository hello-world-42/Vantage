import { Router, type Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { getDatabasePool } from "../db/client.js";
import type { DataSource, User } from "../db/schema.js";
import { authenticate } from "../middleware/authenticate.js";
import { requireRole } from "../middleware/requireRole.js";

export type AdminUser = Pick<User, "user_id" | "username" | "email" | "role" | "created_at">;
export type UserMutationResult = "updated" | "deleted" | "not_found" | "last_admin" | "forbidden";
export interface AdminRepository {
  findUserById(id: number): Promise<AdminUser | null>;
  listUsers(): Promise<AdminUser[]>;
  updateUserRole(id: number, role: User["role"], actorId: number): Promise<UserMutationResult>;
  deleteUser(id: number, actorId: number): Promise<UserMutationResult>;
  listDataSources(): Promise<DataSource[]>;
  setDataSourceEnabled(id: number, isEnabled: boolean, actorId: number): Promise<DataSource | null>;
}

const USER_COLUMNS = "user_id, username, email, role, created_at";
const SOURCE_COLUMNS = "source_id, updated_by, name, category, is_enabled, last_status, last_checked_at";
const idSchema = z.string().regex(/^[1-9]\d*$/).transform(Number)
  .refine((id) => Number.isSafeInteger(id) && id <= 2_147_483_647);
const roleSchema = z.object({ role: z.enum(["user", "admin"]) }).strict();
const sourceSchema = z.object({ isEnabled: z.boolean() }).strict();

export function createDatabaseAdminRepository(getPool: () => Pick<Pool, "query" | "connect"> = getDatabasePool): AdminRepository {
  async function mutateUser(id: number, actorId: number, role?: User["role"]): Promise<UserMutationResult> {
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      // Serialize role/deletion changes so two admins cannot concurrently remove one another.
      await client.query("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE");
      const actor = await client.query<{ role: User["role"] }>("SELECT role FROM users WHERE user_id = $1", [actorId]);
      if (actor.rows[0]?.role !== "admin") { await client.query("ROLLBACK"); return "forbidden"; }
      const target = await client.query<AdminUser>(`SELECT ${USER_COLUMNS} FROM users WHERE user_id = $1`, [id]);
      const user = target.rows[0];
      if (!user) { await client.query("ROLLBACK"); return "not_found"; }
      const removesAdmin = user.role === "admin" && role !== "admin";
      if (removesAdmin) {
        const admins = await client.query<{ user_id: number }>("SELECT user_id FROM users WHERE role = 'admin'");
        if (admins.rows.length <= 1) { await client.query("ROLLBACK"); return "last_admin"; }
      }
      if (id === actorId && role !== "admin") { await client.query("ROLLBACK"); return "forbidden"; }
      if (role !== undefined) await client.query("UPDATE users SET role = $1 WHERE user_id = $2", [role, id]);
      else await client.query("DELETE FROM users WHERE user_id = $1", [id]);
      await client.query("COMMIT");
      return role === undefined ? "deleted" : "updated";
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }
  return {
    async findUserById(id) {
      return (await getPool().query<AdminUser>(`SELECT ${USER_COLUMNS} FROM users WHERE user_id = $1`, [id])).rows[0] ?? null;
    },
    async listUsers() {
      return (await getPool().query<AdminUser>(`SELECT ${USER_COLUMNS} FROM users ORDER BY user_id`)).rows;
    },
    updateUserRole: (id, role, actorId) => mutateUser(id, actorId, role),
    deleteUser: (id, actorId) => mutateUser(id, actorId),
    async listDataSources() {
      return (await getPool().query<DataSource>(`SELECT ${SOURCE_COLUMNS} FROM data_sources ORDER BY source_id`)).rows;
    },
    async setDataSourceEnabled(id, isEnabled, actorId) {
      const result = await getPool().query<DataSource>(
        `UPDATE data_sources SET is_enabled = $1, updated_by = $2
         WHERE source_id = $3 AND EXISTS (SELECT 1 FROM users WHERE user_id = $2 AND role = 'admin')
         RETURNING ${SOURCE_COLUMNS}`,
        [isEnabled, actorId, id],
      );
      return result.rows[0] ?? null;
    },
  };
}

function serializeUser(user: AdminUser) {
  return { id: user.user_id, username: user.username, email: user.email, role: user.role, createdAt: user.created_at.toISOString() };
}
function serializeSource(source: DataSource) {
  return {
    id: source.source_id, name: source.name, category: source.category, isEnabled: source.is_enabled,
    updatedBy: source.updated_by, lastStatus: source.last_status, lastCheckedAt: source.last_checked_at?.toISOString() ?? null,
  };
}
function mutationFailure(result: UserMutationResult, res: Response): boolean {
  if (result === "not_found") { res.status(404).json({ error: "User not found" }); return true; }
  if (result === "last_admin") { res.status(409).json({ error: "The last administrator cannot be removed" }); return true; }
  if (result === "forbidden") { res.status(403).json({ error: "Forbidden" }); return true; }
  return false;
}

export function createAdminRouter(options: { repository?: AdminRepository } = {}): Router {
  const router = Router();
  const repository = options.repository ?? createDatabaseAdminRepository();
  router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  router.use(authenticate, requireRole("admin"));
  router.use(async (req, res, next) => {
    try {
      const actor = await repository.findUserById(req.user!.userId);
      if (actor?.role !== "admin") { res.status(403).json({ error: "Forbidden" }); return; }
      next();
    } catch (error) { next(error); }
  });
  router.get("/users", async (_req, res, next) => {
    try { res.json({ users: (await repository.listUsers()).map(serializeUser) }); }
    catch (error) { next(error); }
  });
  router.patch("/users/:userId", async (req, res, next) => {
    const id = idSchema.safeParse(req.params.userId);
    const body = roleSchema.safeParse(req.body);
    if (!id.success || !body.success) { res.status(400).json({ error: "Invalid user ID or role" }); return; }
    if (id.data === req.user!.userId && body.data.role !== "admin") {
      res.status(409).json({ error: "You cannot demote your own administrator account" }); return;
    }
    try {
      const result = await repository.updateUserRole(id.data, body.data.role, req.user!.userId);
      if (mutationFailure(result, res)) return;
      res.json({ user: { id: id.data, role: body.data.role } });
    } catch (error) { next(error); }
  });
  router.delete("/users/:userId", async (req, res, next) => {
    const id = idSchema.safeParse(req.params.userId);
    if (!id.success) { res.status(400).json({ error: "Invalid user ID" }); return; }
    if (id.data === req.user!.userId) { res.status(409).json({ error: "You cannot delete your own administrator account" }); return; }
    try {
      if (mutationFailure(await repository.deleteUser(id.data, req.user!.userId), res)) return;
      res.status(204).send();
    } catch (error) { next(error); }
  });
  router.get("/data-sources", async (_req, res, next) => {
    try { res.json({ dataSources: (await repository.listDataSources()).map(serializeSource) }); }
    catch (error) { next(error); }
  });
  router.patch("/data-sources/:sourceId", async (req, res, next) => {
    const id = idSchema.safeParse(req.params.sourceId);
    const body = sourceSchema.safeParse(req.body);
    if (!id.success || !body.success) { res.status(400).json({ error: "Invalid source ID or enabled flag" }); return; }
    try {
      const source = await repository.setDataSourceEnabled(id.data, body.data.isEnabled, req.user!.userId);
      if (!source) { res.status(404).json({ error: "Data source not found" }); return; }
      res.json({ dataSource: serializeSource(source) });
    } catch (error) { next(error); }
  });
  return router;
}

export const adminRouter = createAdminRouter();
