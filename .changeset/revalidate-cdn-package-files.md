---
'@grasdouble/cdn_autobuild-server': patch
---

fix: stop serving exact versions as immutable. A browser could keep a response without CORS headers for a year and then fail to import the module. Package files are revalidated on every use again; browsers that already stored such a response need their cache cleared.
