export class SecretMailError extends Error {}

export function mailLink(
  content: string,
  origin: string,
  route: string,
  expected?: { pathname: string }
) {
  const urls = content.match(/https?:\/\/[^\s<>"']+/g) ?? []
  const links = urls
    .map((candidate) => URL.parse(candidate.replaceAll('&amp;', '&')))
    .filter(
      (candidate): candidate is URL =>
        candidate?.origin === origin &&
        candidate.pathname.endsWith(`/${route}`) &&
        candidate.searchParams.size === 1 &&
        !candidate.username &&
        !candidate.password &&
        !candidate.hash &&
        Boolean(candidate.searchParams.get('token'))
    )
  if (links.length === 0)
    throw new SecretMailError('Owned action link missing from rendered fixture mail')
  const url = expected ? links.find((link) => link.pathname === expected.pathname) : links[0]
  if (!url) throw new SecretMailError('Rendered fixture mail uses the wrong action path')
  return url
}
