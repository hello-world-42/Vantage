import bcrypt from "bcrypt";
import { Router } from "express";
import { z } from "zod";
import type { Request } from "express";
import { clearProfileVerification, hasProfileVerification } from "../auth/profileVerification.js";
import { query } from "../db/client.js";
import type { User } from "../db/schema.js";
import { authenticate } from "../middleware/authenticate.js";
import { requireRole } from "../middleware/requireRole.js";

export interface ProfileChanges {
  username?: string;
  email?: string;
  passwordHash?: string;
}

export interface ProfileRepository {
  findById(id: number): Promise<User | null>;
  update(id: number, changes: ProfileChanges, expectedPasswordHash?: string | null, expectedEmail?: string): Promise<User | null>;
}

const USER_COLUMNS = "user_id, username, email, password_hash, google_sub, role, created_at";
const password = z.string().min(8).refine((value) => Buffer.byteLength(value, "utf8") <= 72, {
  message: "Password must be at most 72 bytes",
});
const updateSchema = z.object({
  username: z.string().trim().min(1).max(100).regex(/^[^\u0000-\u001f\u007f]*$/).optional(),
  email: z.string().trim().email().max(255).transform((value) => value.toLowerCase()).optional(),
  password: password.optional(),
  currentPassword: z.string().min(1).refine((value) => Buffer.byteLength(value, "utf8") <= 72).optional(),
}).strict().refine((value) => value.username !== undefined || value.email !== undefined || value.password !== undefined, {
  message: "Provide a username, email or password to update",
});

export function createDatabaseProfileRepository(runQuery: typeof query = query): ProfileRepository {
  return {
    async findById(id) {
      const result = await runQuery<User>(`SELECT ${USER_COLUMNS} FROM users WHERE user_id = $1`, [id]);
      return result.rows[0] ?? null;
    },
    async update(id, changes, expectedPasswordHash, expectedEmail) {
      const result = await runQuery<User>(
        `UPDATE users
         SET username = COALESCE($2, username), email = COALESCE($3, email),
             password_hash = COALESCE($4, password_hash)
         WHERE user_id = $1 AND (password_hash = $5 OR (password_hash IS NULL AND $5 IS NULL))
           AND ($6::text IS NULL OR email = $6)
         RETURNING ${USER_COLUMNS}`,
        [id, changes.username ?? null, changes.email ?? null, changes.passwordHash ?? null, expectedPasswordHash ?? null, expectedEmail ?? null],
      );
      return result.rows[0] ?? null;
    },
  };
}

function serializeUser(user: User) {
  return { id: user.user_id, username: user.username, email: user.email, role: user.role, createdAt: user.created_at.toISOString() };
}

function profileResponse(req: Request, user: User, consumed = false) {
  const googleOnly = !user.password_hash && Boolean(user.google_sub);
  return {
    user: serializeUser(user),
    credentialVerification: {
      method: googleOnly ? "google" : "password",
      verified: googleOnly && !consumed && hasProfileVerification(req, user),
    },
  };
}

export function createProfileRouter(options: { repository?: ProfileRepository } = {}): Router {
  const router = Router();
  const repository = options.repository ?? createDatabaseProfileRepository();
  router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  router.use(authenticate, requireRole("user"));

  router.get("/", async (req, res, next) => {
    try {
      const user = await repository.findById(req.user!.userId);
      if (!user) { res.status(401).json({ error: "Unauthorized" }); return; }
      res.json(profileResponse(req, user));
    } catch (error) { next(error); }
  });

  router.put("/", async (req, res, next) => {
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid profile data", details: parsed.error.flatten().fieldErrors });
      return;
    }
    try {
      const user = await repository.findById(req.user!.userId);
      if (!user) { res.status(401).json({ error: "Unauthorized" }); return; }
      const input = parsed.data;
      const changesCredentials = input.password !== undefined || (input.email !== undefined && input.email !== user.email);
      const verifyWithGoogle = changesCredentials && !user.password_hash;
      if (verifyWithGoogle && !hasProfileVerification(req, user)) {
        res.status(403).json({ error: "Verify your Google account before changing email or adding a password" });
        return;
      }
      if (changesCredentials && user.password_hash) {
        if (!input.currentPassword) {
          res.status(400).json({ error: "Current password is required to change email or password" });
          return;
        }
        if (!(await bcrypt.compare(input.currentPassword, user.password_hash))) {
          res.status(403).json({ error: "Current password is incorrect" });
          return;
        }
      }
      const changes: ProfileChanges = {
        ...(input.username !== undefined ? { username: input.username } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.password !== undefined ? { passwordHash: await bcrypt.hash(input.password, 12) } : {}),
      };
      const updated = await repository.update(user.user_id, changes, user.password_hash, verifyWithGoogle ? user.email : undefined);
      if (!updated) { res.status(409).json({ error: "Profile changed; reload and try again" }); return; }
      if (verifyWithGoogle) clearProfileVerification(res);
      res.json(profileResponse(req, updated, verifyWithGoogle));
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
        res.status(409).json({ error: "An account with this email already exists" });
        return;
      }
      next(error);
    }
  });
  return router;
}

export const profileRouter = createProfileRouter();
