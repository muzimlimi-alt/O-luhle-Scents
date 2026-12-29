# TOCA admin portal

React + Vite app served by the TOCA server at `/admin`. Setup, commands and
project conventions are in the [root README](../README.md).

```sh
npm install
npm run build   # output in dist/, picked up by the server on the next request
npm run dev     # Vite dev server; proxies /api and /images to localhost:3000
npm run lint
```

Design reference: [docs/design/admin-dashboard-reference-mockup.html](../docs/design/admin-dashboard-reference-mockup.html).
