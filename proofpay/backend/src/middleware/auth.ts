import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { UserRole } from '@prisma/client';
import { prisma } from '../services/prisma';
import { AppError } from './errors';

export interface AuthContext {
  userId: string;
  wallet: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

interface SessionPayload {
  sub: string;
  wallet: string;
  role: UserRole;
}

let devEphemeralSecret: string | null = null;

function getJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new AppError(
      500,
      'Authentication signing secret is not configured on the server.',
      'AUTH_MISCONFIGURED'
    );
  }
  if (!devEphemeralSecret) {
    devEphemeralSecret = crypto.randomBytes(32).toString('hex');
  }
  return devEphemeralSecret;
}

export function signSessionToken(payload: AuthContext): string {
  const secret = getJwtSecret();
  const expiresIn = process.env.JWT_EXPIRES_IN?.trim() || '24h';
  return jwt.sign(
    {
      sub: payload.userId,
      wallet: payload.wallet.toLowerCase(),
      role: payload.role,
    } satisfies SessionPayload,
    secret,
    { expiresIn: expiresIn as jwt.SignOptions['expiresIn'], algorithm: 'HS256' }
  );
}

/** Short-lived signed token for one purpose (e.g. the GitHub link "state"), bound to a user. */
export function signPurposeToken(userId: string, purpose: string, minutes = 10): string {
  return jwt.sign({ sub: userId, purpose, n: crypto.randomBytes(8).toString('hex') }, getJwtSecret(), {
    expiresIn: minutes * 60,
    algorithm: 'HS256',
  });
}

/** Returns the user id if the token is valid, unexpired and for this purpose; otherwise null. */
export function verifyPurposeToken(token: string, purpose: string): string | null {
  try {
    const payload = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] }) as { sub?: string; purpose?: string };
    return payload.purpose === purpose && typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
}

export function signOAuthState(userId: string, _nonce: string): string {
  return signPurposeToken(userId, 'github_link', 10);
}

export function verifyOAuthState(token: string): { userId: string } | null {
  const userId = verifyPurposeToken(token, 'github_link');
  return userId ? { userId } : null;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token.trim();
}

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw new AppError(401, 'Authentication required.', 'UNAUTHORIZED');
    }

    const decoded = jwt.verify(token, getJwtSecret(), {
      algorithms: ['HS256'],
    }) as jwt.JwtPayload;

    const userId = typeof decoded.sub === 'string' ? decoded.sub : '';
    const wallet = typeof decoded.wallet === 'string' ? decoded.wallet : '';
    if (!userId || !wallet) {
      throw new AppError(401, 'Invalid session token.', 'INVALID_TOKEN');
    }

    // Re-read role and account state from DB so revoked/changed roles take effect immediately.
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, wallet: true, role: true },
    });

    if (!user || user.wallet.toLowerCase() !== wallet.toLowerCase()) {
      throw new AppError(401, 'Session user no longer exists.', 'UNAUTHORIZED');
    }

    req.auth = {
      userId: user.id,
      wallet: user.wallet.toLowerCase(),
      role: user.role,
    };
    next();
  } catch (err) {
    if (err instanceof AppError) {
      next(err);
      return;
    }
    next(new AppError(401, 'Invalid or expired session token.', 'INVALID_TOKEN'));
  }
}

export async function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    next();
    return;
  }
  try {
    const decoded = jwt.verify(token, getJwtSecret(), {
      algorithms: ['HS256'],
    }) as jwt.JwtPayload;
    const userId = typeof decoded.sub === 'string' ? decoded.sub : '';
    if (userId) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, wallet: true, role: true },
      });
      if (user) {
        req.auth = {
          userId: user.id,
          wallet: user.wallet.toLowerCase(),
          role: user.role,
        };
      }
    }
  } catch {
    // Ignore invalid optional tokens on public endpoints.
  }
  next();
}
