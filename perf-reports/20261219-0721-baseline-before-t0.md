# Performance lab report: Baseline (before T0)

Measured `main` at `f10e975f` on 2026-12-19 07:21 UTC. Each value is the median of 1 runs on fixed lab hardware, shown as *original site → current main*.

**Overall: ×1.06 the original site** (weighted geometric mean of the group scores below; 1.00 = unchanged, higher is better).

| Group | Weight | Score |
| --- | --- | --- |
| LCP | 25% | ×1.00 |
| INP | 25% | ×1.19 |
| FCP | 20% | ×1.00 |
| TBT | 10% | ×1.17 |
| Speed Index | 10% | ×1.00 |
| CLS | 10% | ×1.00 |

## Pages (Lighthouse, mobile profile with simulated slow 4G and 4× CPU slowdown)

| Metric | / | /shop | /product/amber-bloom |
| --- | --- | --- | --- |
| Lighthouse score | 53 → **54** | 47 → **49** | 53 → **53** |
| First Contentful Paint | 18.32 s → **18.33 s** | 18.34 s → **18.32 s** | 18.36 s → **18.36 s** |
| Largest Contentful Paint | 52.09 s → **49.77 s** | 44.10 s → **46.41 s** | 48.31 s → **48.31 s** |
| Speed Index | 18.32 s → **18.33 s** | 18.34 s → **18.32 s** | 18.36 s → **18.36 s** |
| Total Blocking Time | 129 ms → **91 ms** | 321 ms → **273 ms** | 94 ms → **97 ms** |
| Cumulative Layout Shift | 0.073 → **0.073** | 0.073 → **0.073** | 0.074 → **0.074** |
| Server response (TTFB) | 3 ms → **3 ms** | 1 ms → **1 ms** | 2 ms → **3 ms** |
| Transfer size | 19.8 MB → **19.8 MB** | 35.6 MB → **35.6 MB** | 13.2 MB → **13.2 MB** |
| Requests | 38 → **38** | 56 → **56** | 25 → **25** |

## Interaction to Next Paint (slowest interaction in a scripted flow, 4× CPU slowdown)

Flows: home = carousel next ×2, type an email; shop = type a search, clear it, toggle a style filter, change sort; product = pick a size, add to cart, show all reviews.

| Flow | Latency |
| --- | --- |
| home | 24 ms → **24 ms** |
| shop | 40 ms → **24 ms** |
| product | 48 ms → **48 ms** |

## Diagnostics (not scored; they help explain the page metrics)

### Repeat visits (bytes downloaded again when a visitor reloads the page)

| Page | Bytes | Network requests |
| --- | --- | --- |
| / | 19.8 MB → **19.8 MB** | 37 → **37** |
| /shop | 35.6 MB → **35.6 MB** | 53 → **53** |
| /product/amber-bloom | 13.2 MB → **13.2 MB** | 24 → **24** |

### Server under load (8 concurrent connections for 15 s)

| Endpoint | p50 latency | p99 latency | Requests/s |
| --- | --- | --- | --- |
| GET / | 0 ms → **0 ms** | 1 ms → **1 ms** | 11822.1 → **11876.0** |
| GET /api/products | 851 ms → **854 ms** | 3.56 s → **3.55 s** | 7.7 → **7.7** |
| GET /api/products/amber-bloom | 2.15 s → **2.13 s** | 13.32 s → **13.31 s** | 2.3 → **2.3** |

## QA acceptance suite: 97 passed, 0 failed

All checks pass.
