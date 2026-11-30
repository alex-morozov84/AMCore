import * as argon2 from 'argon2'

import type { PrismaService } from '../src/prisma/index.js'

/** Prepare a password account in the E2E database. Sessions are issued by HTTP login. */
export async function seedPasswordAccount(
  prisma: PrismaService,
  email: string,
  password: string
): Promise<{ userId: string }> {
  const { id } = await prisma.user.create({
    data: {
      email,
      emailCanonical: email.toLowerCase(),
      emailVerified: true,
      passwordHash: await argon2.hash(password),
    },
    select: { id: true },
  })
  return { userId: id }
}
