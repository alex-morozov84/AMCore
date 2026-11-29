import { createHash } from 'node:crypto'

export function standHostnames({ uuid, worktree, id, productAdminHost, mobileNames }) {
  const suffix = mobileNames
    ? createHash('sha256')
        .update(JSON.stringify([worktree, id]))
        .digest('hex')
        .slice(0, 16)
    : uuid.replaceAll('-', '').slice(0, 12)
  const domain = mobileNames ? 'local' : 'localhost'
  const product = `app-${suffix}.${domain}`
  return {
    product,
    console: productAdminHost ? `console.${product}` : `console-${suffix}.${domain}`,
    api: productAdminHost ? `api.${product}` : `api-${suffix}.${domain}`,
    ...(productAdminHost && { staff: `staff.${product}` }),
  }
}
