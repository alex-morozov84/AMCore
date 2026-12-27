import { randomUUID } from 'node:crypto'
import { sql } from './ownership.mjs'
import { save } from './state.mjs'

/** One opted-in owned preview database. Never changes production or an ordinary preview. */
export async function preparePasskeyPreview(stand, api) {
  if (
    stand.purpose !== 'preview' ||
    stand.fixtureProfile !== 'passkeys-user' ||
    stand.mocked ||
    !stand.origins.product.startsWith('https://')
  )
    throw new Error('Passkey preview requires its own managed HTTPS fixture')
  const demo = stand.accounts.find(({ role }) => role === 'USER')
  if (!demo) throw new Error('Passkey preview account is missing')
  const origin = stand.origins.product
  const site = { origin, rpId: new URL(origin).hostname }
  await sql(
    stand,
    `UPDATE core.users SET "emailVerified" = true
       WHERE id = :'id' AND "emailCanonical" = :'email'
       AND NOT EXISTS (SELECT 1 FROM core.passkey_policy WHERE id = 'platform');
     INSERT INTO core.passkey_policy (id, enabled, generation, "registrationMode", sites)
       SELECT 'platform', true, 1, 'password', :'sites'::jsonb
       WHERE NOT EXISTS (SELECT 1 FROM core.passkey_policy WHERE id = 'platform');`,
    { id: demo.id, email: demo.email, sites: JSON.stringify({ site }) }
  )
  return prepareProbe(stand, api)
}

async function prepareProbe(stand, api) {
  // The earlier credentials may have been handed off. Never use that account for a new smoke.
  const email = `passkey-probe-${randomUUID().slice(0, 8)}@preview.amcore.test`
  const password = `Probe!${randomUUID()}`
  const registration = await api.post('/api/v1/auth/register', {
    data: { email, password, name: 'Passkey preview probe' },
  })
  if (registration.status() !== 201)
    throw new Error(`Isolated passkey probe registration failed (${registration.status()})`)
  const id = (await registration.json()).user?.id
  if (!id || id === stand.accounts.find(({ role }) => role === 'USER')?.id)
    throw new Error('Isolated passkey probe identity was not proved')
  await sql(
    stand,
    'UPDATE core.users SET "emailVerified" = true WHERE id = :\'id\' AND "emailCanonical" = :\'email\';',
    { id, email }
  )
  stand.passkeyPreviewProbe = { id, email, password, role: 'USER' }
  await save(stand)
  return stand.passkeyPreviewProbe
}

const captions = {
  ru: {
    title: 'Безопасность аккаунта',
    panel: 'Вход без пароля',
    offer: 'В следующий раз хотите войти без пароля?',
    offerSetup: 'Настроить',
    offerDismiss: 'Не сейчас',
    choosePassword: 'Использовать пароль',
    newLink: 'Запросить новую ссылку',
    backToSecurity: 'Открыть настройки безопасности',
    add: 'Добавить ключ',
    name: 'Название ключа',
    password: 'Пароль вашего аккаунта',
    badPassword: 'Неверный пароль аккаунта. Попробуйте ещё раз.',
    show: 'Показать пароль',
    hide: 'Скрыть пароль',
    endSessions: 'Завершить все активные сессии, включая текущую',
    confirm: 'Подтвердить личность',
    create: 'Создать ключ доступа',
    revoke: 'Отозвать',
    rename: 'Переименовать',
    renameLabel: 'Название',
    newPassword: 'Новый пароль',
    setPassword: 'Установить пароль',
    invalidLink: 'Ссылка недействительна или устарела.',
    cancel: 'Отмена',
    existing: 'Уже сохранённый ключ',
    signIn: 'Войти с ключом доступа',
    signOut: 'Выйти',
    recovery: 'Не могу войти с ключом',
    recoveryTitle: 'Восстановление доступа к аккаунту',
    dismissed: 'Устройство не завершило вход.',
    login: 'Войти',
    email: 'Email',
    loginPassword: 'Пароль',
    actions: (name) => `Действия для ключа «${name}»`,
  },
  en: {
    title: 'Account security',
    panel: 'Sign in without a password',
    offer: 'Want to sign in without a password next time?',
    offerSetup: 'Set up a passkey',
    offerDismiss: 'Not now',
    choosePassword: 'Use a password',
    newLink: 'Request a new link',
    backToSecurity: 'Open account security',
    add: 'Add a passkey',
    name: 'Passkey name',
    password: 'Your account password',
    badPassword: 'Incorrect account password. Try again.',
    show: 'Show password',
    hide: 'Hide password',
    endSessions: 'End all active sessions, including this session',
    confirm: 'Confirm identity',
    create: 'Create a passkey',
    revoke: 'Revoke',
    rename: 'Rename',
    renameLabel: 'Name',
    newPassword: 'New password',
    setPassword: 'Set a password',
    invalidLink: 'This link is invalid or has expired.',
    cancel: 'Cancel',
    existing: 'Already saved passkey',
    signIn: 'Sign in with a passkey',
    signOut: 'Sign out',
    recovery: 'Can’t sign in with a passkey?',
    recoveryTitle: 'Recover access to your account',
    dismissed: 'The device didn’t finish signing in',
    login: 'Sign in',
    email: 'Email',
    loginPassword: 'Password',
    actions: (name) => `Actions for ${name}`,
  },
}

export async function inspectPasskeyPreview(page, stand, account, servedLocales) {
  const language = await page.locator('html').getAttribute('lang')
  const labels = captions[language] ?? captions.en
  const screenshot = (name) =>
    page.screenshot({
      path: `${stand.worktree}/.amcore/stands/${stand.id}/passkeys-${name}.png`,
      animations: 'disabled',
    })
  const session = await page.context().newCDPSession(page)
  await session.send('WebAuthn.enable')
  const { authenticatorId } = await session.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  const credentialCount = async () =>
    (await session.send('WebAuthn.getCredentials', { authenticatorId })).credentials.length
  let name = `Personal laptop ${randomUUID().slice(0, 4)}`
  try {
    await page.emulateMedia({ colorScheme: 'dark' })
    await inspectSetupSuggestion(page, account, labels, screenshot)
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel(labels.name, { exact: true }).fill(name)
    await confirmWithPassword(
      dialog,
      labels,
      labels.confirm,
      account.password,
      screenshot,
      'add-error-desktop-dark'
    )
    const create = dialog.getByRole('button', { name: labels.create, exact: true })
    await create.waitFor()
    if ((await credentialCount()) !== 0) throw new Error('Key created during the identity step')
    await screenshot('save-desktop-dark')
    await create.click()
    await page.getByRole('listitem').getByText(name, { exact: true }).waitFor()
    if ((await credentialCount()) !== 1) throw new Error('Virtual credential not retained')
    await confirmHeaderAlignment(
      page,
      labels,
      page.getByRole('button', { name: labels.add, exact: true })
    )
    await screenshot('settings-desktop-dark')
    await page.getByRole('button', { name: labels.actions(name), exact: true }).click()
    await page.getByRole('menuitem', { name: labels.rename, exact: true }).click()
    const renameField = dialog.getByLabel(labels.renameLabel, { exact: true })
    const rename = dialog.getByRole('button', { name: labels.rename, exact: true })
    await renameField.fill('  ')
    await rename.click()
    await renameField.and(page.locator('[aria-invalid="true"]:focus')).waitFor()
    name = 'LongPasskeyName'.repeat(4) + '123'
    await renameField.fill(name)
    await rename.click()
    await page.getByRole('listitem').getByText(name, { exact: true }).waitFor()
    await inspectMobileSettings(page, stand, servedLocales, name, screenshot)
    const revokeLocale = servedLocales.includes('ru') ? 'ru' : language
    const revokeLabels = captions[revokeLocale] ?? labels
    const revokePrefix = stand.localePrefix ? `/${revokeLocale}` : ''
    await signOutFromSecurity(page, revokeLabels, revokePrefix)
    await inspectRepeatPasskey(page, revokeLabels, revokePrefix, screenshot)
    await page.goto(`${revokePrefix}/account/security`)
    await page.getByRole('button', { name: revokeLabels.actions(name), exact: true }).click()
    await page.getByRole('menuitem', { name: revokeLabels.revoke, exact: true }).click()
    if (await dialog.getByRole('radio', { name: revokeLabels.existing }).count())
      throw new Error('Revocation displayed the target as an available confirmation method')
    if (!(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)))
      throw new Error('Revocation dialog overflowed with an unbroken passkey name')
    const checkbox = dialog.getByRole('checkbox', { name: revokeLabels.endSessions, exact: true })
    await checkbox.press('Space')
    if (!(await checkbox.isChecked())) throw new Error('Session checkbox did not toggle with Space')
    await screenshot('revoke-checkbox-mobile-dark')
    await checkbox.press('Space')
    if (await checkbox.isChecked()) throw new Error('Session checkbox did not clear')
    await confirmWithPassword(
      dialog,
      revokeLabels,
      revokeLabels.revoke,
      account.password,
      screenshot,
      'revoke-error-mobile-dark'
    )
    await page.getByText(name, { exact: true }).waitFor({ state: 'hidden' })
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`${stand.localePrefix}/account/security`)
    await signOutFromSecurity(page, labels, stand.localePrefix)
    await inspectRepeatPassword(page, account, labels, stand.localePrefix, screenshot)
    console.log(
      'Passkey preview: alignment, two languages, password visibility, wrong-password feedback and retry, method switch, checkbox, rename, revocation and repeat sign-in by key or password proved with the isolated account'
    )
  } finally {
    await session.send('WebAuthn.disable').catch(() => undefined)
    await session.detach().catch(() => undefined)
  }
}

async function signOutFromSecurity(page, labels, prefix) {
  const signedOut = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/auth/logout' &&
      response.request().method() === 'POST'
  )
  await page.getByRole('button', { name: labels.signOut, exact: true }).first().press('Enter')
  const logout = await signedOut
  if (!logout.ok()) throw new Error(`Ordinary sign-out failed (${logout.status()})`)
  await page.waitForURL(
    (url) => url.pathname === `${prefix}/sign-in-again` && url.searchParams.has('entryId')
  )
}

async function repeatEntry(page, button, prefix) {
  // entryId identifies the page. Only the optional return entry travels to browser-context.
  const query = new URL(page.url()).searchParams
  const bootstrap = page.waitForRequest(
    (request) => new URL(request.url()).pathname === '/api/auth/browser-context'
  )
  await button.press('Enter')
  const data = (await bootstrap).postDataJSON()
  if (
    !query.get('entryId') ||
    data.intent !== 'sign-in' ||
    data.returnEntryId !== (query.get('returnEntryId') ?? undefined) ||
    (prefix && data.locale !== prefix.slice(1))
  )
    throw new Error('Repeat sign-in changed its entry or locale')
}

async function inspectRepeatPasskey(page, labels, prefix, screenshot) {
  const key = page.getByRole('button', { name: labels.signIn, exact: true })
  const original = page.url()
  await key.waitFor()
  await screenshot('repeat-sign-in-mobile')
  await page.getByRole('link', { name: labels.recovery, exact: true }).press('Enter')
  await page.getByRole('heading', { name: labels.recoveryTitle, exact: true }).waitFor()
  await page.goto(original)
  await page.evaluate(() => {
    Object.defineProperty(globalThis.navigator.credentials, 'get', {
      configurable: true,
      value: async () => {
        throw new globalThis.DOMException('Preview cancellation', 'NotAllowedError')
      },
    })
  })
  await repeatEntry(page, key, prefix)
  await page.getByRole('status').filter({ hasText: labels.dismissed }).waitFor()
  await key.and(page.locator(':focus')).waitFor()
  if (page.url() !== original) throw new Error('Canceling repeat sign-in changed the entry')
  await page.evaluate(() => Reflect.deleteProperty(globalThis.navigator.credentials, 'get'))
  await repeatEntry(page, key, prefix)
  await page.waitForURL((url) => url.pathname === (prefix || '/'))
}

async function inspectRepeatPassword(page, account, labels, prefix, screenshot) {
  const email = page.getByLabel(labels.email, { exact: true })
  if ((await email.getAttribute('autocomplete')) !== 'username')
    throw new Error('Repeat sign-in offered background autofill')
  await page.getByRole('button', { name: labels.signIn, exact: true }).waitFor()
  await screenshot('repeat-sign-in-desktop')
  await email.fill(account.email)
  await page.getByLabel(labels.loginPassword, { exact: true }).fill(account.password)
  await repeatEntry(page, page.getByRole('button', { name: labels.login, exact: true }), prefix)
  await page.waitForURL((url) => url.pathname === (prefix || '/'))
}

async function inspectSetupSuggestion(page, account, labels, screenshot) {
  const offer = page.getByRole('heading', { name: labels.offer, exact: true })
  const key = `amcore:passkey-suggestion:${account.id}`
  await offer.waitFor()
  await screenshot('setup-offer-desktop-dark')
  await page.getByRole('button', { name: labels.offerDismiss, exact: true }).press('Enter')
  await page.locator('#portal-dashboard-title:focus').waitFor({ timeout: 5000 })
  const age = await page.evaluate(
    (storageKey) => Number(globalThis.localStorage.getItem(storageKey)) - Date.now(),
    key
  )
  if (Math.abs(age - 30 * 24 * 60 * 60 * 1000) > 5000)
    throw new Error('Expected a 30-day setup dismissal')
  await page.reload()
  await offer.waitFor({ state: 'hidden' })
  await page.evaluate(
    (storageKey) => globalThis.localStorage.setItem(storageKey, String(Date.now() - 1)),
    key
  )
  await page.reload()
  await offer.waitFor()
  await page.getByRole('link', { name: labels.offerSetup, exact: true }).click()
  await page.getByRole('dialog').getByLabel(labels.name, { exact: true }).waitFor()
  await page.evaluate((storageKey) => globalThis.localStorage.removeItem(storageKey), key)
}

async function confirmHeaderAlignment(page, labels, add) {
  const heading = page.getByRole('heading', { name: labels.title, exact: true })
  const signOut = page.getByRole('button', { name: labels.signOut, exact: true }).first()
  await heading.locator('..').locator('p').waitFor()
  const midpoints = await Promise.all(
    [
      heading,
      heading.locator('..').locator('p'),
      signOut,
      page.getByRole('heading', { name: labels.panel, exact: true }),
      add,
    ].map(async (element) => {
      const box = await element.boundingBox()
      if (!box) throw new Error('Header item is missing')
      return box.y + box.height / 2
    })
  )
  const [title, email, exit, panel, action] = midpoints
  if (
    Math.max(title, email, exit) - Math.min(title, email, exit) > 2 ||
    Math.abs(panel - action) > 2
  )
    throw new Error(`Header elements did not align vertically (${midpoints.join(', ')})`)
}

async function confirmWithPassword(dialog, labels, action, password, screenshot, evidence) {
  const field = dialog.getByLabel(labels.password, { exact: true })
  await field.fill('deliberately-wrong-preview-password')
  await dialog.getByRole('button', { name: labels.show, exact: true }).click()
  if ((await field.getAttribute('type')) !== 'text')
    throw new Error('Password did not become visible')
  await dialog.getByRole('button', { name: labels.hide, exact: true }).click()
  if ((await field.getAttribute('type')) !== 'password')
    throw new Error('Password did not become masked')
  const submit = dialog.getByRole('button', { name: action, exact: true })
  await submit.click()
  await dialog.getByText(labels.badPassword, { exact: true }).waitFor()
  await field.and(dialog.page().locator(':focus')).waitFor({ timeout: 5000 })
  await screenshot(evidence)
  await field.fill(password)
  await submit.click()
}

async function inspectMobileSettings(page, stand, servedLocales, name, screenshot) {
  const locale = servedLocales.includes('ru') ? 'ru' : servedLocales[0]
  const labels = captions[locale] ?? captions.en
  const prefix = stand.localePrefix ? `/${locale}` : ''
  await page.setViewportSize({ width: 375, height: 812 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(`${prefix}/account/security`)
  await page.getByRole('heading', { name: labels.title, exact: true }).waitFor()
  const menu = page.getByRole('button', { name: labels.actions(name), exact: true })
  await menu.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: labels.revoke, exact: true }).waitFor()
  await screenshot('menu-mobile-dark')
  await page.keyboard.press('Escape')
  await menu.and(page.locator(':focus')).waitFor({ timeout: 5000 })
  const add = page.getByRole('button', { name: labels.add, exact: true })
  await add.click()
  const dialog = page.getByRole('dialog')
  const password = dialog.getByLabel(labels.password, { exact: true })
  await password.fill('discarded-preview-draft')
  const existing = dialog.getByRole('radio', { name: labels.existing, exact: true })
  await existing.check()
  await password.waitFor({ state: 'detached' })
  await dialog
    .getByRole('radio', {
      name: locale === 'ru' ? 'Пароль аккаунта' : 'Account password',
      exact: true,
    })
    .check()
  if (await password.inputValue()) throw new Error('Changing method retained the hidden password')
  await existing.check()
  await dialog.getByLabel(labels.name, { exact: true }).fill('Second key')
  await screenshot('confirm-mobile-dark')
  await dialog.getByRole('button', { name: labels.confirm, exact: true }).click()
  await dialog.getByRole('button', { name: labels.create, exact: true }).waitFor()
  await dialog.getByRole('button', { name: labels.cancel, exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await screenshot('settings-mobile-dark')
  if (
    !(await page.evaluate(
      () => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth
    ))
  )
    throw new Error('Passkey settings overflowed the narrow viewport')
}
