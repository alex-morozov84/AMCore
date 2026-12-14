import { handlePasskey } from '@/shared/api/bff/passkey-handler'
import { productWebRoute } from '@/shared/api/bff/product-web-route'

export function POST(request: Request) {
  return productWebRoute(request, 'site-auth', (context) => handlePasskey(request, context))
}
