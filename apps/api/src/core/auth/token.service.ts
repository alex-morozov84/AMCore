import { Injectable } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { randomBytes } from 'crypto'

import { type SessionAuthorityClaims, SystemRole } from '@amcore/shared'

import { UnauthorizedException } from '../../common/exceptions/index.js'
import { EnvService } from '../../env/env.service.js'

import { hashRefreshToken } from './utils/refresh-token-hash.js'

export interface AccessTokenPayload extends SessionAuthorityClaims {
  sub: string
  email: string
  systemRole: SystemRole
  organizationId?: string
  aclVersion?: number
  // OB-06b / ADR-037: session id, read only by FreshAuthGuard on
  // @RequireFreshAuth routes. Passed straight through sign/verify.
  sid?: string
}

@Injectable()
export class TokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly env: EnvService
  ) {}

  /** Browser tokens use the system-role profile. Direct API tokens use the JWT configuration. */
  generateAccessToken(payload: AccessTokenPayload): string {
    return payload.browserBound
      ? this.jwtService.sign(payload, {
          expiresIn: this.browserSessionPolicy(payload.systemRole).accessSeconds,
        })
      : this.jwtService.sign(payload)
  }

  browserSessionPolicy(role: SystemRole): { accessSeconds: number; idleMs: number; maxMs: number } {
    const prefix = role === SystemRole.SuperAdmin ? 'PLATFORM_SESSION' : 'BROWSER_SESSION'
    return {
      accessSeconds: this.env.get(`${prefix}_ACCESS_SECONDS`),
      idleMs: this.env.get(`${prefix}_IDLE_MINUTES`) * 60_000,
      maxMs: this.env.get(`${prefix}_MAX_DAYS`) * 86_400_000,
    }
  }

  browserSessionDeadlines(
    role: SystemRole,
    now: Date,
    maximum?: Date
  ): { absoluteUntil: Date; expiresAt: Date } {
    const policy = this.browserSessionPolicy(role)
    const absoluteUntil = maximum ?? new Date(now.getTime() + policy.maxMs)
    return {
      absoluteUntil,
      expiresAt: new Date(Math.min(now.getTime() + policy.idleMs, absoluteUntil.getTime())),
    }
  }

  /** Exchange cannot extend the authenticated parent's residual access window. */
  generateDerivedAccessToken(payload: AccessTokenPayload, parentExpiry?: number): string {
    const iat = Math.floor(Date.now() / 1000)
    if (!Number.isSafeInteger(parentExpiry) || parentExpiry! <= iat) {
      throw new UnauthorizedException('Parent access token must have a future expiry')
    }
    return this.jwtService.sign({ ...payload, iat }, { expiresIn: parentExpiry! - iat })
  }

  /** Verify access token */
  verifyAccessToken(token: string): AccessTokenPayload & { exp?: number; iat?: number } {
    return this.jwtService.verify<AccessTokenPayload & { exp?: number; iat?: number }>(token)
  }

  /** Generate random refresh token */
  generateRefreshToken(): string {
    return randomBytes(32).toString('hex')
  }

  /** Hash refresh token for storage (delegates to the shared pure helper) */
  hashRefreshToken(token: string): string {
    return hashRefreshToken(token)
  }

  /** Get refresh token expiration date */
  getRefreshTokenExpiration(): Date {
    const days = this.env.get('JWT_REFRESH_DAYS')
    const expiration = new Date()
    expiration.setDate(expiration.getDate() + days)
    return expiration
  }
}
