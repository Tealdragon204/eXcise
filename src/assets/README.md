# Bundled assets

All runtime dependencies are bundled here — nothing is fetched from a CDN at
runtime (see CLAUDE.md → "No external runtime fetches").

## Required for Phase 4 — NSFW detection

NSFW detection (`content/contentFilter.js`) lazy-loads these the first time a
user enables `settings.nsfwDetection`. They are **not** committed because the
model weights are ~25MB binary. Drop them in before shipping the NSFW feature:

```
src/assets/
  tfjs/tf.min.js            @tensorflow/tfjs UMD build (nsfwjs peer dep)
  nsfwjs.js                 nsfwjs 2.4.x UMD build
  models/nsfw/
    model.json             nsfwjs model topology
    group1-shard1of*.bin   model weight shards
```

Until these exist, `_ensureNsfwModel()` logs a one-time warning and the feature
no-ops — keyword filtering is unaffected. Keep tfjs/nsfwjs versions in sync with
the Dependency Summary table in CLAUDE.md.
