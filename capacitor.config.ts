import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.xiaomai.warmwintertree',
  appName: '暖冬星河圣诞树',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#09132b',
    allowMixedContent: false,
  },
};

export default config;
