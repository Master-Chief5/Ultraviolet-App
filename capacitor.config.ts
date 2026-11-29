import type { CapacitorConfig } from '@capacitor/cli';

/** The Android app: the web build (dist-native, no service worker) shipped inside the APK. */
const config: CapacitorConfig = {
  appId: 'app.selah.bible',
  appName: 'Selah',
  webDir: 'dist-native',
  // The app's own night colour, so there is never a white flash while the WebView starts.
  backgroundColor: '#0a0705',
  android: {
    backgroundColor: '#0a0705',
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    // Edge-to-edge (Android 15+): with "native" (the documented recommendation), env(safe-area-inset-*) carries the real bar sizes on
    // current WebViews (index.html sets viewport-fit=cover; see src/styles/tokens.css), and older
    // WebViews get padding instead. Light icons on the dark bars.
    SystemBars: {
      insetsHandling: 'native',
      initialViewportFitValueHint: 'cover',
      style: 'DARK',
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_selah',
      iconColor: '#f8b65e',
    },
  },
};

export default config;
