import { Injectable } from '@nestjs/common'

import type { Prisma } from '../../../generated/prisma/client.js'
import { AuditLogService } from '../../audit/index.js'
import { NotificationsService } from '../../notifications/notifications.service.js'

@Injectable()
export class PasskeyEvents {
  constructor(
    private readonly audit: AuditLogService,
    private readonly notifications: NotificationsService
  ) {}

  async signedIn(tx: Prisma.TransactionClient, userId: string, operationId: string): Promise<void> {
    await this.audit.record(
      {
        action: 'auth.passkey_signed_in',
        actorType: 'USER',
        actorId: userId,
        targetType: 'USER',
        targetId: userId,
        metadata: { operationId },
      },
      { tx }
    )
  }

  async verified(tx: Prisma.TransactionClient, userId: string, operationId: string): Promise<void> {
    await this.audit.record(
      {
        action: 'auth.mfa_proof_verified',
        actorType: 'USER',
        actorId: userId,
        targetType: 'USER',
        targetId: userId,
        metadata: { operationId, method: 'passkey' },
      },
      { tx }
    )
  }

  async changed(
    tx: Prisma.TransactionClient,
    userId: string,
    operationId: string,
    change: 'added' | 'revoked' | 'recovered',
    endSessions = false
  ): Promise<void> {
    const action = {
      added: 'auth.passkey_added',
      revoked: 'auth.passkey_revoked',
      recovered: 'auth.passkey_recovered',
    } as const
    await this.audit.record(
      {
        action: action[change],
        actorType: 'USER',
        actorId: userId,
        targetType: 'USER',
        targetId: userId,
        metadata: {
          ...(change === 'recovered' ? { operationId } : { credentialRecordId: operationId }),
          endSessions,
        },
      },
      { tx }
    )
    await this.notifications.notifyTx(tx, {
      recipientUserId: userId,
      type: 'account.passkey_changed',
      payload: { change, endSessions },
      idempotencyKey: `${action[change]}:${operationId}`,
    })
  }
}
