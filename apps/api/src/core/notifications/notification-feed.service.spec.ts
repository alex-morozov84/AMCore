import { type DeepMockProxy, mockDeep } from 'jest-mock-extended'

import { coerceSupportedLocale } from '@amcore/shared'

import type { PrismaService } from '../../prisma'

import { profileUpdatedCopy } from './definitions/account-notification-copy.js'
import { NotificationDefinitionRegistry } from './notification-definition.registry'
import { inAppFeedWhere } from './notification-feed.predicate'
import { NotificationFeedService } from './notification-feed.service'
import { decodeFeedCursor } from './notification-feed-cursor'
import type { NotificationRealtimePublisher } from './realtime/notification-realtime.publisher'

function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'n1',
    type: 'account.profile_updated',
    category: 'account',
    schemaVersion: 1,
    payload: { updatedFields: ['name'] },
    action: null,
    createdAt: new Date('2026-06-15T10:00:00.000Z'),
    readAt: null,
    archivedAt: null,
    ...overrides,
  }
}

describe('NotificationFeedService', () => {
  let prisma: DeepMockProxy<PrismaService>
  let realtime: DeepMockProxy<NotificationRealtimePublisher>
  let service: NotificationFeedService

  beforeEach(() => {
    prisma = mockDeep<PrismaService>()
    realtime = mockDeep<NotificationRealtimePublisher>()
    service = new NotificationFeedService(prisma, new NotificationDefinitionRegistry(), realtime)
    prisma.user.findUnique.mockResolvedValue({ locale: 'en' } as never)
  })

  describe('getFeed', () => {
    it('renders items in the recipient locale and reports no more when within limit', async () => {
      prisma.notification.findMany.mockResolvedValue([row()] as never)

      const result = await service.getFeed('user-1', { limit: 20 })

      expect(result.hasMore).toBe(false)
      expect(result.nextCursor).toBeNull()
      // The stored preference is `en`; a build that does not serve it renders the default locale.
      expect(result.data[0]).toMatchObject({
        id: 'n1',
        type: 'account.profile_updated',
        title: profileUpdatedCopy(1)[coerceSupportedLocale('en')].title,
        readAt: null,
      })
    })

    it('sets hasMore and a decodable nextCursor when the page is full', async () => {
      const rows = [
        row({ id: 'a', createdAt: new Date('2026-06-15T10:00:00.000Z') }),
        row({ id: 'b', createdAt: new Date('2026-06-15T09:00:00.000Z') }),
      ]
      prisma.notification.findMany.mockResolvedValue(rows as never)

      const result = await service.getFeed('user-1', { limit: 1 })

      expect(result.hasMore).toBe(true)
      expect(result.data).toHaveLength(1)
      expect(decodeFeedCursor(result.nextCursor as string).id).toBe('a')
    })

    it('applies a keyset predicate when a cursor is supplied', async () => {
      prisma.notification.findMany.mockResolvedValue([] as never)
      const cursor = Buffer.from(
        JSON.stringify({ c: '2026-06-15T10:00:00.000Z', i: 'x' })
      ).toString('base64url')

      await service.getFeed('user-1', { cursor: `v1.${cursor}`, limit: 20 })

      const where = prisma.notification.findMany.mock.calls[0]![0]!.where as {
        AND: Array<{ OR?: unknown }>
      }
      // The cursor is ANDed AFTER the feed-membership base (it can never override it).
      expect(where.AND.at(-1)!.OR).toBeDefined()
      expect(where.AND[0]).toEqual((inAppFeedWhere('user-1').AND as unknown[])[0])
    })

    it('filters by feed membership in SQL BEFORE the page limit (no post-render filtering)', async () => {
      prisma.notification.findMany.mockResolvedValue([] as never)

      await service.getFeed('user-1', { limit: 20 })

      expect(prisma.notification.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: inAppFeedWhere('user-1'), take: 21 })
      )
    })

    it('falls back to a neutral rendering for an unregistered type', async () => {
      prisma.notification.findMany.mockResolvedValue([row({ type: 'gone.removed' })] as never)

      const result = await service.getFeed('user-1', { limit: 20 })

      expect(result.data[0]).toMatchObject({
        type: 'gone.removed',
        title: 'gone.removed',
        body: '',
      })
    })
  })

  describe('mutations', () => {
    it('counts only unread, non-archived, FEED-eligible notifications', async () => {
      prisma.notification.count.mockResolvedValue(3)

      expect(await service.getUnreadCount('user-1')).toBe(3)
      expect(prisma.notification.count).toHaveBeenCalledWith({
        where: inAppFeedWhere('user-1', { readAt: null }),
      })
    })

    it('marks one read scoped to the recipient feed and unread state, then hints', async () => {
      prisma.notification.updateMany.mockResolvedValue({ count: 1 } as never)

      await service.markRead('user-1', 'n1')

      expect(prisma.notification.updateMany).toHaveBeenCalledWith({
        where: inAppFeedWhere('user-1', { id: 'n1', readAt: null }),
        data: { readAt: expect.any(Date) },
      })
      expect(realtime.publish).toHaveBeenCalledWith('user-1', 'read', 'n1')
    })

    it('does not hint when mark-read is a no-op (already read / foreign id)', async () => {
      prisma.notification.updateMany.mockResolvedValue({ count: 0 } as never)

      await service.markRead('user-1', 'n1')

      expect(realtime.publish).not.toHaveBeenCalled()
    })

    it('returns how many were marked all-read and hints an aggregate change', async () => {
      prisma.notification.updateMany.mockResolvedValue({ count: 4 } as never)

      expect(await service.markAllRead('user-1')).toBe(4)
      expect(realtime.publish).toHaveBeenCalledWith('user-1', 'unread_changed')
    })

    it('does not hint when mark-all-read changes nothing', async () => {
      prisma.notification.updateMany.mockResolvedValue({ count: 0 } as never)

      expect(await service.markAllRead('user-1')).toBe(0)
      expect(realtime.publish).not.toHaveBeenCalled()
    })

    it('archives scoped to the recipient, then hints', async () => {
      prisma.notification.updateMany.mockResolvedValue({ count: 1 } as never)

      await service.archive('user-1', 'n1')

      expect(prisma.notification.updateMany).toHaveBeenCalledWith({
        where: inAppFeedWhere('user-1', { id: 'n1' }),
        data: { archivedAt: expect.any(Date) },
      })
      expect(realtime.publish).toHaveBeenCalledWith('user-1', 'archived', 'n1')
    })

    it('does not hint when archive is a no-op (already archived / foreign id)', async () => {
      prisma.notification.updateMany.mockResolvedValue({ count: 0 } as never)

      await service.archive('user-1', 'n1')

      expect(realtime.publish).not.toHaveBeenCalled()
    })
  })
})
