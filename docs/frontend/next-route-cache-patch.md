# Verify route fragments after a Next.js update

Next.js 16.5.0 includes the [upstream fix](https://github.com/vercel/next.js/pull/102706)
for duplicate URL fragments during client navigation. AMCore used an exact-version
pnpm patch for 16.4.6. Next.js 16.5.0 uses the published fix directly.

After a Next.js update, run the production browser regression from the repository root.
Use the [managed stand prerequisites](../operations/local-stands.md#prerequisites-and-commands).

```bash
pnpm stand e2e --lane real-stack -- route-fragment.spec.ts
```

Check the exact URL and localized content when navigating away from a direct
entry with a fragment and returning. Also check fragment replacement and clearing,
repeated query parameters, and browser back and forward. For a single-locale
product, check the URL without its locale prefix.

The real-stack lane builds and starts the Docker images. Follow
[frontend testing](testing.md) for the rest of the framework upgrade checks.
