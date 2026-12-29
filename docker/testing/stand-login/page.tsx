import { setRequestLocale } from 'next-intl/server'

import Login from '@/_app/stand-login'

export default async function Page({ params }: PageProps<'/[locale]/stand-login'>) {
  setRequestLocale((await params).locale)
  return <Login />
}
