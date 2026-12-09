import { handleChangePassword } from '@/shared/api/bff/change-password-handler'
import { productWebRoute } from '@/shared/api/bff/product-web-route'

export async function POST(request: Request) {
  return productWebRoute(request, 'site-auth', (context) => handleChangePassword(request, context))
}
