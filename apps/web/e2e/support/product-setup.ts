// Product-owned. Narrow the request here and enforce it again in scripts/stand/product-setup.mjs.
export type ProductSetupCommand = never
export function acceptsProductSetup(_target: unknown, _script: string, _request: unknown) {
  return false
}
