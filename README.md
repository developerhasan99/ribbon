# Ribbon 🎀

In-house replacement for Kite on TryScent: tiered cart progress bar → free gifts & free shipping, with analytics.

- **Start here:** `docs/GUIDE.md` (what Kite does, architecture, rules, cutover)
- **Plan:** `docs/ROADMAP.md`
- **Theme:** `theme/INSTALL.md`

## Tests
```bash
cd extensions/ribbon-discount && npm test     # discount/guard rules (15)
node --test theme/tests/*.cjs                  # storefront script (6)
cd app-src && npm test                         # analytics parser (3)
```
