import { randomUUID, X509Certificate } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function writeDeviceSetup(authority, directory) {
  const root = new X509Certificate(await readFile(authority.root))
  if (root.fingerprint256 !== authority.fingerprint)
    throw new Error('Preview CA changed during setup')
  const android = join(directory, 'amcore-preview-ca.cer')
  const iphone = join(directory, 'amcore-preview-ca.mobileconfig')
  const profile = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadType</key><string>Configuration</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadIdentifier</key><string>local.amcore.preview.ca</string>
<key>PayloadUUID</key><string>${randomUUID()}</string>
<key>PayloadDisplayName</key><string>AMCore Local Preview CA</string>
<key>PayloadContent</key><array><dict>
<key>PayloadType</key><string>com.apple.security.root</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadIdentifier</key><string>local.amcore.preview.ca.root</string>
<key>PayloadUUID</key><string>${randomUUID()}</string>
<key>PayloadDisplayName</key><string>AMCore Local Preview CA</string>
<key>PayloadCertificateFileName</key><string>amcore-preview-ca.cer</string>
<key>PayloadContent</key><data>${root.raw.toString('base64')}</data>
</dict></array>
</dict></plist>
`
  await Promise.all([writeFile(android, root.raw), writeFile(iphone, profile)])
  return { android, iphone }
}
