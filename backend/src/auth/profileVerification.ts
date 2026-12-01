import { createHash } from "node:crypto";
import type { Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { User } from "../db/schema.js";
import { readCookie, sessionCookieOptions, validCookieToken, verifySessionToken } from "./sessionSecurity.js";

const verificationCookie = "vantage_profile_verification";
const audience = "vantage-profile-verification";
const lifetimeSeconds = 300;
const cookieOptions = () => ({ ...sessionCookieOptions(), path: "/api/profile" });

function verificationSecret() {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) throw new Error("JWT_SECRET is required for profile verification");
  return secret;
}

export function profileBinding(session: string, user: User): string {
  return createHash("sha256")
    .update(JSON.stringify([session, user.user_id, user.google_sub, user.email, user.password_hash]))
    .digest("base64url");
}

export function isRecentGoogleSignIn(authenticatedAt: number, now = Math.floor(Date.now() / 1000)): boolean {
  return Number.isSafeInteger(authenticatedAt) && authenticatedAt >= now - lifetimeSeconds && authenticatedAt <= now + 30;
}

export function setProfileVerification(res: Response, session: string, user: User, authenticatedAt: number) {
  const claims = verifySessionToken(session);
  const deadline = Math.min(claims?.exp ?? 0, authenticatedAt + lifetimeSeconds);
  const remaining = Math.min(lifetimeSeconds, deadline - Math.floor(Date.now() / 1000));
  if (remaining <= 0) return false;
  const token = jwt.sign({ binding: profileBinding(session, user), exp: deadline }, verificationSecret(), {
    audience,
    algorithm: "HS256",
  });
  res.cookie(verificationCookie, token, { ...cookieOptions(), maxAge: remaining * 1000 });
  return true;
}

export function hasProfileVerification(req: Request, user: User): boolean {
  if (!user.google_sub || user.password_hash) return false;
  const session = validCookieToken(req);
  const token = readCookie(req, verificationCookie);
  if (!session || !token) return false;
  try {
    const proof = jwt.verify(token, verificationSecret(), { audience, algorithms: ["HS256"] });
    return typeof proof !== "string" && proof.binding === profileBinding(session, user);
  } catch {
    return false;
  }
}

export function clearProfileVerification(res: Response) {
  res.clearCookie(verificationCookie, cookieOptions());
}
