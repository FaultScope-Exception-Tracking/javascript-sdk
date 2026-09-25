# @faultscope/browser

Official browser SDK for [FaultScope](https://github.com/FaultScope-Exception-Tracking/FaultScope).

## Install

```bash
npm install @faultscope/browser
```

Path install from the hub monorepo:

```bash
npm install ./sdk/javascript-sdk
```


## Bundler (ESM / CJS)

```typescript
import { init, captureException } from '@faultscope/browser';

init({
  dsn: 'https://your-hub.example.com/api/ingest/batch',
  apiKey: 'et_ingest_your_key_here',
  environment: 'production',
  release: '1.0.0',
});

captureException(new Error('test'));
```

Both `apiKey` and `key` are accepted.

## Script tag

Your hub serves a prebuilt IIFE at `/sdk/faultscope.js`:

```html
<script src="https://your-hub.example.com/sdk/faultscope.js"></script>
<script>
  FaultScope.init({
    dsn: 'https://your-hub.example.com/api/ingest/batch',
    apiKey: 'et_ingest_your_key_here',
    environment: 'production',
  });
</script>
```

## Features

- `window.onerror` and unhandled promise rejection capture
- Batch ingest every 2s (max 50 events per batch)
- `sendBeacon` on page unload with localStorage retry queue
- Optional performance tracing and session replay

## License

MIT
