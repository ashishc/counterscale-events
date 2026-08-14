# @analite/tracker

Client-side page view tracking library for [Analite](https://analite.dev).

_For instructions on downloading and deploying the [Analite server](https://github.com/benvinegar/counterscale), consult the [project README](https://github.com/benvinegar/counterscale/blob/master/packages/server/README.md)._

## Usage

In your browser-based web project:

```bash
npm install @analite/tracker
```

Initialize Analite with your site ID and deployment URL:

```typescript
import * as Analite from "@analite/tracker";

Analite.init({
    siteId: "your-unique-site-id",
    deploymentUrl: "https://{subdomain-emitted-during-deploy}.pages.dev/",
});
```

That's it! Your page views will automatically be tracked and reported to Analite.

## Advanced

### Manually Track Pageviews

Alternatively you can track page view events manually.

To do so, during initialization set `autoTrackPageviews` to `false`. Then, you manually call `Analite.trackPageview()` when you want to record a pageview.

```typescript
import * as Analite from "@analite/tracker";

Analite.init({
    siteId: "your-unique-site-id",
    deploymentUrl: "https://{subdomain-emitted-during-deploy}.pages.dev/",
    autoTrackPageviews: false, // <- don't forget this
});

// ... when a pageview happens
Analite.trackPageview();
```
