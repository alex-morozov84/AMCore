import { productContextDeps } from '@/shared/api/bff/product-context-deps'
import { productWebRoute } from '@/shared/api/bff/product-web-route'
import { timeModeRoute } from '@/shared/api/bff/time-mode'

function handle(request: Request) {
  return productWebRoute(request, 'product-data', (context) =>
    timeModeRoute(request, productContextDeps(request.headers), context.origin)
  )
}
export { handle as GET, handle as PATCH }
